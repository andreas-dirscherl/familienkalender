export const SCHOOL_CALENDAR_URL = 'https://www.km.bayern.de/ferientermine-abonnieren';
const MAX_BYTES = 512 * 1024;

export function isDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function calendarDate(value) {
  if (!/^\d{8}$/.test(value)) throw new Error('Invalid calendar date');
  const date = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  if (!isDateOnly(date)) throw new Error('Invalid calendar date');
  return date;
}

export function parseSchoolCalendar(text, year) {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  if (!unfolded.includes('BEGIN:VCALENDAR') || !unfolded.includes('END:VCALENDAR')) throw new Error('Invalid calendar');
  const periods = [];
  let event = null;
  for (const line of unfolded.split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') {
      if (event) throw new Error('Invalid calendar event');
      event = {};
    } else if (line === 'END:VEVENT') {
      if (!event?.start || !event.end || !event.name || event.start >= event.end) throw new Error('Invalid calendar event');
      periods.push(event);
      if (periods.length > 500) throw new Error('Too many calendar events');
      event = null;
    } else if (event) {
      const separator = line.indexOf(':');
      if (separator < 0) throw new Error('Invalid calendar event');
      const property = line.slice(0, separator).toUpperCase();
      const name = property.split(';')[0];
      const value = line.slice(separator + 1);
      if (['RRULE', 'RDATE', 'EXDATE', 'RECURRENCE-ID'].includes(name)) throw new Error('Unsupported calendar recurrence');
      if (name === 'DTSTART' || name === 'DTEND') {
        if (!property.split(';').includes('VALUE=DATE')) throw new Error('Unsupported calendar date');
        event[name === 'DTSTART' ? 'start' : 'end'] = calendarDate(value);
      } else if (name === 'SUMMARY') {
        event.name = value.replace(/\\([nN,;\\])/g, (_, character) => /[nN]/.test(character) ? ' ' : character).trim();
        if (!event.name || event.name.length > 100) throw new Error('Invalid calendar summary');
      }
    }
  }
  if (event || !periods.length) throw new Error('Invalid calendar');
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const matching = periods.filter((period) => period.start <= last && period.end > first);
  if (matching.length > 100) throw new Error('Too many calendar events in year');
  if (!matching.some((period) => period.start <= first) || !matching.some((period) => period.end > last) || matching.length < 5) {
    return null;
  }
  return { year, periods: matching.sort((a, b) => a.start.localeCompare(b.start)) };
}

export async function fetchSchoolCalendar(year, fetchImpl = fetch) {
  const response = await fetchImpl(SCHOOL_CALENDAR_URL, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok || !response.body) throw new Error('School calendar unavailable');
  const parts = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error('School calendar too large');
    parts.push(chunk);
  }
  return parseSchoolCalendar(Buffer.concat(parts).toString('utf8'), year);
}
