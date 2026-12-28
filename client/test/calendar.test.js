import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bavarianHolidays, birthday, birthdaysFor, calendarDate, coverFromMonths, eventsFor, fillPagePhotos, findEventPhoto, findMonthPhotos, loadFamilyPhotos, movePhotoPosition, rankAssets, schoolBreakFor, searchPhotoPages } from '../src/calendar.js'

const person = { id: 'a', name: 'Max', birthDate: '2000-02-29T00:00:00Z' }
const relative = { id: 'b', name: 'Anna' }

test('Bavarian public holidays use Easter and omit municipality-specific holidays unless selected', () => {
  const holidays = bavarianHolidays(2027)
  assert.equal(holidays.length, 12)
  assert.equal(holidays.find((item) => item.name === 'Karfreitag').date, '2027-03-26')
  assert.equal(holidays.find((item) => item.name === 'Ostermontag').date, '2027-03-29')
  assert.equal(holidays.find((item) => item.name === 'Fronleichnam').date, '2027-05-27')
  assert.ok(!holidays.some((item) => item.date === '2027-08-15'))
  assert.deepEqual(bavarianHolidays(2028, { includeAssumption: true, includeAugsburg: true }).filter((item) => item.date.startsWith('2028-08')).map((item) => item.date), ['2028-08-08', '2028-08-15'])
  assert.equal(bavarianHolidays(2028).find((item) => item.name === 'Ostermontag').date, '2028-04-17')
})

test('school breaks include the first date and exclude the calendar end date across years', () => {
  const periods = [{ start: '2026-12-24', end: '2027-01-09', name: 'Weihnachtsferien' }]
  assert.equal(schoolBreakFor(calendarDate(2027, 0, 1), periods).name, 'Weihnachtsferien')
  assert.equal(schoolBreakFor('2027-01-08', periods).name, 'Weihnachtsferien')
  assert.equal(schoolBreakFor('2027-01-09', periods), null)
  assert.equal(schoolBreakFor('2026-12-23', periods), null)
})

test('annual and one-time events appear only on their observed dates', () => {
  const annual = { date: '2020-02-29', annual: true }
  const once = { date: '2024-02-29', annual: false }
  assert.deepEqual(eventsFor([annual, once], 1, 29, 2024), [annual, once])
  assert.deepEqual(eventsFor([annual, once], 1, 28, 2025), [annual])
  assert.deepEqual(eventsFor([annual], 1, 28, 2019), [])
})

test('event photo search uses all linked people and does not search for unlinked events', async () => {
  const calls = []
  const search = async (ids) => { calls.push(ids); return [{ id: 'joint', isFavorite: true }] }
  assert.equal((await findEventPhoto({ personIds: ['a', 'b'] }, search)).id, 'joint')
  assert.equal(await findEventPhoto({ personIds: [] }, search), null)
  assert.deepEqual(calls, [['a', 'b']])
})

test('dragging a covered photo moves the image with the pointer and clamps the crop', () => {
  const start = { x: 50, y: 50 }
  assert.deepEqual(movePhotoPosition(start, 25, 30, 100, 100, 200, 100), { x: 25, y: 50 })
  assert.deepEqual(movePhotoPosition(start, -25, 0, 100, 100, 200, 100), { x: 75, y: 50 })
  assert.deepEqual(movePhotoPosition(start, -100, 0, 100, 100, 200, 100), { x: 100, y: 50 })
  assert.deepEqual(movePhotoPosition(start, 100, 0, 100, 100, 200, 100), { x: 0, y: 50 })
  assert.deepEqual(movePhotoPosition(start, 0, -25, 100, 100, 100, 200), { x: 50, y: 75 })
  assert.deepEqual(movePhotoPosition(start, 20, 20, 100, 100, 100, 100), start)
  assert.deepEqual(movePhotoPosition(start, 20, 20, 100, 100, 0, 0), start)
  assert.deepEqual(movePhotoPosition(start, 25, -25, 100, 100, 100, 100, 2), { x: 25, y: 75 })
  assert.deepEqual(movePhotoPosition(start, 150, -150, 100, 100, 100, 100, 2), { x: 0, y: 100 })
})

test('legacy cover uses the first nonempty month and retains its crop', () => {
  const months = [{ selected: [], positions: {} }, { selected: ['a'], positions: { a: { x: 20, y: 80 } } }]
  assert.deepEqual(coverFromMonths(months), { selected: ['a'], positions: { a: { x: 20, y: 80 } } })
  assert.deepEqual(coverFromMonths([]), { selected: [], positions: {} })
})

