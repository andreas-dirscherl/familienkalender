import { test } from 'node:test'
import assert from 'node:assert/strict'
import { birthday, birthdaysFor, findMonthPhotos, loadFamilyPhotos, rankAssets } from '../src/calendar.js'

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

test('family photos are grouped by the month they were taken in, in any year', async () => {
  const calls = []
  const photos = await loadFamilyPhotos([person, relative], async (ids, extra) => {
    calls.push([ids, extra])
    return [{ id: 'june-2022', localDateTime: '2022-06-01T10:00:00.000Z' }, { id: 'june-2023', localDateTime: '2023-06-30T10:00:00.000Z' }, { id: 'march', localDateTime: '2021-03-05T10:00:00.000Z' }, { id: 'undated' }]
  })
  assert.deepEqual(calls, [[['a', 'b'], { matchAny: true }]])
  assert.deepEqual(photos.byMonth[5].map((asset) => asset.id), ['june-2022', 'june-2023'])
  assert.deepEqual(photos.byMonth[2].map((asset) => asset.id), ['march'])
  assert.equal(photos.all.length, 4)
  assert.deepEqual((await loadFamilyPhotos([], async () => assert.fail())).all, [])
})

test('months without birthdays use family photos taken in that month and keep 10 extra suggestions', async () => {
  const familyPhotos = { byMonth: Array.from({ length: 12 }, () => []), all: [{ id: 'any-month' }] }
  familyPhotos.byMonth[5] = Array.from({ length: 14 }, (_, index) => ({ id: `june-${index}`, localDateTime: '2022-06-01T10:00:00.000Z' }))
  const search = async () => assert.fail('no birthday search expected')
  const june = await findMonthPhotos([person], [relative], 5, 2024, [], search, familyPhotos)
  assert.equal(june.length, 14)
  assert.ok(june.every((asset) => asset.id.startsWith('june-') && Object.keys(asset).join() === 'id'))
  const empty = await findMonthPhotos([person], [relative], 6, 2024, [], search, familyPhotos)
  assert.deepEqual(empty, [{ id: 'any-month' }])
})

test('birthday photos stay first and are topped up with family photos of the month', async () => {
  const familyPhotos = { byMonth: Array.from({ length: 12 }, () => []), all: [] }
  familyPhotos.byMonth[1] = [{ id: 'shared' }, { id: 'extra' }]
  const result = await findMonthPhotos([person], [relative], 1, 2024, [], async () => [{ id: 'shared' }], familyPhotos)
  assert.deepEqual(result.map((asset) => asset.id), ['shared', 'extra'])
})

test('photos from the month and with few people are preferred', async () => {
  const photos = [
    { id: 'other-month', localDateTime: '2022-03-01T10:00:00.000Z', peopleIds: ['a', 'b'] },
    { id: 'crowd', localDateTime: '2022-02-01T10:00:00.000Z', peopleIds: ['a', 'b', ...Array.from({ length: 9 }, (_, index) => `x${index}`)] },
    { id: 'same-month', localDateTime: '2022-02-01T10:00:00.000Z', peopleIds: ['a', 'b'] },
  ]
  const result = await findMonthPhotos([person], [relative], 1, 2024, [], async () => photos)
  assert.deepEqual(result.map((asset) => asset.id), ['same-month', 'other-month', 'crowd'])
})

test('with several birthday children the photos of the close family come first', async () => {
  const friend = { id: 'c', name: 'Friend', birthDate: '1990-02-10' }
  const calls = []
  const photos = [{ id: 'friend-only', peopleIds: ['c'] }, { id: 'family', peopleIds: ['a', 'b'] }, { id: 'friend-with-family', peopleIds: ['c', 'b'] }]
  const result = await findMonthPhotos([person, friend], [person, relative], 1, 2024, [], async (ids) => { calls.push(ids); return photos })
  assert.deepEqual(result.map((asset) => asset.id), ['family', 'friend-with-family', 'friend-only'])
  const twoFamily = { id: 'b', name: 'Anna', birthDate: '1991-02-02' }
  calls.length = 0
  await findMonthPhotos([person, twoFamily], [person, twoFamily], 1, 2024, [], async (ids) => { calls.push(ids); return photos })
  assert.deepEqual(calls[0], ['a', 'b'])
})

test('only images are ranked and favorites come first', () => {
  const result = rankAssets([{ id: 'video', type: 'VIDEO' }, { id: 'other', type: 'IMAGE' }, { id: 'favorite', isFavorite: true }])
  assert.deepEqual(result.map((asset) => asset.id), ['favorite', 'other'])
})
