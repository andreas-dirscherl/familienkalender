export function birthday(person) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(person.birthDate || '')
  return match ? { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) } : null
}

export function birthdaysFor(people, month, day, year) {
  return people.filter((person) => {
    const date = birthday(person)
    const observedDay = date?.month === 1 && date.day === 29 && new Date(year, 1, 29).getMonth() !== 1 ? 28 : date?.day
    return date && date.month === month && observedDay === day && year >= date.year
  })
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
