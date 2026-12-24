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
  let badRemote = false;
  let peopleMode = 'default';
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
        res.end(JSON.stringify({ people: [page === 1 ? { id: p1, name: 'One', birthDate: '1990-01-02', thumbnailPath: '/x' } : { id: p2, name: 'Two', birthDate: '1991-03-04' }, { id: p1.replace(/a/g, 'c'), name: 'No birthday' }, { id: p1.replace(/a/g, 'd'), name: '', birthDate: '1980-01-01' }], hasNextPage: page === 1 }));
      } else if (peopleMode === 'legacy') {
        res.end(JSON.stringify({ people: [{ id: page === 1 ? p1 : p2, name: page === 1 ? 'One' : 'Two', birthDate: page === 1 ? '1990-01-02' : '1991-03-04' }], total: 2, hidden: 1 }));
      } else if (peopleMode === 'unnamed-tail') {
        res.end(JSON.stringify({ people: page === 1 ? [{ id: p1, name: 'One', birthDate: '1990-01-02' }] : [{ id: p2, name: '', birthDate: '1991-03-04' }], hasNextPage: true }));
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
      const items = body.personIds?.length && body.page === 1
        ? [{ id: asset1 }] : [{ id: asset1 }, { id: asset2 }];
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ assets: { items, nextPage: body.personIds?.length && body.page === 1 ? '2' : null } }));
    } else if (req.url.includes('/thumbnail') || req.url.endsWith('/original')) {
      res.writeHead(200, { 'content-type': 'image/jpeg' }).end('image-data');
    } else {
      res.writeHead(404).end();
    }
  });
  const remoteUrl = await listen(remote);
  const server = createServer(createApp({ dataDir: path.join(dir, 'data'), distDir: dist, peopleCacheMs: 0 }));
  const base = await listen(server);
  t.after(async () => {
    await Promise.all([new Promise(resolve => server.close(resolve)), new Promise(resolve => remote.close(resolve))]);
    await rm(dir, { recursive: true, force: true });
  });
  const call = (route, method = 'GET', body) => fetch(base + route, {
    method, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });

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

  await t.test('people pagination supports current and older responses and rejects loops', async () => {
    peopleMode = 'paginated';
    assert.deepEqual(await (await call('/api/people')).json(), [{ id: p1, name: 'One', birthDate: '1990-01-02' }, { id: p2, name: 'Two', birthDate: '1991-03-04' }]);
    assert.ok(calls.filter(c => c.url.startsWith('/api/people?')).every(c => new URL(c.url, 'http://example.test').searchParams.get('withHidden') === 'true'));
    peopleMode = 'legacy';
    assert.deepEqual(await (await call('/api/people')).json(), [{ id: p1, name: 'One', birthDate: '1990-01-02' }, { id: p2, name: 'Two', birthDate: '1991-03-04' }]);
    peopleMode = 'unnamed-tail';
    const before = calls.length;
    assert.deepEqual(await (await call('/api/people')).json(), [{ id: p1, name: 'One', birthDate: '1990-01-02' }]);
    assert.equal(calls.slice(before).filter(c => c.url.startsWith('/api/people?')).length, 2);
    peopleMode = 'repeated';
    assert.equal((await call('/api/people')).status, 502);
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
    assert.deepEqual(await (await call('/api/people')).json(), [{ id: p1, name: 'Family', birthDate: '1990-01-02' }]);
    assert.deepEqual(await (await call('/api/albums')).json(), [{ id: album }]);
  });

  await t.test('search is targeted, paginated and deduplicated', async () => {
    const response = await call('/api/assets/search', 'POST', { personIds: [p1, p2], albumIds: [album] });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), [{ id: asset1 }, { id: asset2 }]);
    const searches = calls.filter(c => c.url === '/api/search/metadata');
    assert.deepEqual(searches.map(c => c.body), [
      { size: 1000, type: 'IMAGE', withExif: true, personIds: [p1, p2], albumIds: [album], page: 1 },
      { size: 1000, type: 'IMAGE', withExif: true, personIds: [p1, p2], albumIds: [album], page: 2 },
    ]);
    assert.equal((await call('/api/assets/search', 'POST', { personIds: [], albumIds: [album] })).status, 200);
    assert.equal((await call('/api/assets/search', 'POST', { personIds: [] })).status, 400);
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
    const response = await call('/api/people');
    assert.equal(response.status, 502);
    assert.equal((await response.text()).includes('super-secret'), false);
    assert.equal(await (await call('/some/page')).text(), '<main>calendar</main>');
    assert.equal((await call('/api/missing')).status, 404);
  });
});