test('changing page photo count preserves hidden selections and fills from unique candidates', () => {
  const selected = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const candidates = [{ id: 'a' }, { id: 'd' }, { id: 'd' }, { id: 'e' }]
  assert.deepEqual(fillPagePhotos(selected, candidates, 1), selected)
  assert.deepEqual(fillPagePhotos(selected, candidates, 4).map((photo) => photo.id), ['a', 'b', 'c', 'd'])
  assert.deepEqual(fillPagePhotos([], [{ id: 'd' }, { id: 'd' }], 4).map((photo) => photo.id), ['d'])
  assert.deepEqual(selected.map((photo) => photo.id), ['a', 'b', 'c'])
})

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

test('photo search loads each person and page separately and deduplicates results', async () => {
  const calls = []
  let progress = 0
  const photos = await searchPhotoPages(['a', 'b'], { albumIds: ['album'], matchAny: true }, async (body) => {
    calls.push(body)
    if (body.personIds[0] === 'a' && body.page === 1) return { items: [{ id: 'one' }], nextPage: 2, nextCursor: null }
    if (body.personIds[0] === 'a') return { items: [{ id: 'two' }], nextPage: null, nextCursor: null }
    return { items: [{ id: 'two' }, { id: 'three' }], nextPage: null, nextCursor: null }
  }, () => { progress++ })
  assert.deepEqual(calls, [
    { albumIds: ['album'], personIds: ['a'], page: 1, size: 250 },
    { albumIds: ['album'], personIds: ['a'], page: 2, size: 250 },
    { albumIds: ['album'], personIds: ['b'], page: 1, size: 250 },
  ])
  assert.deepEqual(photos.map((item) => item.id), ['one', 'two', 'three'])
  assert.equal(progress, 3)
})

test('photo search follows cursors and surfaces repeated cursors or request errors', async () => {
  const calls = []
  const result = await searchPhotoPages(['a', 'b'], { albumIds: [] }, async (body) => {
    calls.push(body)
    return body.cursor ? { items: [{ id: 'two' }], nextCursor: null, nextPage: null }
      : { items: [{ id: 'one' }], nextCursor: 'next', nextPage: null }
  })
  assert.deepEqual(result.map((item) => item.id), ['one', 'two'])
  assert.deepEqual(calls[1], { albumIds: [], personIds: ['a', 'b'], page: 1, size: 250, cursor: 'next' })
  await assert.rejects(searchPhotoPages(['a'], {}, async () => ({ items: [], nextCursor: 'repeat' })), /ungültige Fotoseite/)
  await assert.rejects(searchPhotoPages(['a'], {}, async () => { throw new Error('Verbindung fehlgeschlagen') }), /Verbindung fehlgeschlagen/)
})

test('transient failures retry smaller first pages but keep the same size for later pages', async () => {
  const calls = []
  const statuses = []
  const transient = Object.assign(new Error('timeout'), { body: { retryable: true } })
  const photos = await searchPhotoPages(['a'], {}, async (body) => {
    calls.push(body)
    if (calls.length === 1 || calls.length === 3) throw transient
    return { items: [{ id: `page-${body.page}` }], nextPage: body.page === 1 ? 2 : null }
  }, () => {}, { onStatus: (status) => statuses.push(status), wait: async () => {} })
  assert.deepEqual(calls.map(({ page, size }) => [page, size]), [[1, 250], [1, 100], [2, 100], [2, 100]])
  assert.deepEqual(photos.map((item) => item.id), ['page-1', 'page-2'])
  assert.deepEqual(statuses.filter((status) => status.state === 'retry').map((status) => status.nextAttempt), [2, 2])
})

test('permanent errors are not retried and cancelling stops retry waits', async () => {
  let calls = 0
  const permanent = Object.assign(new Error('forbidden'), { status: 502, body: { error: 'HTTP 401' } })
  await assert.rejects(searchPhotoPages(['a'], {}, async () => { calls++; throw permanent }, () => {}, { wait: async () => {} }), /forbidden/)
  assert.equal(calls, 1)
  const controller = new AbortController()
  await assert.rejects(searchPhotoPages(['a'], {}, async () => {
    calls++
    throw Object.assign(new Error('timeout'), { body: { retryable: true } })
  }, () => {}, { signal: controller.signal, onStatus: (status) => { if (status.state === 'retry') controller.abort() } }),
  { name: 'AbortError' })
  assert.equal(calls, 2)
})

test('retries are bounded and the final transient error is reported', async () => {
  const sizes = []
  await assert.rejects(searchPhotoPages(['a'], {}, async (body) => {
    sizes.push(body.size)
    throw Object.assign(new Error('Immich timeout'), { body: { retryable: true } })
  }, () => {}, { wait: async () => {} }), /Immich timeout/)
  assert.deepEqual(sizes, [250, 100, 50])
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
