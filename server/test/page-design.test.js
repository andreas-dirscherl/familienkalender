import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('page designs round-trip independently and invalid designs are rejected', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'familienkalender-design-'));
  const server = createServer(createApp({ dataDir: dir, warmup: false, authentication: false }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/api/drafts`;
  const call = (url, method, body) => fetch(url, {
    method, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const legacy = {
    name: 'Kalender',
    options: { year: 2027, format: 'A4', orientation: 'portrait', cover: true, count: 3 },
    people: [], months: Array.from({ length: 12 }, () => ({ selected: [], suggestions: [], positions: {} })),
  };
  let response = await call(base, 'POST', legacy);
  assert.equal(response.status, 201);
  const savedLegacy = await response.json();
  assert.equal(savedLegacy.months[0].design, undefined);
  const coverDesign = { photoLayout: 'focus', decoration: 'wedding', photoCount: 2 };
  const monthDesign = { photoLayout: 'stack', decoration: 'christmas', photoCount: 4 };
  const photo = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const hidden = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const third = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const draft = { ...legacy, cover: { selected: [photo, hidden, third], positions: { [third]: { x: 20, y: 80, zoom: 2 } }, design: coverDesign },
    months: legacy.months.map((month, index) => index === 11 ? { ...month, design: monthDesign } : month) };
  response = await call(`${base}/${savedLegacy.id}`, 'PUT', draft);
  assert.equal(response.status, 200);
  const loaded = await (await call(`${base}/${savedLegacy.id}`, 'GET')).json();
  assert.deepEqual(loaded.cover.design, coverDesign);
  assert.deepEqual(loaded.cover.selected, [photo, hidden, third]);
  assert.deepEqual(loaded.cover.positions[third], { x: 20, y: 80, zoom: 2 });
  assert.deepEqual(loaded.months[11].design, monthDesign);
  assert.equal(loaded.months[0].design, undefined);
  for (const design of [null, {}, { ...coverDesign, photoCount: 0 }, { ...coverDesign, photoCount: 5 }, { ...coverDesign, photoCount: '2' },
    { ...coverDesign, photoLayout: 'unknown' }, { ...coverDesign, decoration: 'unknown' }]) {
    assert.equal((await call(base, 'POST', { ...draft, cover: { ...draft.cover, design } })).status, 400);
    assert.equal((await call(base, 'POST', { ...draft, months: [{ ...draft.months[0], design }, ...draft.months.slice(1)] })).status, 400);
  }
});
