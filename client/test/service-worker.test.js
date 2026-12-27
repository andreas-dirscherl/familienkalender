import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

test('private API images bypass both the service worker and HTTP cache', async () => {
  const handlers = {}
  const requests = []
  const self = { location: { origin: 'https://calendar.example.test' }, addEventListener: (name, handler) => { handlers[name] = handler } }
  const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8')
  runInNewContext(source, { self, URL, fetch: async (request, options) => { requests.push({ request, options }); return new Response() } })
  const request = new Request('https://calendar.example.test/api/assets/id/thumbnail')
  let response
  handlers.fetch({ request, respondWith: value => { response = value } })
  await response
  assert.equal(requests.length, 1)
  assert.equal(requests[0].request, request)
  assert.equal(requests[0].options.cache, 'no-store')
})
