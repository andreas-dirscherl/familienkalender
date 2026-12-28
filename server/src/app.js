import express from 'express';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fetchSchoolCalendar, isDateOnly } from './school-holidays.js';
import { createAuthentication } from './auth.js';

const localDist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IDS = 100;
const PEOPLE_PAGE = 250;
const PEOPLE_TTL = 6 * 60 * 60 * 1000;
const SYNC_RETRY = 60 * 1000;
const MAX_DRAFTS = 200;
const GROUPS = ['Familie', 'Weitere Familie', 'Freunde'];
const EMPTY_CONFIG = { serverUrl: '', apiKey: '', groups: {}, albumIds: [] };

class HttpError extends Error {
  constructor(status, message, retryable = false) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

function validateUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new HttpError(400, 'Invalid server URL');
  let url;
  try { url = new URL(value.trim()); } catch { throw new HttpError(400, 'Invalid server URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new HttpError(400, 'Invalid server URL');
  }
  const allowed = process.env.IMMICH_ALLOWED_HOSTS;
  if (allowed && !allowed.split(',').map(host => host.trim().toLowerCase()).includes(url.host.toLowerCase())) {
    throw new HttpError(400, 'Immich host is not allowed');
  }
  return url.toString().replace(/\/+$/, '').replace(/\/api$/i, '');
}

function validateIds(value, field) {
  if (!Array.isArray(value) || value.length > MAX_IDS || value.some(id => typeof id !== 'string' || !UUID.test(id))) {
    throw new HttpError(400, `Invalid ${field}`);
  }
  return [...new Set(value.map(id => id.toLowerCase()))];
}

function validateKey(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[\r\n]/.test(value)) {
    throw new HttpError(400, 'Invalid API key');
  }
  return value.trim();
}

function resolveKey(current, serverUrl, apiKey) {
  if (apiKey) return apiKey;
  if (!current.apiKey) throw new HttpError(400, 'API key is required');
  if (!current.serverUrl || validateUrl(current.serverUrl) !== serverUrl) {
    throw new HttpError(400, 'API key is required when changing Immich server');
  }
  return current.apiKey;
}

function validateGroups(groups) {
  if (!groups || typeof groups !== 'object' || Array.isArray(groups) || Object.keys(groups).length > 1000 ||
      Object.entries(groups).some(([id, name]) => !UUID.test(id) || !GROUPS.includes(name))) {
    throw new HttpError(400, 'Invalid groups');
  }
  return groups;
}

function publicConfig(config) {
  return {
    configured: Boolean(config.serverUrl && config.apiKey),
    serverUrl: config.serverUrl,
    groups: config.groups,
    albumIds: config.albumIds,
  };
}

