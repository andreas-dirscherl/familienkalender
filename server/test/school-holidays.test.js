import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchSchoolCalendar, parseSchoolCalendar, SCHOOL_CALENDAR_URL } from '../src/school-holidays.js';

const event = (start, end, summary) => [
  'BEGIN:VEVENT', `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, `SUMMARY:${summary}`, 'END:VEVENT',
].join('\r\n');
const calendar = ['BEGIN:VCALENDAR',
  event('20261224', '20270109', 'Weihnachtsferien'),
  event('20270208', '20270213', 'Frühjahrsferien'),
  event('20270322', '20270403', 'Osterferien'),
  event('20270518', '20270529', 'Pfingstferien'),
  event('20270802', '20270914', 'Sommerferien'),
  event('20271117', '20271118', 'unterrichtsfreier\r\n Tag'),
  event('20271224', '20280108', 'Weihnachtsferien'),
  'END:VCALENDAR',
].join('\r\n');

test('parses all-day dates, folded names and cross-year holidays without treating the end as inclusive', () => {
  const data = parseSchoolCalendar(calendar, 2027);
  assert.equal(data.periods.length, 7);
  assert.deepEqual(data.periods[0], { start: '2026-12-24', end: '2027-01-09', name: 'Weihnachtsferien' });
  assert.equal(data.periods[5].name, 'unterrichtsfreierTag');
  assert.equal(parseSchoolCalendar(calendar, 2028), null);
  assert.equal(parseSchoolCalendar(calendar.replace('20270109', '20261231'), 2027), null);
});

test('rejects malformed or recurring events instead of returning incomplete dates', () => {
  assert.throws(() => parseSchoolCalendar(calendar.replace('20270208', '20270230'), 2027));
  assert.throws(() => parseSchoolCalendar(calendar.replace('SUMMARY:Osterferien', 'RRULE:FREQ=YEARLY\r\nSUMMARY:Osterferien'), 2027));
  assert.throws(() => parseSchoolCalendar(calendar.replace('DTEND;VALUE=DATE:20270403', 'DTEND:20270403T000000Z'), 2027));
});

test('fetches only the official calendar and rejects failed or oversized responses', async () => {
  const fetcher = async (url, options) => {
    assert.equal(url, SCHOOL_CALENDAR_URL);
    assert.equal(options.redirect, 'error');
    return new Response(calendar, { status: 200 });
  };
  assert.equal((await fetchSchoolCalendar(2027, fetcher)).periods.length, 7);
  await assert.rejects(fetchSchoolCalendar(2027, async () => new Response('', { status: 503 })));
  await assert.rejects(fetchSchoolCalendar(2027, async () => new Response('x'.repeat(512 * 1024 + 1))));
});
