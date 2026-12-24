import express from 'express';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const localDist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IDS = 100;
const GROUPS = ['Familie', 'Weitere Familie', 'Sonstige'];
const EMPTY_CONFIG = { serverUrl: '', apiKey: '', groups: {}, albumIds: [] };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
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

function createStore(dataDir) {
  const configPath = path.join(dataDir, 'config.json');
  let pending = Promise.resolve();
  async function load() {
    try {
      const data = JSON.parse(await readFile(configPath, 'utf8'));
      if (!data || typeof data.serverUrl !== 'string' || typeof data.apiKey !== 'string' ||
          !data.groups || typeof data.groups !== 'object' || Array.isArray(data.groups) ||
          !Array.isArray(data.albumIds)) throw new Error('Invalid configuration');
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
        const current = await load();
        const config = update(current);
        await mkdir(dataDir, { recursive: true, mode: 0o700 });
        const temporary = path.join(dataDir, `.config-${randomUUID()}.tmp`);
        try {
          await writeFile(temporary, JSON.stringify(config), { mode: 0o600, flag: 'wx' });
          await rename(temporary, configPath);
        } finally {
          await unlink(temporary).catch(() => {});
        }
        return config;
      });
      pending = operation.catch(() => {});
      return operation;
    },
  };
}

async function request(config, endpoint, options = {}) {
  if (!config.serverUrl || !config.apiKey) throw new HttpError(400, 'Immich is not configured');
  const serverUrl = validateUrl(config.serverUrl);
  let response;
  try {
    response = await fetch(`${serverUrl}/api${endpoint}`, {
      ...options,
      headers: { 'x-api-key': config.apiKey, ...options.headers },
      redirect: 'manual',
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new HttpError(502, 'Unable to reach Immich');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new HttpError(502, 'Immich request failed');
  }
  return response;
}

async function jsonRequest(config, endpoint, options) {
  const response = await request(config, endpoint, options);
  try { return await response.json(); } catch { throw new HttpError(502, 'Invalid response from Immich'); }
}

function requireId(id) {
  if (!UUID.test(id)) throw new HttpError(400, 'Invalid ID');
  return id.toLowerCase();
}

export function createApp({ dataDir = process.env.DATA_DIR || '/app/data', distDir, peopleCacheMs = 1800000 } = {}) {
  const app = express();
  let peopleCache = null;
  const store = createStore(dataDir);
  const clients = new Map();
  app.disable('x-powered-by');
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
  app.use('/api', express.json({ limit: '128kb', strict: true }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/config', async (_req, res) => res.json(publicConfig(await store.read())));
  app.put('/api/config', async (req, res) => {
    const body = req.body ?? {};
    const serverUrl = validateUrl(body.serverUrl);
    const apiKey = validateKey(body.apiKey ?? '');
    const groups = validateGroups(body.groups);
    const albumIds = validateIds(body.albumIds, 'albumIds');
    const config = await store.update(current => {
      const key = resolveKey(current, serverUrl, apiKey);
      return { serverUrl, apiKey: key, groups, albumIds };
    });
    res.json(publicConfig(config));
  });

  app.post('/api/test', async (req, res) => {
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

  async function fetchPeople(config) {
    const people = new Map();
    const allIds = new Set();
    for (let page = 1; page <= 1000; page++) {
      const data = await jsonRequest(config, `/people?size=1000&page=${page}&withHidden=true`);
      if (!Array.isArray(data?.people) ||
          (data.hasNextPage != null && typeof data.hasNextPage !== 'boolean')) {
        throw new HttpError(502, 'Invalid response from Immich');
      }
      const previousIds = allIds.size;
      let named = 0;
      let seen = 0;
      for (const person of data.people) {
        if (!person || typeof person.id !== 'string') throw new HttpError(502, 'Invalid response from Immich');
        seen++;
        allIds.add(person.id);
        if (typeof person.name !== 'string' || !person.name.trim()) continue;
        named++;
        if (typeof person.birthDate !== 'string' || !person.birthDate) continue;
        people.set(person.id, { id: person.id, name: person.name, birthDate: person.birthDate });
        if (people.size > 50000) throw new HttpError(502, 'Immich people exceeded result limit');
      }
      // Immich lists named people first and then thousands of unnamed face clusters. Those are not
      // useful here, so stop as soon as a page contains no named person at all.
      if (seen && !named) return [...people.values()];
      const total = Number.isSafeInteger(data.total) && data.total >= 0 ? data.total : null;
      const hasNext = data.hasNextPage ?? (total !== null
        ? (page - 1) * 1000 + seen < total
        : data.people.length >= 1000);
      if (!hasNext) return [...people.values()];
      if (allIds.size === previousIds) throw new HttpError(502, 'Invalid pagination from Immich');
    }
    throw new HttpError(502, 'Immich people exceeded pagination limit');
  }
  app.get('/api/people', async (_req, res) => {
    const config = await store.read();
    const key = `${config.serverUrl}\n${config.apiKey}`;
    if (!peopleCache || peopleCache.key !== key || Date.now() - peopleCache.at >= peopleCacheMs) {
      const entry = { key, at: Date.now(), promise: fetchPeople(config) };
      peopleCache = entry;
      entry.promise.catch(() => { if (peopleCache === entry) peopleCache = null; });
    }
    res.json(await peopleCache.promise);
  });
  app.get('/api/albums', async (_req, res) => {
    const data = await jsonRequest(await store.read(), '/albums');
    if (!Array.isArray(data)) throw new HttpError(502, 'Invalid response from Immich');
    res.json(data);
  });

  app.post('/api/assets/search', async (req, res) => {
    const personIds = validateIds(req.body?.personIds, 'personIds');
    const albumIds = validateIds(req.body?.albumIds ?? [], 'albumIds');
    if (!personIds.length && !albumIds.length) throw new HttpError(400, 'Select at least one person or album');
    const config = await store.read();
    const assets = new Map();
    {
      let page = 1;
      let cursor;
      const seen = new Set();
      for (let count = 0; ; count++) {
        if (count >= 1000) throw new HttpError(502, 'Immich search exceeded pagination limit');
        const body = { size: 1000, type: 'IMAGE', withExif: true, ...(personIds.length && { personIds }),
          ...(albumIds.length && { albumIds }), ...(cursor ? { cursor } : { page }) };
        const result = await jsonRequest(config, '/search/metadata', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        });
        if (!Array.isArray(result?.assets?.items)) throw new HttpError(502, 'Invalid response from Immich');
        for (const asset of result.assets.items) {
          if (!asset || typeof asset.id !== 'string') throw new HttpError(502, 'Invalid response from Immich');
          assets.set(asset.id, asset);
          if (assets.size > 50000) throw new HttpError(502, 'Immich search exceeded result limit');
        }
        const nextCursor = result.assets.nextCursor;
        const nextPage = result.assets.nextPage;
        if (nextCursor != null && nextCursor !== '') {
          if (typeof nextCursor !== 'string' || seen.has(`c:${nextCursor}`)) throw new HttpError(502, 'Invalid pagination from Immich');
          seen.add(`c:${nextCursor}`);
          cursor = nextCursor;
        } else if (nextPage != null && nextPage !== '') {
          const parsed = Number(nextPage);
          if (!Number.isSafeInteger(parsed) || parsed <= page || cursor) throw new HttpError(502, 'Invalid pagination from Immich');
          page = parsed;
        } else break;
      }
    }
    res.json([...assets.values()]);
  });

  async function proxy(req, res, endpoint) {
    const response = await request(await store.read(), endpoint);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      await response.body?.cancel().catch(() => {});
      throw new HttpError(502, 'Invalid image from Immich');
    }
    res.set({ 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff',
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
      status === 400 ? 'Invalid JSON' : status === 413 ? 'Request too large' : 'Internal server error' });
  });
  return app;
}
