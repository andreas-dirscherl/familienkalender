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

export async function findMonthPhotos(people, family, month, year, albumIds, search) {
  const celebrants = people.filter((person) => birthday(person)?.month === month && birthday(person).year <= year)
  const pairs = celebrants.flatMap((person) => family.filter((relative) => relative.id !== person.id).map((relative) => [person.id, relative.id]))
  let found = []
  for (const pair of pairs) found.push(...await search(pair))
  if (!found.length) for (const person of celebrants) found.push(...await search([person.id]))
  if (!found.length && albumIds.length) found = await search([])
  return rankAssets(found)
}
