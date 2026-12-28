export function birthday(person) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(person.birthDate || '')
  return match ? { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) } : null
}

export function movePhotoPosition(position, deltaX, deltaY, width, height, imageWidth, imageHeight, zoom = 1) {
  if (!width || !height || !imageWidth || !imageHeight) return position
  const scale = Math.max(width / imageWidth, height / imageHeight) * zoom
  const overflowX = Math.max(0, imageWidth * scale - width)
  const overflowY = Math.max(0, imageHeight * scale - height)
  const move = (value, delta, overflow) => overflow > 0.01
    ? Math.max(0, Math.min(100, value - delta / overflow * 100))
    : value
  return { x: move(position.x, deltaX, overflowX), y: move(position.y, deltaY, overflowY) }
}

export function coverFromMonths(months) {
  const first = months.find((month) => month.selected.length)
  return first ? { selected: [...first.selected], positions: { ...first.positions } } : { selected: [], positions: {} }
}

export function fillPagePhotos(selected, candidates, count) {
  const result = [...selected]
  const ids = new Set(result.map((photo) => photo.id))
  for (const photo of candidates) {
    if (result.length >= count) break
    if (!ids.has(photo.id)) { result.push(photo); ids.add(photo.id) }
  }
  return result
}

export function calendarDate(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function bavarianHolidays(year, { includeAssumption = false, includeAugsburg = false } = {}) {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  const easter = Date.UTC(year, month - 1, day)
  const fixed = (monthNumber, dayNumber, name) => ({ date: calendarDate(year, monthNumber - 1, dayNumber), name })
  const relative = (days, name) => ({ date: new Date(easter + days * 86400000).toISOString().slice(0, 10), name })
  return [
    fixed(1, 1, 'Neujahr'), fixed(1, 6, 'Heilige Drei Könige'),
    relative(-2, 'Karfreitag'), relative(1, 'Ostermontag'), fixed(5, 1, 'Tag der Arbeit'),
    relative(39, 'Christi Himmelfahrt'), relative(50, 'Pfingstmontag'), relative(60, 'Fronleichnam'),
    ...(includeAugsburg ? [fixed(8, 8, 'Augsburger Friedensfest')] : []),
    ...(includeAssumption ? [fixed(8, 15, 'Mariä Himmelfahrt')] : []),
    fixed(10, 3, 'Tag der Deutschen Einheit'), fixed(11, 1, 'Allerheiligen'),
    fixed(12, 25, '1. Weihnachtstag'), fixed(12, 26, '2. Weihnachtstag'),
  ].sort((a, b) => a.date.localeCompare(b.date))
}

export function schoolBreakFor(date, periods) {
  return periods.find((period) => period.start <= date && date < period.end) || null
}

export function birthdaysFor(people, month, day, year) {
  return people.filter((person) => {
    const date = birthday(person)
    const observedDay = date?.month === 1 && date.day === 29 && new Date(year, 1, 29).getMonth() !== 1 ? 28 : date?.day
    return date && date.month === month && observedDay === day && year >= date.year
  })
}

export function eventsFor(events, month, day, year) {
  return events.filter((event) => {
    const date = birthday({ birthDate: event.date })
    if (!date || date.year > year || (!event.annual && date.year !== year)) return false
    const observedDay = date.month === 1 && date.day === 29 && new Date(year, 1, 29).getMonth() !== 1 ? 28 : date.day
    return date.month === month && observedDay === day
  })
}

export async function findEventPhoto(event, search) {
  if (!event.personIds.length) return null
  const results = rankAssets(await search(event.personIds))
  return results[0] || null
}

function quality(asset) {
  return (asset.isFavorite ? 60 : 0) + Math.min(Number(asset.exifInfo?.exifImageWidth || 0) * Number(asset.exifInfo?.exifImageHeight || 0) / 1e6, 20) + Math.random() * 20
}

const RELEVANCE_WEIGHT = 500
const MONTH_BONUS = 400
const SMALL_GROUP = 4
const PERSON_PENALTY = 150
const MAX_PENALTY = 900

// How well a photo fits the page: close family and the birthday children on it, taken in the month,
// not too many people (large groups are avoided where possible).
function scoreAsset(asset, context) {
  let relevance = context.viaCelebrant.has(asset.id) ? 3 : 0
  let penalty = 0
  if (Array.isArray(asset.peopleIds)) {
    const present = new Set(asset.peopleIds)
    const celebrants = context.celebrantIds.filter((id) => present.has(id)).length
    const family = context.familyIds.filter((id) => present.has(id)).length
    const familyOthers = context.familyIds.filter((id) => present.has(id) && !context.celebrantIds.includes(id)).length
    if (context.celebrantIds.length > 1) relevance = Math.min(family, 4) + (celebrants ? 1 : 0)
    else if (context.celebrantIds.length === 1) relevance = (celebrants ? 3 : 0) + Math.min(familyOthers, 2)
    else relevance = Math.min(family, 3)
    penalty = Math.min(Math.max(0, present.size - SMALL_GROUP) * PERSON_PENALTY, MAX_PENALTY)
  }
  return relevance * RELEVANCE_WEIGHT + (takenMonth(asset) === context.month ? MONTH_BONUS : 0) - penalty + quality(asset)
}

// Without a context only the image quality counts (favorites first).
export function rankAssets(assets, context = null) {
  return [...new Map(assets.filter((asset) => asset?.id && (!asset.type || asset.type === 'IMAGE')).map((asset) => [asset.id, asset])).values()]
    .map((asset) => ({ asset, score: context ? scoreAsset(asset, context) : quality(asset) }))
    .sort((a, b) => b.score - a.score)
    .map(({ asset }) => asset)
}

export const EXTRA_PHOTOS = 10
const MAX_SUGGESTIONS = 40

export function takenMonth(asset) {
  const match = /^\d{4}-(\d{2})/.exec(asset.localDateTime || '')
  return match ? Number(match[1]) - 1 : null
}

function waitForRetry(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, ms)
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

export async function searchPhotoPages(personIds, { matchAny = false, ...options }, fetchPage, onPage = () => {},
  { signal, onStatus = () => {}, wait = waitForRetry } = {}) {
  const found = new Map()
  const searches = matchAny ? personIds.map((id) => [id]) : [personIds]
  for (const [index, ids] of searches.entries()) {
    let page = 1
    let cursor
    let size = 250
    const seenCursors = new Set()
    const personAssets = new Set()
    for (let count = 0; ; count++) {
      if (count >= 1000) throw new Error('Die Fotosuche hat das Seitenlimit überschritten.')
      let result
      for (let attempt = 1; attempt <= 3; attempt++) {
        signal?.throwIfAborted()
        const status = { personIds: ids, index: index + 1, total: searches.length, page: count + 1, attempt, size }
        onStatus({ ...status, state: 'loading' })
        try {
          result = await fetchPage({ ...options, personIds: ids, page, size, ...(cursor && { cursor }) })
          break
        } catch (error) {
          if (signal?.aborted) throw error
          const retryable = error.body?.retryable === true || error.name === 'TimeoutError' || error instanceof TypeError ||
            (!error.body?.error && [502, 503, 504].includes(error.status))
          if (!retryable || attempt === 3) throw error
          if (count === 0) size = attempt === 1 ? 100 : 50
          onStatus({ ...status, state: 'retry', nextAttempt: attempt + 1, nextSize: size })
          await wait(attempt * 1000, signal)
        }
      }
      if (!Array.isArray(result?.items)) throw new Error('Immich hat eine ungültige Fotoantwort zurückgegeben.')
      for (const asset of result.items) {
        if (!asset || typeof asset.id !== 'string') throw new Error('Immich hat eine ungültige Fotoantwort zurückgegeben.')
        found.set(asset.id, asset)
        personAssets.add(asset.id)
        if (personAssets.size > 50000) throw new Error('Die Fotosuche hat das Ergebnislimit überschritten.')
      }
      onPage()
      if (result.nextCursor) {
        if (typeof result.nextCursor !== 'string' || seenCursors.has(result.nextCursor)) throw new Error('Immich hat eine ungültige Fotoseite zurückgegeben.')
        seenCursors.add(result.nextCursor)
        cursor = result.nextCursor
      } else if (result.nextPage != null) {
        if (cursor || !Number.isSafeInteger(result.nextPage) || result.nextPage <= page) throw new Error('Immich hat eine ungültige Fotoseite zurückgegeben.')
        page = result.nextPage
      } else break
    }
  }
  return [...found.values()]
}

// One pass over all photos of the family members, grouped by the calendar month they were taken in.
export async function loadFamilyPhotos(family, search) {
  const byMonth = Array.from({ length: 12 }, () => [])
  if (!family.length) return { byMonth, all: [] }
  const all = await search(family.map((person) => person.id), { matchAny: true })
  for (const asset of all) {
    const month = takenMonth(asset)
    if (month !== null) byMonth[month].push(asset)
  }
  return { byMonth, all }
}

export async function findMonthPhotos(people, family, month, year, albumIds, search, familyPhotos = { byMonth: [], all: [] }) {
  const celebrants = people.filter((person) => birthday(person)?.month === month && birthday(person).year <= year)
  const familyIds = family.map((person) => person.id)
  const pairs = celebrants.flatMap((person) => family.filter((relative) => relative.id !== person.id).map((relative) => [person.id, relative.id]))
  const found = []
  // With several birthday children the close family is shown: also look for photos of those who belong to it together.
  const closeFamily = celebrants.filter((person) => familyIds.includes(person.id)).map((person) => person.id)
  if (celebrants.length > 1 && closeFamily.length > 1) found.push(...await search(closeFamily))
  for (const pair of pairs) found.push(...await search(pair))
  if (!found.length) for (const person of celebrants) found.push(...await search([person.id]))
  const context = { month, celebrantIds: celebrants.map((person) => person.id), familyIds, viaCelebrant: new Set(found.map((asset) => asset.id)) }
  // Months without birthdays (or with too few photos) are filled with family photos, preferably from that month.
  let result = rankAssets([...found, ...(familyPhotos.byMonth[month] || [])], context)
  if (!result.length && albumIds.length) result = rankAssets(await search([]), context)
  if (!result.length) result = rankAssets(familyPhotos.all, context)
  return result.slice(0, MAX_SUGGESTIONS).map((asset) => ({ id: asset.id }))
}