async function writeJson(file, data) {
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temporary = path.join(dir, `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function createStore(dataDir) {
  const configPath = path.join(dataDir, 'config.json');
  let pending = Promise.resolve();
  async function load() {
    try {
      const data = JSON.parse(await readFile(configPath, 'utf8'));
      if (!data || typeof data.serverUrl !== 'string' || typeof data.apiKey !== 'string' ||
          !data.groups || typeof data.groups !== 'object' || Array.isArray(data.groups) ||
          !Array.isArray(data.albumIds)) throw new Error('Invalid configuration');
      // The group "Sonstige" was renamed to "Freunde".
      for (const [id, group] of Object.entries(data.groups)) if (group === 'Sonstige') data.groups[id] = 'Freunde';
      return data;
    } catch (error) {
      if (error.code === 'ENOENT') return { ...EMPTY_CONFIG };
      throw error;
    }
  }
  return {
    async read() {
      await pending;
      return load();
    },
    update(update) {
      const operation = pending.then(async () => {
        const config = update(await load());
        await writeJson(configPath, config);
        return config;
      });
      pending = operation.catch(() => {});
      return operation;
    },
  };
}

const MONTH_COUNT = 12;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}/;

function validateText(value, field, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpError(400, `Invalid ${field}`);
  return value.trim();
}

function validatePositions(input) {
  if (input != null && (typeof input !== 'object' || Array.isArray(input))) throw new HttpError(400, 'Invalid positions');
  const positions = {};
  for (const [id, value] of Object.entries(input ?? {})) {
    const x = Number(value?.x ?? 50);
    const y = Number(value?.y ?? 50);
    const zoom = value?.zoom === undefined ? undefined : Number(value.zoom);
    if (!UUID.test(id) || !(x >= 0 && x <= 100) || !(y >= 0 && y <= 100) ||
        (zoom !== undefined && !(zoom >= 1 && zoom <= 3))) throw new HttpError(400, 'Invalid positions');
    positions[id.toLowerCase()] = { x, y, ...(zoom !== undefined && { zoom }) };
  }
  if (Object.keys(positions).length > 100) throw new HttpError(400, 'Invalid positions');
  return positions;
}

function validatePageDesign(design) {
  if (!design || typeof design !== 'object' || Array.isArray(design) ||
      !['classic', 'strip', 'stack', 'focus'].includes(design.photoLayout) ||
      !['none', 'christmas', 'carnival', 'easter', 'wedding'].includes(design.decoration) ||
      !Number.isInteger(design.photoCount) || design.photoCount < 1 || design.photoCount > 4) {
    throw new HttpError(400, 'Invalid page design');
  }
  return { photoLayout: design.photoLayout, decoration: design.decoration, photoCount: design.photoCount };
}

function validateDraft(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Invalid draft');
  const { options, people, months } = body;
  if (!options || typeof options !== 'object' || !Number.isInteger(options.year) || options.year < 1900 || options.year > 9999 ||
      !['A4', 'A5'].includes(options.format) || !['portrait', 'landscape'].includes(options.orientation) ||
      typeof options.cover !== 'boolean' || !Number.isInteger(options.count) || options.count < 1 || options.count > 4) {
    throw new HttpError(400, 'Invalid options');
  }
  for (const [key, values] of Object.entries({ layout: ['classic', 'photo', 'calendar'], color: ['sage', 'ocean', 'clay'], fontSize: ['normal', 'large'] })) {
    if (options[key] !== undefined && !values.includes(options[key])) throw new HttpError(400, 'Invalid options');
  }
  for (const key of ['showPublicHolidays', 'showSchoolHolidays', 'includeAssumption', 'includeAugsburg']) {
    if (options[key] !== undefined && typeof options[key] !== 'boolean') throw new HttpError(400, 'Invalid options');
  }
  let schoolCalendar;
  if (body.schoolCalendar != null) {
    const data = body.schoolCalendar;
    if (!data || typeof data !== 'object' || data.year !== options.year || !Array.isArray(data.periods) || data.periods.length < 5 || data.periods.length > 100 ||
        data.periods.some(period => !period || !isDateOnly(period.start) || !isDateOnly(period.end) || period.start >= period.end ||
          period.start > `${data.year}-12-31` || period.end <= `${data.year}-01-01` ||
          typeof period.name !== 'string' || !period.name.trim() || period.name.length > 100)) throw new HttpError(400, 'Invalid school calendar');
    schoolCalendar = { year: data.year, periods: data.periods.map(({ start, end, name }) => ({ start, end, name: name.trim() })) };
    if (!schoolCalendar.periods.some(period => period.start <= `${data.year}-01-01`) ||
        !schoolCalendar.periods.some(period => period.end > `${data.year}-12-31`)) throw new HttpError(400, 'Invalid school calendar');
  }
  if (options.showSchoolHolidays && !schoolCalendar) throw new HttpError(400, 'School calendar is required');
  if (!Array.isArray(people) || people.length > 500) throw new HttpError(400, 'Invalid people');
  if (!Array.isArray(months) || months.length !== MONTH_COUNT) throw new HttpError(400, 'Invalid months');
  if (body.events !== undefined && (!Array.isArray(body.events) || body.events.length > 500)) throw new HttpError(400, 'Invalid events');
  return {
    name: validateText(body.name, 'name', 100),
    ...(body.events !== undefined && { events: body.events.map(event => {
      if (!event || typeof event.id !== 'string' || !UUID.test(event.id) || typeof event.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(event.date) || event.date.startsWith('0000-') ||
          Number.isNaN(Date.parse(`${event.date}T00:00:00Z`)) || new Date(`${event.date}T00:00:00Z`).toISOString().slice(0, 10) !== event.date ||
          typeof event.annual !== 'boolean') throw new HttpError(400, 'Invalid event');
      return { id: event.id.toLowerCase(), title: validateText(event.title, 'event title', 100), date: event.date,
        annual: event.annual, personIds: validateIds(event.personIds, 'event people'),
        photoId: event.photoId == null ? null : requireId(typeof event.photoId === 'string' ? event.photoId : '') };
    }) }),
    options: { year: options.year, format: options.format, orientation: options.orientation, cover: options.cover, count: options.count,
      ...(options.layout !== undefined && { layout: options.layout }), ...(options.color !== undefined && { color: options.color }),
      ...(options.fontSize !== undefined && { fontSize: options.fontSize }),
      ...Object.fromEntries(['showPublicHolidays', 'showSchoolHolidays', 'includeAssumption', 'includeAugsburg'].filter(key => options[key] !== undefined).map(key => [key, options[key]])) },
    ...(schoolCalendar && { schoolCalendar }),
    ...(body.cover !== undefined && { cover: (() => {
      if (!body.cover || typeof body.cover !== 'object' || Array.isArray(body.cover)) throw new HttpError(400, 'Invalid cover');
      const selected = validateIds(body.cover.selected, 'cover photos');
      if (selected.length > 4) throw new HttpError(400, 'Invalid cover');
      return { selected, positions: validatePositions(body.cover.positions),
        ...(body.cover.design !== undefined && { design: validatePageDesign(body.cover.design) }) };
    })() }),
    people: people.map(person => {
      if (!person || !UUID.test(person.id) || typeof person.name !== 'string' || person.name.length > 200 ||
          typeof person.birthDate !== 'string' || !DATE_ONLY.test(person.birthDate)) throw new HttpError(400, 'Invalid people');
      return { id: person.id.toLowerCase(), name: person.name, birthDate: person.birthDate.slice(0, 10) };
    }),
    months: months.map(month => {
      if (!month || typeof month !== 'object') throw new HttpError(400, 'Invalid months');
      const selected = validateIds(month.selected, 'selected photos');
      const suggestions = validateIds(month.suggestions, 'suggested photos');
      const positions = validatePositions(month.positions);
      if (selected.length > 4 || suggestions.length > 80) throw new HttpError(400, 'Invalid months');
      return { selected, suggestions, positions, ...(month.design !== undefined && { design: validatePageDesign(month.design) }) };
    }),
  };
}

function createDrafts(dataDir) {
  const dir = path.join(dataDir, 'drafts');
  const file = id => path.join(dir, `${id}.json`);
  const summary = ({ id, name, options, updatedAt }) => ({ id, name, year: options.year, updatedAt });
  return {
    async list() {
      let names;
      try { names = await readdir(dir); } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
      const drafts = [];
      for (const name of names) {
        if (!/^[0-9a-f-]{36}\.json$/i.test(name)) continue;
        try {
          const draft = await readJson(path.join(dir, name));
          if (draft?.id && draft.options) drafts.push(summary(draft));
        } catch { /* ignore unreadable drafts */ }
      }
      return drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    get: id => readJson(file(id)),
    async save(id, body, createdAt) {
      const now = new Date().toISOString();
      const draft = { id, ...validateDraft(body), createdAt: createdAt ?? now, updatedAt: now };
      await writeJson(file(id), draft);
      return draft;
    },
    remove: id => unlink(file(id)).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    }),
  };
}

async function request(config, endpoint, options = {}) {
  if (!config.serverUrl || !config.apiKey) throw new HttpError(400, 'Immich is not configured');
  const serverUrl = validateUrl(config.serverUrl);
  const timeout = endpoint === '/search/metadata' ? 45000 : 30000;
  let response;
  try {
    response = await fetch(`${serverUrl}/api${endpoint}`, {
      ...options,
      headers: { 'x-api-key': config.apiKey, ...options.headers },
      redirect: 'manual',
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw new HttpError(502, error.name === 'TimeoutError'
      ? 'Immich hat nicht rechtzeitig geantwortet. Bitte Verbindung und Serverauslastung prüfen.'
      : 'Immich ist nicht erreichbar. Bitte die Verbindung prüfen.', !options.signal?.aborted);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new HttpError(502, `Immich hat die Anfrage abgelehnt (HTTP ${response.status}). Bitte Zugang und Berechtigungen prüfen.`,
      [408, 500, 502, 503, 504].includes(response.status));
  }
  return response;
}

async function jsonRequest(config, endpoint, options) {
  const response = await request(config, endpoint, options);
  try { return await response.json(); } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError' || error instanceof TypeError) {
      throw new HttpError(502, 'Die Antwort von Immich wurde unterbrochen oder dauerte zu lange.', !options?.signal?.aborted);
    }
    throw new HttpError(502, 'Invalid response from Immich');
  }
}

function requireId(id) {
  if (!UUID.test(id)) throw new HttpError(400, 'Invalid ID');
  return id.toLowerCase();
}

export function createApp({ dataDir = process.env.DATA_DIR || '/app/data', distDir, warmup = true, schoolCalendarFetch = fetch, authentication = {} } = {}) {
  const app = express();
  const store = createStore(dataDir);
  const drafts = createDrafts(dataDir);
  const clients = new Map();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    });
    next();
  });
  if (process.env.AUTH_TRUST_PROXY) app.set('trust proxy', process.env.AUTH_TRUST_PROXY.split(',').map(value => value.trim()).filter(Boolean));
  app.use((req, res, next) => {
    const now = Date.now();
    let client = clients.get(req.ip);
    if (!client || now >= client.reset) {
      if (clients.size >= 10000) {
        for (const [ip, entry] of clients) if (now >= entry.reset) clients.delete(ip);
        if (clients.size >= 10000 && !client) return res.status(429).json({ error: 'Too many requests' });
      }
      client = { count: 0, reset: now + 60000 };
      clients.set(req.ip, client);
    }
    if (++client.count > 1200) return res.status(429).json({ error: 'Too many requests' });
    next();
  });
  if (authentication !== false) {
    const router = express.Router();
    const ready = createAuthentication({ dataDir, origin: process.env.AUTH_PUBLIC_URL, localOrigin: process.env.AUTH_HTTP_URL, secret: process.env.AUTH_SECRET,
      setupCode: process.env.AUTH_SETUP_CODE, ...authentication })
      .then(auth => { auth.mount(router); return auth; })
      .catch(error => { console.error('Authentifizierung konnte nicht gestartet werden:', error.message); return null; });
    app.locals.closeAuthentication = async () => { const auth = await ready; auth?.close(); };
    app.use(async (req, res, next) => {
      if (!req.path.startsWith('/api/')) return next();
      if (!await ready) return res.status(503).json({ error: 'Authentifizierung ist nicht verfügbar. Serverkonfiguration prüfen.' });
      return router(req, res, next);
    });
  }
  app.use('/api', express.json({ limit: '128kb', strict: true }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/config', async (_req, res) => res.json(publicConfig(await store.read())));
  app.get('/api/school-holidays', async (req, res) => {
    if (typeof req.query.year !== 'string' || !/^\d{4}$/.test(req.query.year)) throw new HttpError(400, 'Ungültiges Kalenderjahr');
    const year = Number(req.query.year);
    if (year < 1900 || year > 9999) throw new HttpError(400, 'Ungültiges Kalenderjahr');
    let data;
    try { data = await fetchSchoolCalendar(year, schoolCalendarFetch); }
    catch (error) {
      console.error('School calendar fetch failed:', error.message);
      throw new HttpError(502, 'Die bayerischen Ferientermine konnten nicht geladen werden. Bitte später erneut versuchen.');
    }
    if (!data) throw new HttpError(404, `Für ${year} liegen keine vollständigen bayerischen Ferientermine vor.`);
    res.json(data);
  });
  app.put('/api/config', async (req, res) => {
    const body = req.body ?? {};
    const serverUrl = validateUrl(body.serverUrl);
    const apiKey = validateKey(body.apiKey ?? '');
    const groups = validateGroups(body.groups);
    const albumIds = validateIds(body.albumIds, 'albumIds');
    const config = await store.update(current => {
      if (authentication !== false && req.calendarSession?.user?.role !== 'admin' &&
          (apiKey || !current.serverUrl || validateUrl(current.serverUrl) !== serverUrl)) {
        throw new HttpError(403, 'Nur Administratoren dürfen Immich-Zugangsdaten ändern');
      }
      const key = resolveKey(current, serverUrl, apiKey);
      return { serverUrl, apiKey: key, groups, albumIds };
    });
    res.json(publicConfig(config));
  });

  app.post('/api/test', async (req, res) => {
    if (authentication !== false && req.calendarSession?.user?.role !== 'admin') throw new HttpError(403, 'Nur Administratoren dürfen die Immich-Verbindung testen');
    const body = req.body ?? {};
    const current = await store.read();
    const serverUrl = validateUrl(body.serverUrl ?? current.serverUrl);
    const apiKey = resolveKey(current, serverUrl, validateKey(body.apiKey ?? ''));
    const config = { serverUrl, apiKey };
    const [people, albums] = await Promise.all([
      jsonRequest(config, '/people'), jsonRequest(config, '/albums'),
    ]);
    if (!Array.isArray(people?.people) || !Array.isArray(albums)) {
      throw new HttpError(502, 'Invalid response from Immich');
    }
    res.json({ success: true });
  });

  const peoplePath = path.join(dataDir, 'people.json');
  let sync = null;
  let syncFailedAt = 0;

  // Walks through all people page by page; onPage receives everything found so far.
  async function fetchPeople(config, onPage) {
    const people = new Map();
    const allIds = new Set();
    for (let page = 1; page <= 1000; page++) {
      const data = await jsonRequest(config, `/people?size=${PEOPLE_PAGE}&page=${page}&withHidden=true`);
      if (!Array.isArray(data?.people) ||
          (data.hasNextPage != null && typeof data.hasNextPage !== 'boolean')) {
        throw new HttpError(502, 'Invalid response from Immich');
      }
      const previousIds = allIds.size;
      let seen = 0;
      for (const person of data.people) {
        if (!person || typeof person.id !== 'string') throw new HttpError(502, 'Invalid response from Immich');
        seen++;
        allIds.add(person.id);
        if (typeof person.name !== 'string' || !person.name.trim()) continue;
        people.set(person.id, { id: person.id, name: person.name, ...(typeof person.birthDate === 'string' && person.birthDate ? { birthDate: person.birthDate } : {}) });
        if (people.size > 50000) throw new HttpError(502, 'Immich people exceeded result limit');
      }
      const total = Number.isSafeInteger(data.total) && data.total >= 0 ? data.total : null;
      const hasNext = data.hasNextPage ?? (total !== null
        ? (page - 1) * PEOPLE_PAGE + seen < total
        : data.people.length >= PEOPLE_PAGE);
      if (hasNext && allIds.size === previousIds) throw new HttpError(502, 'Invalid pagination from Immich');
      await onPage([...people.values()], !hasNext);
      if (!hasNext) return;
    }
    throw new HttpError(502, 'Immich people exceeded pagination limit');
  }

  // The first page is available quickly (state.first); the remaining pages are loaded in the
  // background. Without a complete copy every page is stored right away, so progress survives a restart.
  function startSync(config, existing) {
    if (sync) return sync;
    const serverUrl = validateUrl(config.serverUrl);
    const state = { people: [] };
    let settle;
    state.first = new Promise((resolve, reject) => { settle = { resolve, reject }; });
    state.first.catch(() => {});
    fetchPeople(config, async (people, last) => {
      state.people = people;
      if (last || !existing) await writeJson(peoplePath, { serverUrl, syncedAt: new Date().toISOString(), complete: last, includesWithoutBirthday: true, people });
      settle.resolve();
    }).catch(error => {
      syncFailedAt = Date.now();
      settle.reject(error);
      console.error('People sync failed:', error.message);
    }).finally(() => { sync = null; });
    sync = state;
    return state;
  }
  async function cachedPeople(config) {
    const data = await readJson(peoplePath).catch(() => null);
    return data && Array.isArray(data.people) && data.serverUrl === validateUrl(config.serverUrl) ? data : null;
  }
  const isComplete = data => Boolean(data) && data.complete !== false;
  const needsRefresh = data => !data.includesWithoutBirthday || data.complete === false || !(Date.now() - Date.parse(data.syncedAt) < PEOPLE_TTL);
  // While a sync runs, people found so far are added to the stored copy.
  function peopleResponse(cache, includeWithoutBirthday = false) {
    const people = new Map((cache?.people ?? []).map(person => [person.id, person]));
    if (sync) for (const person of sync.people) people.set(person.id, person);
    return {
      people: [...people.values()].filter(person => includeWithoutBirthday || person.birthDate),
      syncedAt: isComplete(cache) ? cache.syncedAt : null,
      syncing: Boolean(sync),
      complete: isComplete(cache),
    };
  }
  function requireConfigured(config) {
    if (!config.serverUrl || !config.apiKey) throw new HttpError(400, 'Immich is not configured');
  }
  if (warmup) {
    store.read().then(async config => {
      if (!config.serverUrl || !config.apiKey) return;
      const cache = await cachedPeople(config);
      if (!cache || needsRefresh(cache)) startSync(config, isComplete(cache) ? cache : null);
    }).catch(error => console.error('Initial people sync failed:', error.message));
  }

  // Served from the synchronised copy in the data directory. Immich is only queried for the first
  // sync, when the copy is outdated or incomplete (in the background) and on request.
  app.get('/api/people', async (req, res) => {
    const config = await store.read();
    requireConfigured(config);
    let cache = await cachedPeople(config);
    if (!sync && (!cache || (needsRefresh(cache) && Date.now() - syncFailedAt > SYNC_RETRY))) {
      startSync(config, isComplete(cache) ? cache : null);
    }
    if (!cache) {
      await sync.first;
      cache = await cachedPeople(config);
    }
    res.json(peopleResponse(cache, req.query.all === 'true'));
  });
  app.post('/api/people/sync', async (req, res) => {
    const config = await store.read();
    requireConfigured(config);
    const cache = await cachedPeople(config);
    await startSync(config, isComplete(cache) ? cache : null).first;
    res.json(peopleResponse(await cachedPeople(config), req.query.all === 'true'));
  });
  app.get('/api/albums', async (_req, res) => {
    const data = await jsonRequest(await store.read(), '/albums');
    if (!Array.isArray(data)) throw new HttpError(502, 'Invalid response from Immich');
    res.json(data.map(album => {
      const slim = { id: album.id };
      for (const key of ['albumName', 'assetCount', 'albumThumbnailAssetId']) if (album?.[key] !== undefined) slim[key] = album[key];
      return slim;
    }));
  });

  async function searchPage(config, personIds, albumIds, page, cursor, size = 1000, signal) {
    const body = { size, type: 'IMAGE', withExif: true, withPeople: true, ...(personIds.length && { personIds }),
      ...(albumIds.length && { albumIds }), ...(cursor ? { cursor } : { page }) };
    const result = await jsonRequest(config, '/search/metadata', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...(signal && { signal }),
    });
    if (!Array.isArray(result?.assets?.items) || result.assets.items.some(asset => !asset || typeof asset.id !== 'string')) {
      throw new HttpError(502, 'Invalid response from Immich');
    }
    const nextCursor = result.assets.nextCursor;
    const nextPage = result.assets.nextPage;
    if (nextCursor != null && nextCursor !== '') {
      if (typeof nextCursor !== 'string' || nextCursor.length > 2048) throw new HttpError(502, 'Invalid pagination from Immich');
      return { items: result.assets.items, nextCursor, nextPage: null };
    }
    if (nextPage != null && nextPage !== '') {
      const parsed = Number(nextPage);
      if (!Number.isSafeInteger(parsed) || parsed <= page || cursor) throw new HttpError(502, 'Invalid pagination from Immich');
      return { items: result.assets.items, nextCursor: null, nextPage: parsed };
    }
    return { items: result.assets.items, nextCursor: null, nextPage: null };
  }

  async function searchAssets(config, personIds, albumIds) {
    const assets = new Map();
    let page = 1;
    let cursor;
    const seen = new Set();
    for (let count = 0; ; count++) {
      if (count >= 1000) throw new HttpError(502, 'Immich search exceeded pagination limit');
      const result = await searchPage(config, personIds, albumIds, page, cursor);
      for (const asset of result.items) {
        assets.set(asset.id, asset);
        if (assets.size > 50000) throw new HttpError(502, 'Immich search exceeded result limit');
      }
      if (result.nextCursor) {
        if (seen.has(result.nextCursor)) throw new HttpError(502, 'Invalid pagination from Immich');
        seen.add(result.nextCursor);
        cursor = result.nextCursor;
      } else if (result.nextPage) page = result.nextPage;
      else break;
    }
    return assets;
  }

  function takenMonth(asset) {
    const match = /^\d{4}-(\d{2})/.exec(asset.localDateTime || asset.fileCreatedAt || asset.exifInfo?.dateTimeOriginal || '');
    return match ? Number(match[1]) - 1 : null;
  }

  function slimAsset(asset) {
    const slim = { id: asset.id };
    for (const key of ['type', 'isFavorite', 'localDateTime']) if (asset[key] !== undefined) slim[key] = asset[key];
    if (asset.exifInfo) slim.exifInfo = { exifImageWidth: asset.exifInfo.exifImageWidth, exifImageHeight: asset.exifInfo.exifImageHeight };
    if (Array.isArray(asset.people)) slim.peopleIds = asset.people.map(person => person?.id).filter(id => typeof id === 'string');
    return slim;
  }

  app.post('/api/assets/search-page', async (req, res) => {
    const personIds = validateIds(req.body?.personIds, 'personIds');
    const albumIds = validateIds(req.body?.albumIds ?? [], 'albumIds');
    if (!personIds.length && !albumIds.length) throw new HttpError(400, 'Select at least one person or album');
    const page = req.body?.page ?? 1;
    const cursor = req.body?.cursor;
    const size = req.body?.size ?? 1000;
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000 ||
        !Number.isSafeInteger(size) || size < 25 || size > 1000 ||
        (cursor !== undefined && (typeof cursor !== 'string' || !cursor || cursor.length > 2048))) {
      throw new HttpError(400, 'Invalid pagination');
    }
    const controller = new AbortController();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    try {
      const result = await searchPage(await store.read(), personIds, albumIds, page, cursor, size, controller.signal);
      res.json({ ...result, items: result.items.map(slimAsset) });
    } finally { res.off('close', onClose); }
  });

  // matchAny returns photos showing at least one of the people (Immich itself requires all of them);
  // months (0-11) keeps only photos taken in those calendar months, regardless of the year.
  app.post('/api/assets/search', async (req, res) => {
    const personIds = validateIds(req.body?.personIds, 'personIds');
    const albumIds = validateIds(req.body?.albumIds ?? [], 'albumIds');
    const matchAny = req.body?.matchAny === true;
    const months = req.body?.months == null ? null : req.body.months;
    if (months !== null && (!Array.isArray(months) || months.length > MONTH_COUNT ||
        months.some(month => !Number.isInteger(month) || month < 0 || month >= MONTH_COUNT))) {
      throw new HttpError(400, 'Invalid months');
    }
    if (!personIds.length && !albumIds.length) throw new HttpError(400, 'Select at least one person or album');
    const config = await store.read();
    const assets = new Map();
    for (const ids of matchAny ? personIds.map(id => [id]) : [personIds]) {
      for (const [id, asset] of await searchAssets(config, ids, albumIds)) assets.set(id, asset);
    }
    const wanted = months && new Set(months);
    res.json([...assets.values()].filter(asset => !wanted || wanted.has(takenMonth(asset))).map(slimAsset));
  });

  app.get('/api/drafts', async (_req, res) => res.json(await drafts.list()));
  app.post('/api/drafts', async (req, res) => {
    if ((await drafts.list()).length >= MAX_DRAFTS) throw new HttpError(400, 'Too many drafts');
    res.status(201).json(await drafts.save(randomUUID(), req.body));
  });
  app.get('/api/drafts/:id', async (req, res) => {
    const draft = await drafts.get(requireId(req.params.id));
    if (!draft) throw new HttpError(404, 'Draft not found');
    res.json(draft);
  });
  app.put('/api/drafts/:id', async (req, res) => {
    const id = requireId(req.params.id);
    const existing = await drafts.get(id);
    if (!existing) throw new HttpError(404, 'Draft not found');
    res.json(await drafts.save(id, req.body, existing.createdAt));
  });
  app.delete('/api/drafts/:id', async (req, res) => {
    if (!await drafts.remove(requireId(req.params.id))) throw new HttpError(404, 'Draft not found');
    res.json({ success: true });
  });

  async function proxy(req, res, endpoint) {
    const response = await request(await store.read(), endpoint);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      await response.body?.cancel().catch(() => {});
      throw new HttpError(502, 'Invalid image from Immich');
    }
    res.set({ 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': authentication === false ? 'private, max-age=86400' : 'no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline' });
    if (!response.body) return res.end();
    await pipeline(Readable.fromWeb(response.body), res);
  }
  app.get('/api/people/:id/thumbnail', (req, res) => proxy(req, res, `/people/${requireId(req.params.id)}/thumbnail`));
  app.get('/api/assets/:id/thumbnail', (req, res) => proxy(req, res, `/assets/${requireId(req.params.id)}/thumbnail?size=preview`));
  app.get('/api/assets/:id/original', (req, res) => proxy(req, res, `/assets/${requireId(req.params.id)}/original`));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));
  const frontend = distDir ?? (existsSync('/app/client/dist/index.html') ? '/app/client/dist' : localDist);
  app.use(express.static(frontend, { index: false }));
  app.get('/{*path}', (_req, res, next) => {
    const index = path.join(frontend, 'index.html');
    if (!existsSync(index)) return next(new HttpError(404, 'Not found'));
    createReadStream(index).on('error', next).pipe(res.type('html'));
  });
  app.use((err, _req, res, _next) => {
    if (res.headersSent) return res.destroy();
    if (!(err instanceof HttpError) && !err.type) console.error(err);
    if (['EACCES', 'EPERM', 'EROFS'].includes(err.code)) {
      return res.status(500).json({ error: 'Konfiguration kann nicht gespeichert werden: Datenverzeichnis ist nicht beschreibbar' });
    }
    const status = err instanceof HttpError ? err.status : err.type === 'entity.parse.failed' ? 400 :
      err.type === 'entity.too.large' ? 413 : 500;
    res.status(status).json({ error: err instanceof HttpError ? err.message :
      status === 400 ? 'Invalid JSON' : status === 413 ? 'Request too large' : 'Internal server error',
      ...(err instanceof HttpError && err.retryable && { retryable: true }) });
  });
  return app;
}
