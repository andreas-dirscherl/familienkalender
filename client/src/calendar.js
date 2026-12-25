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

export function rankAssets(assets) {
  return [...new Map(assets.filter((asset) => asset?.id && (!asset.type || asset.type === 'IMAGE')).map((asset) => [asset.id, asset])).values()]
    .map((asset) => ({ asset, score: (asset.isFavorite ? 1e15 : 0) + (Number(asset.exifInfo?.exifImageWidth || 0) * Number(asset.exifInfo?.exifImageHeight || 0)) + Math.random() * 1e6 }))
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
  const pairs = celebrants.flatMap((person) => family.filter((relative) => relative.id !== person.id).map((relative) => [person.id, relative.id]))
  let found = []
  for (const pair of pairs) found.push(...await search(pair))
  if (!found.length) for (const person of celebrants) found.push(...await search([person.id]))
  const primary = rankAssets(found)
  const used = new Set(primary.map((asset) => asset.id))
  // Months without birthdays (or with too few photos) are filled with family photos taken in that month.
  const supplement = rankAssets((familyPhotos.byMonth[month] || []).filter((asset) => !used.has(asset.id)))
  let result = [...primary, ...supplement]
  if (!result.length && albumIds.length) result = rankAssets(await search([]))
  if (!result.length) result = rankAssets(familyPhotos.all)
  return result.slice(0, MAX_SUGGESTIONS).map((asset) => ({ id: asset.id }))
}
