import { test } from 'node:test'
import assert from 'node:assert/strict'
import { birthday, birthdaysFor, findMonthPhotos, rankAssets } from '../src/calendar.js'

const person = { id: 'a', name: 'Max', birthDate: '2000-02-29T00:00:00Z' }
const relative = { id: 'b', name: 'Anna' }

test('birthdays use the calendar date and exclude years before birth', () => {
  assert.deepEqual(birthday(person), { year: 2000, month: 1, day: 29 })
  assert.deepEqual(birthdaysFor([person], 1, 29, 2024), [person])
  assert.deepEqual(birthdaysFor([person], 1, 28, 2025), [person])
  assert.deepEqual(birthdaysFor([person], 1, 28, 2024), [])
  assert.deepEqual(birthdaysFor([person], 1, 29, 1999), [])
  assert.equal(birthday({}), null)
})

test('shared family photos take priority and are deduplicated', async () => {
  const calls = []
  const result = await findMonthPhotos([person], [person, relative], 1, 2024, [], async (ids) => {
    calls.push(ids)
    return [{ id: 'shared', type: 'IMAGE' }, { id: 'shared', type: 'IMAGE' }]
  })
  assert.deepEqual(calls, [['a', 'b']])
  assert.deepEqual(result.map((asset) => asset.id), ['shared'])
})

test('individual and album searches are fallbacks in that order', async () => {
  const calls = []
  const result = await findMonthPhotos([person], [relative], 1, 2024, ['album'], async (ids) => {
    calls.push(ids)
    return ids.length ? [] : [{ id: 'album-photo' }]
  })
  assert.deepEqual(calls, [['a', 'b'], ['a'], []])
  assert.equal(result[0].id, 'album-photo')
})

test('only images are ranked and favorites come first', () => {
  const result = rankAssets([{ id: 'video', type: 'VIDEO' }, { id: 'other', type: 'IMAGE' }, { id: 'favorite', isFavorite: true }])
  assert.deepEqual(result.map((asset) => asset.id), ['favorite', 'other'])
})
