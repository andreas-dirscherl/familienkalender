import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';

const p1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const p2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const album = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const asset1 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const asset2 = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('calendar API', async t => {
  const dir = path.resolve(`.test-data-${randomUUID()}`);
  const dist = path.join(dir, 'dist');
  await mkdir(dist, { recursive: true });
  await writeFile(path.join(dist, 'index.html'), '<main>calendar</main>');
  const calls = [];
  let schoolFeed = [
    'BEGIN:VCALENDAR',
    ...[['20261224', '20270109'], ['20270208', '20270213'], ['20270322', '20270403'], ['20270802', '20270914'], ['20271224', '20280108']].flatMap(([start, end]) =>
      ['BEGIN:VEVENT', `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, 'SUMMARY:Ferien', 'END:VEVENT']),
    'END:VCALENDAR',
  ].join('\r\n');
  let badRemote = false;
  let peopleMode = 'default';
  let gate = null;
  let releaseGate = null;
  const remote = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push({ url: req.url, key: req.headers['x-api-key'], body: raw && JSON.parse(raw) });
    if (badRemote || req.headers['x-api-key'] !== 'secret-key') {
      res.writeHead(401).end('super-secret remote details');
    } else if (req.url === '/api/people' || req.url.startsWith('/api/people?')) {
      res.setHeader('content-type', 'application/json');
      const page = Number(new URL(req.url, 'http://example.test').searchParams.get('page') || 1);
      if (peopleMode === 'paginated') {
        res.end(JSON.stringify({ people: page === 1
          ? [{ id: p1, name: 'One', birthDate: '1990-01-02', thumbnailPath: '/x' }, { id: p1.replace(/a/g, 'c'), name: 'No birthday' }]
          : [{ id: p2, name: 'Two', birthDate: '1991-03-04' }, { id: p1.replace(/a/g, 'd'), name: '', birthDate: '1980-01-01' }], hasNextPage: page === 1 }));
      } else if (peopleMode === 'legacy') {
        res.end(JSON.stringify({ people: [{ id: page === 1 ? p1 : p2, name: page === 1 ? 'One' : 'Two', birthDate: page === 1 ? '1990-01-02' : '1991-03-04' }], total: 2, hidden: 1 }));
      } else if (peopleMode === 'gated') {
        if (page === 2) await gate;
        res.end(JSON.stringify({ people: page === 1 ? [{ id: p1, name: 'One', birthDate: '1990-01-02' }] : [{ id: p2, name: 'Two', birthDate: '1991-03-04' }], hasNextPage: page === 1 }));
      } else if (peopleMode === 'late-named') {
        res.end(JSON.stringify({ people: page === 1 ? [{ id: p1, name: 'One', birthDate: '1990-01-02' }, { id: p1.replace(/a/g, 'e'), name: '' }] : [{ id: p2, name: 'Two', birthDate: '1991-03-04' }], hasNextPage: page === 1 }));
      } else if (peopleMode === 'repeated') {
        res.end(JSON.stringify({ people: [{ id: p1, name: 'One', birthDate: '1990-01-02' }], hasNextPage: true }));
      } else {
        res.end(JSON.stringify({ people: [{ id: p1, name: 'Family', birthDate: '1990-01-02' }] }));
      }
    } else if (req.url === '/api/albums') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify([{ id: album }]));
    } else if (req.url === '/api/search/metadata') {
      const body = JSON.parse(raw);
      const onlyP2 = body.personIds?.length === 1 && body.personIds[0] === p2;
      const items = onlyP2 ? [{ id: asset2, localDateTime: '2023-06-14T10:00:00.000Z', isFavorite: true, exifInfo: { exifImageWidth: 4, exifImageHeight: 3, make: 'x' }, people: [{ id: p1, faces: [{}] }, { id: p2 }] }, { id: asset1, localDateTime: '2022-07-01T10:00:00.000Z' }]
        : body.personIds?.length && body.page === 1 ? [{ id: asset1 }] : [{ id: asset1 }, { id: asset2 }];
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ assets: { items, nextPage: !onlyP2 && body.personIds?.length && body.page === 1 ? '2' : null } }));
    } else if (req.url.includes('/thumbnail') || req.url.endsWith('/original')) {
      res.writeHead(200, { 'content-type': 'image/jpeg' }).end('image-data');
    } else {
      res.writeHead(404).end();
    }
  });

  const remoteUrl = await listen(remote);
  const server = createServer(createApp({ dataDir: path.join(dir, 'data'), distDir: dist, warmup: false, authentication: false,
    schoolCalendarFetch: async () => new Response(schoolFeed, { status: 200 }) }));
  const base = await listen(server);
  t.after(async () => {
    await Promise.all([new Promise(resolve => server.close(resolve)), new Promise(resolve => remote.close(resolve))]);
    await rm(dir, { recursive: true, force: true });
  });
  const call = (route, method = 'GET', body) => fetch(base + route, {
    method, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });

  const people = async () => (await call('/api/people')).json();
  const settled = async () => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const data = await people();
      if (!data.syncing) return data;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('sync did not finish');
  };

  await t.test('config persists securely and blank key edits preserve it', async () => {
    assert.deepEqual(await (await call('/api/config')).json(), { configured: false, serverUrl: '', groups: {}, albumIds: [] });
    let response = await call('/api/config', 'PUT', { serverUrl: remoteUrl + '/api/', apiKey: 'secret-key', groups: { [p1]: 'Familie' }, albumIds: [album] });
    assert.equal(response.status, 200);
    const config = await response.json();
    assert.deepEqual(config, { configured: true, serverUrl: remoteUrl, groups: { [p1]: 'Familie' }, albumIds: [album] });
    assert.equal((await stat(path.join(dir, 'data', 'config.json'))).mode & 0o777, 0o600);
    assert.equal(JSON.parse(await readFile(path.join(dir, 'data', 'config.json'), 'utf8')).apiKey, 'secret-key');
    response = await call('/api/config', 'PUT', { serverUrl: remoteUrl, apiKey: '', groups: {}, albumIds: [] });
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(await readFile(path.join(dir, 'data', 'config.json'), 'utf8')).apiKey, 'secret-key');
    assert.equal(JSON.stringify(await (await call('/api/config')).json()).includes('secret-key'), false);
  });

  await t.test('the group "Sonstige" is renamed to "Freunde" in stored configurations', async () => {
    const file = path.join(dir, 'data', 'config.json');
    const stored = JSON.parse(await readFile(file, 'utf8'));
    await writeFile(file, JSON.stringify({ ...stored, groups: { [p1]: 'Sonstige', [p2]: 'Familie' } }));
    assert.deepEqual((await (await call('/api/config')).json()).groups, { [p1]: 'Freunde', [p2]: 'Familie' });
    assert.equal((await call('/api/config', 'PUT', { serverUrl: remoteUrl, apiKey: '', groups: { [p1]: 'Sonstige' }, albumIds: [] })).status, 400);
    assert.equal((await call('/api/config', 'PUT', { serverUrl: remoteUrl, apiKey: '', groups: { [p1]: 'Freunde' }, albumIds: [] })).status, 200);
    await writeFile(file, JSON.stringify(stored));
  });

  await t.test('people are synchronised page by page, persisted and served without asking Immich again', async () => {
    const one = { id: p1, name: 'One', birthDate: '1990-01-02' };
    const two = { id: p2, name: 'Two', birthDate: '1991-03-04' };
    const dataFile = path.join(dir, 'data', 'people.json');

    // First sync: the first page is returned immediately, the rest is loaded in the background.
    peopleMode = 'gated';
    gate = new Promise(resolve => { releaseGate = resolve; });
    let response = await call('/api/people/sync', 'POST');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { people: [one], syncedAt: null, syncing: true, complete: false });
    assert.deepEqual(await people(), { people: [one], syncedAt: null, syncing: true, complete: false });
    assert.equal(JSON.parse(await readFile(dataFile, 'utf8')).complete, false);
    releaseGate();
    let data = await settled();
    assert.deepEqual(data.people, [one, two]);
    assert.equal(data.complete, true);
    assert.ok(Date.parse(data.syncedAt) > 0);
    assert.equal(JSON.parse(await readFile(dataFile, 'utf8')).complete, true);
    assert.ok(calls.filter(c => c.url.startsWith('/api/people?')).every(c => new URL(c.url, 'http://example.test').searchParams.get('withHidden') === 'true'));

    // Refreshing keeps showing the stored people until the new copy is complete.
    gate = new Promise(resolve => { releaseGate = resolve; });
    data = await (await call('/api/people/sync', 'POST')).json();
    assert.deepEqual(data.people, [one, two]);
    assert.equal(data.syncing, true);
    assert.equal(data.complete, true);
    releaseGate();
    await settled();

    const before = calls.length;
    peopleMode = 'default';
    assert.deepEqual((await people()).people, [one, two]);
    assert.equal(calls.length, before);
    const restarted = createServer(createApp({ dataDir: path.join(dir, 'data'), distDir: dist, warmup: false, authentication: false }));
    const restartedBase = await listen(restarted);
    assert.deepEqual((await (await fetch(`${restartedBase}/api/people`)).json()).people, [one, two]);
    await new Promise(resolve => restarted.close(resolve));
    assert.equal(calls.length, before);

    // People without name or birthday are skipped, named people on later pages are still found.
    peopleMode = 'paginated';
    await call('/api/people/sync', 'POST');
    assert.deepEqual((await settled()).people, [one, two]);
    assert.deepEqual((await (await call('/api/people?all=true')).json()).people, [
      one, { id: p1.replace(/a/g, 'c'), name: 'No birthday' }, two,
    ]);
    peopleMode = 'late-named';
    await call('/api/people/sync', 'POST');
    assert.deepEqual((await settled()).people, [one, two]);
    peopleMode = 'legacy';
    await call('/api/people/sync', 'POST');
    assert.deepEqual((await settled()).people, [one, two]);

    // A failing refresh keeps the stored copy.
    peopleMode = 'repeated';
    await call('/api/people/sync', 'POST');
    data = await settled();
    assert.deepEqual(data.people, [one, two]);
    assert.equal(data.complete, true);
    peopleMode = 'default';
  });

  await t.test('stored key can only be reused for the same normalized server', async () => {
    const settings = { apiKey: '', groups: {}, albumIds: [] };
    const before = calls.length;
    const differentServer = `${remoteUrl}/different`;
    assert.equal((await call('/api/test', 'POST', { serverUrl: differentServer, apiKey: '' })).status, 400);
    assert.equal(calls.length, before);
    assert.equal((await call('/api/config', 'PUT', { ...settings, serverUrl: differentServer })).status, 400);
    assert.equal((await (await call('/api/config')).json()).serverUrl, remoteUrl);
    assert.equal((await call('/api/test', 'POST', { serverUrl: `${remoteUrl}/api/`, apiKey: '' })).status, 200);
    assert.equal((await call('/api/config', 'PUT', { ...settings, serverUrl: `${remoteUrl}/api/` })).status, 200);
    const explicit = await call('/api/test', 'POST', { serverUrl: differentServer, apiKey: 'different-key' });
    assert.equal(explicit.status, 502);
    assert.ok(calls.slice(before).filter(c => c.url.startsWith('/different/')).every(c => c.key === 'different-key'));
    assert.equal((await call('/api/config', 'PUT', { ...settings, serverUrl: differentServer, apiKey: 'different-key' })).status, 200);
    assert.equal((await call('/api/config', 'PUT', { ...settings, serverUrl: remoteUrl, apiKey: 'secret-key' })).status, 200);
  });

  await t.test('test connection and list resources', async () => {
    assert.deepEqual(await (await call('/api/test', 'POST', { serverUrl: remoteUrl, apiKey: '' })).json(), { success: true });
    assert.equal(calls.at(-1).key, 'secret-key');
    assert.equal((await call('/api/test', 'POST', { serverUrl: remoteUrl, apiKey: 'invalid-key' })).status, 502);
    assert.equal((await call('/api/people/sync', 'POST')).status, 200);
    assert.deepEqual((await settled()).people, [{ id: p1, name: 'Family', birthDate: '1990-01-02' }]);
    assert.deepEqual(await (await call('/api/albums')).json(), [{ id: album }]);
  });

  await t.test('search is targeted, paginated and deduplicated', async () => {
    const response = await call('/api/assets/search', 'POST', { personIds: [p1, p2], albumIds: [album] });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), [{ id: asset1 }, { id: asset2 }]);
    const searches = calls.filter(c => c.url === '/api/search/metadata');
    assert.deepEqual(searches.map(c => c.body), [
      { size: 1000, type: 'IMAGE', withExif: true, withPeople: true, personIds: [p1, p2], albumIds: [album], page: 1 },
      { size: 1000, type: 'IMAGE', withExif: true, withPeople: true, personIds: [p1, p2], albumIds: [album], page: 2 },
    ]);
    assert.equal((await call('/api/assets/search', 'POST', { personIds: [], albumIds: [album] })).status, 200);
    assert.equal((await call('/api/assets/search', 'POST', { personIds: [] })).status, 400);
  });

  await t.test('search can match any person and filter by month of the year', async () => {
    const before = calls.length;
    const response = await call('/api/assets/search', 'POST', { personIds: [p2], matchAny: true, months: [5] });
    assert.deepEqual(await response.json(), [{ id: asset2, localDateTime: '2023-06-14T10:00:00.000Z', isFavorite: true, exifInfo: { exifImageWidth: 4, exifImageHeight: 3 }, peopleIds: [p1, p2] }]);
    assert.equal(calls.slice(before).filter(c => c.url === '/api/search/metadata').length, 1);
    const any = await (await call('/api/assets/search', 'POST', { personIds: [p1, p2], matchAny: true, months: [5, 6] })).json();
    assert.deepEqual(any.map(asset => asset.id).sort(), [asset1, asset2]);
    assert.equal((await call('/api/assets/search', 'POST', { personIds: [p1], months: [12] })).status, 400);
  });

  await t.test('school holidays report valid, unavailable and malformed calendars', async () => {
    const response = await call('/api/school-holidays?year=2027');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).periods.length, 5);
    assert.equal((await call('/api/school-holidays?year=2028')).status, 404);
    assert.equal((await call('/api/school-holidays?year=invalid')).status, 400);
    const previous = schoolFeed;
    schoolFeed = 'not a calendar';
    assert.equal((await call('/api/school-holidays?year=2027')).status, 502);
    schoolFeed = previous;
  });

  await t.test('drafts are stored on disk and can be listed, updated and deleted', async () => {
    const draft = {
      name: 'Kalender 2027',
      options: { year: 2027, format: 'A4', orientation: 'portrait', cover: true, count: 3 },
      people: [{ id: p1, name: 'One', birthDate: '1990-01-02' }],
      months: Array.from({ length: 12 }, (_, month) => ({
        selected: month === 0 ? [asset1] : [], suggestions: month === 0 ? [asset1, asset2] : [], positions: month === 0 ? { [asset1]: { x: 20, y: 80 } } : {},
      })),
    };
    let response = await call('/api/drafts', 'POST', draft);
    assert.equal(response.status, 201);
    const created = await response.json();
    assert.match(created.id, /^[0-9a-f-]{36}$/);
    assert.deepEqual(created.months[0], draft.months[0]);
    assert.deepEqual((await (await call('/api/drafts')).json()).map(({ id, name, year }) => ({ id, name, year })), [{ id: created.id, name: 'Kalender 2027', year: 2027 }]);
    response = await call(`/api/drafts/${created.id}`, 'PUT', { ...draft, name: 'Neu', options: { ...draft.options, count: 2 } });
    assert.equal(response.status, 200);
    const updated = await response.json();
    assert.equal(updated.createdAt, created.createdAt);
    assert.equal((await (await call(`/api/drafts/${created.id}`)).json()).options.count, 2);
    assert.equal(JSON.parse(await readFile(path.join(dir, 'data', 'drafts', `${created.id}.json`), 'utf8')).name, 'Neu');
    assert.equal((await call('/api/drafts', 'POST', { ...draft, months: [] })).status, 400);
    assert.equal((await call('/api/drafts', 'POST', { ...draft, name: ' ' })).status, 400);
    const event = { id: randomUUID(), title: 'Hochzeitstag', date: '2020-02-29', annual: true, personIds: [p1, p2], photoId: asset1 };
    response = await call(`/api/drafts/${created.id}`, 'PUT', { ...draft, events: [event] });
    assert.equal(response.status, 200);
    assert.deepEqual((await (await call(`/api/drafts/${created.id}`)).json()).events, [event]);
    assert.equal((await call('/api/drafts', 'POST', { ...draft, events: [{ ...event, date: '2021-02-29' }] })).status, 400);
    assert.equal((await call('/api/drafts', 'POST', { ...draft, events: [{ ...event, personIds: ['invalid'] }] })).status, 400);
    assert.equal((await call('/api/drafts', 'POST', { ...draft, events: [{ ...event, photoId: 3 }] })).status, 400);
    const design = { ...draft,
      options: { ...draft.options, layout: 'photo', color: 'clay', fontSize: 'large' },
      cover: { selected: [asset2], positions: { [asset2]: { x: 25, y: 75, zoom: 2 } } },
      months: draft.months.map((month, index) => index ? month : { ...month, positions: { [asset1]: { x: 20, y: 80, zoom: 1.5 } } }),
    };
    response = await call(`/api/drafts/${created.id}`, 'PUT', design);
    assert.equal(response.status, 200);
    const savedDesign = await (await call(`/api/drafts/${created.id}`)).json();
    assert.deepEqual(savedDesign.options, design.options);
    assert.deepEqual(savedDesign.cover, design.cover);
    assert.deepEqual(savedDesign.months[0].positions, design.months[0].positions);
    assert.equal((await call('/api/drafts', 'POST', { ...design, options: { ...design.options, layout: 'unknown' } })).status, 400);
    assert.equal((await call('/api/drafts', 'POST', { ...design, cover: { ...design.cover, positions: { [asset2]: { zoom: 3.1 } } } })).status, 400);
    assert.equal((await call('/api/drafts', 'POST', { ...design, months: [{ ...design.months[0], positions: { [asset1]: { zoom: 0.9 } } }, ...design.months.slice(1)] })).status, 400);
    const schoolCalendar = await (await call('/api/school-holidays?year=2027')).json();
    const withHolidays = { ...draft, options: { ...draft.options, showPublicHolidays: true, showSchoolHolidays: true, includeAssumption: false, includeAugsburg: true }, schoolCalendar };
    response = await call(`/api/drafts/${created.id}`, 'PUT', withHolidays);
    assert.equal(response.status, 200);
    const savedHolidays = await (await call(`/api/drafts/${created.id}`)).json();
    assert.deepEqual(savedHolidays.schoolCalendar, schoolCalendar);
    assert.equal(savedHolidays.options.showPublicHolidays, true);
    assert.equal(savedHolidays.options.includeAugsburg, true);
    assert.equal((await call('/api/drafts', 'POST', { ...withHolidays, schoolCalendar: undefined })).status, 400);
    assert.equal((await call('/api/drafts', 'POST', { ...withHolidays, schoolCalendar: { ...schoolCalendar, year: 2028 } })).status, 400);
    assert.equal((await call('/api/drafts', 'POST', { ...withHolidays, schoolCalendar: { ...schoolCalendar, periods: schoolCalendar.periods.slice(1) } })).status, 400);
    assert.equal((await call('/api/drafts', 'POST', { ...withHolidays, options: { ...withHolidays.options, showSchoolHolidays: 'yes' } })).status, 400);
    assert.equal((await call(`/api/drafts/${randomUUID()}`, 'PUT', draft)).status, 404);
    assert.equal((await call(`/api/drafts/${created.id}`, 'DELETE')).status, 200);
    assert.equal((await call(`/api/drafts/${created.id}`)).status, 404);
    assert.deepEqual(await (await call('/api/drafts')).json(), []);
  });

  await t.test('images are proxied and invalid ids rejected', async () => {
    for (const route of [`/api/people/${p1}/thumbnail`, `/api/assets/${asset1}/thumbnail`, `/api/assets/${asset1}/original`]) {
      const response = await call(route);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/jpeg');
      assert.equal(await response.text(), 'image-data');
    }
    assert.equal((await call('/api/assets/invalid/thumbnail')).status, 400);
    assert.equal((await call('/api/assets/search', 'POST', { personIds: ['invalid'] })).status, 400);
    assert.equal((await call('/api/config', 'PUT', { serverUrl: '******example.com', apiKey: '', groups: {}, albumIds: [] })).status, 400);
    assert.equal((await call('/api/config', 'PUT', { serverUrl: remoteUrl, apiKey: '', groups: { invalid: 'Family' }, albumIds: [] })).status, 400);
  });

  await t.test('remote errors are sanitized and frontend fallback works', async () => {
    badRemote = true;
    const response = await call('/api/people/sync', 'POST');
    assert.equal(response.status, 502);
    assert.equal((await response.text()).includes('super-secret'), false);
    assert.equal((await call('/api/people')).status, 200);
    assert.equal(await (await call('/some/page')).text(), '<main>calendar</main>');
    assert.equal((await call('/api/missing')).status, 404);
  });
});

test('search-page standalone handles pages, cursors and upstream errors', async t => {
  const dir = path.resolve(`.test-data-${randomUUID()}`);
  const calls = [];
  let mode = 'page';
  let markStarted;
  let markClosed;
  const started = new Promise(resolve => { markStarted = resolve; });
  const closed = new Promise(resolve => { markClosed = resolve; });
  const remote = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push(body);
    if (mode === 'error') return res.writeHead(401).end('super-secret remote details');
    if (mode === 'busy') return res.writeHead(503).end('super-secret remote details');
    if (mode === 'hang') { res.on('close', markClosed); markStarted(); return; }
    res.setHeader('content-type', 'application/json');
    const first = !body.cursor && body.page === 1;
    res.end(JSON.stringify({ assets: { items: [{ id: first ? asset1 : asset2, privateField: 'hidden' }],
      ...(mode === 'cursor' ? { nextCursor: first ? 'next-cursor' : null } : { nextPage: first ? '2' : null }) } }));
  });
  const remoteUrl = await listen(remote);
  const server = createServer(createApp({ dataDir: dir, warmup: false, authentication: false }));
  const base = await listen(server);
  t.after(async () => {
    await Promise.all([new Promise(resolve => server.close(resolve)), new Promise(resolve => remote.close(resolve))]);
    await rm(dir, { recursive: true, force: true });
  });
  const call = (route, method, body) => fetch(base + route, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await call('/api/config', 'PUT', { serverUrl: remoteUrl, apiKey: 'secret-key', groups: {}, albumIds: [] })).status, 200);
  const first = await call('/api/assets/search-page', 'POST', { personIds: [p1, p2], albumIds: [album], page: 1 });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { items: [{ id: asset1 }], nextCursor: null, nextPage: 2 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].size, 1000);
  const second = await call('/api/assets/search-page', 'POST', { personIds: [p1, p2], albumIds: [album], page: 2 });
  assert.deepEqual(await second.json(), { items: [{ id: asset2 }], nextCursor: null, nextPage: null });
  const legacy = await call('/api/assets/search', 'POST', { personIds: [p1, p2], albumIds: [album] });
  assert.deepEqual(await legacy.json(), [{ id: asset1 }, { id: asset2 }]);
  assert.equal((await call('/api/assets/search-page', 'POST', { personIds: [p1], page: 0 })).status, 400);
  assert.equal((await call('/api/assets/search-page', 'POST', { personIds: [], albumIds: [] })).status, 400);
  assert.equal((await call('/api/assets/search-page', 'POST', { personIds: [p1], cursor: 'x'.repeat(2049) })).status, 400);
  assert.equal((await call('/api/assets/search-page', 'POST', { personIds: [p1], size: 24 })).status, 400);
  assert.equal((await call('/api/assets/search-page', 'POST', { personIds: [p1], size: 100 })).status, 200);
  assert.equal(calls.at(-1).size, 100);
  mode = 'cursor';
  const cursorFirst = await (await call('/api/assets/search-page', 'POST', { personIds: [p1] })).json();
  assert.deepEqual(cursorFirst, { items: [{ id: asset1 }], nextCursor: 'next-cursor', nextPage: null });
  const cursorSecond = await (await call('/api/assets/search-page', 'POST', { personIds: [p1], cursor: cursorFirst.nextCursor })).json();
  assert.deepEqual(cursorSecond, { items: [{ id: asset2 }], nextCursor: null, nextPage: null });
  mode = 'error';
  const failed = await call('/api/assets/search-page', 'POST', { personIds: [p1] });
  assert.equal(failed.status, 502);
  const failure = await failed.json();
  const message = failure.error;
  assert.match(message, /Immich.*HTTP 401/);
  assert.doesNotMatch(message, /super-secret/);
  assert.equal(failure.retryable, undefined);
  mode = 'busy';
  const busy = await call('/api/assets/search-page', 'POST', { personIds: [p1] });
  assert.equal(busy.status, 502);
  assert.equal((await busy.json()).retryable, true);
  mode = 'hang';
  const controller = new AbortController();
  const pending = fetch(`${base}/api/assets/search-page`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ personIds: [p1] }), signal: controller.signal });
  await started;
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await Promise.race([closed, new Promise((_, reject) => setTimeout(() => reject(new Error('Immich request was not cancelled')), 2000))]);
});
