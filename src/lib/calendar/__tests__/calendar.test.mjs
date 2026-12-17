import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthGrid,
  cleanTitle,
  dayKey,
  extractLink,
  groupByDay,
  isMembersOnly,
  monthsFrom,
} from '../normalize.mjs';
import { parseGoogleIcs } from '../sources.mjs';

test('isMembersOnly matches orientations and members-only wording', () => {
  assert.equal(isMembersOnly('Electronics Shop Orientation'), true);
  assert.equal(isMembersOnly('Wood Shop for Women (Members Only) [2]'), true);
  assert.equal(isMembersOnly('Member-only Sit & Sew'), true);
  assert.equal(isMembersOnly('Sewing for Beginners [6]'), false);
  assert.equal(isMembersOnly('Membership Open House'), false);
});

test('cleanTitle pulls session numbers from either format', () => {
  assert.deepEqual(cleanTitle('[Day 5] Machine Knitting for Beginners'), { title: 'Machine Knitting for Beginners', session: 5 });
  assert.deepEqual(cleanTitle('Pottery Fundamentals:  8-week Ceramics Workshop [4]'), {
    title: 'Pottery Fundamentals: 8-week Ceramics Workshop',
    session: 4,
  });
  assert.deepEqual(cleanTitle('CAD Club'), { title: 'CAD Club', session: null });
});

test('extractLink unwraps Google redirects', () => {
  const desc =
    'details: <a href="https://www.google.com/url?q=https://www.eventbrite.com/e/knitting-tickets-1970500894219?aff%3Doddtdtcreator&amp;sa=D&amp;source=calendar">x</a>';
  assert.equal(extractLink(desc), 'https://www.eventbrite.com/e/knitting-tickets-1970500894219?aff=oddtdtcreator');
});

test('extractLink decodes EventsCalendar links to Eventbrite', () => {
  const token = Buffer.from(JSON.stringify({ provider: 'eventbrite', calendar: '9796500814', event: '2002245581433' })).toString('base64url');
  const desc = `<a href="https://www.google.com/url?q=https://mycalendar.page/proj_x/${token}?guest%3Dg&amp;sa=D">x</a>`;
  assert.equal(extractLink(desc), 'https://www.eventbrite.com/e/2002245581433');
});

test('extractLink rejects non-http links and handles missing descriptions', () => {
  assert.equal(extractLink('<a href="javascript:alert(1)">x</a>'), null);
  assert.equal(extractLink(undefined), null);
  assert.equal(extractLink('see https://example.com/a for info'), 'https://example.com/a');
});

test('dayKey uses Nashville local date', () => {
  assert.equal(dayKey(new Date('2026-12-11T00:00:00Z')), '2026-12-10');
});

test('monthsFrom rolls over the year', () => {
  assert.deepEqual(
    monthsFrom(new Date('2026-12-12T12:00:00Z'), 3).map((m) => m.slug),
    ['2026-12', '2027-01', '2027-02'],
  );
});

test('buildMonthGrid pads to full Sunday-start weeks', () => {
  const events = groupByDay([{ dayKey: '2026-12-13', start: '2026-12-13T18:00:00Z', allDay: false }]);
  const weeks = buildMonthGrid(2026, 12, events, '2026-12-12');
  assert.equal(weeks.length, 5);
  assert.equal(weeks[0][0].key, '2026-11-29');
  assert.equal(weeks[0][0].inMonth, false);
  const flat = weeks.flat();
  assert.equal(flat.find((c) => c.key === '2026-12-12').isToday, true);
  assert.equal(flat.find((c) => c.key === '2026-12-11').isPast, true);
  assert.equal(flat.find((c) => c.key === '2026-12-13').events.length, 1);
});

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VTIMEZONE
TZID:America/Chicago
BEGIN:STANDARD
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
TZOFFSETFROM:-0500
TZOFFSETTO:-0600
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
TZOFFSETFROM:-0600
TZOFFSETTO:-0500
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:single
DTSTART:20261211T000000Z
DTEND:20261211T030000Z
SUMMARY:Pottery Fundamentals [7]
DESCRIPTION:<a href="https://www.eventbrite.com/e/1">tix</a>
END:VEVENT
BEGIN:VEVENT
UID:weekly
DTSTART;TZID=America/Chicago:20261202T180000
DTEND;TZID=America/Chicago:20261202T200000
RRULE:FREQ=WEEKLY;COUNT=4
SUMMARY:CAD Club
END:VEVENT
BEGIN:VEVENT
UID:weekly
RECURRENCE-ID;TZID=America/Chicago:20261216T180000
DTSTART;TZID=America/Chicago:20261216T180000
DTEND;TZID=America/Chicago:20261216T200000
STATUS:CANCELLED
SUMMARY:CAD Club
END:VEVENT
BEGIN:VEVENT
UID:allday
DTSTART;VALUE=DATE:20261224
DTEND;VALUE=DATE:20261225
SUMMARY:Closed for Holiday
END:VEVENT
BEGIN:VEVENT
UID:old
DTSTART:20260101T000000Z
DTEND:20260101T010000Z
SUMMARY:Old event
END:VEVENT
END:VCALENDAR`;

test('parseGoogleIcs expands recurrences, skips cancellations, and filters by range', () => {
  const events = parseGoogleIcs(ICS, new Date('2026-11-30T00:00:00Z'), new Date('2027-01-01T00:00:00Z'));
  const summary = events.map((e) => `${e.dayKey} ${e.title}`).sort();
  assert.deepEqual(summary, [
    '2026-12-02 CAD Club',
    '2026-12-09 CAD Club',
    '2026-12-10 Pottery Fundamentals',
    '2026-12-23 CAD Club',
    '2026-12-24 Closed for Holiday',
  ]);

  const cad = events.find((e) => e.dayKey === '2026-12-02');
  assert.equal(cad.start, '2026-12-03T00:00:00.000Z');

  const pottery = events.find((e) => e.title === 'Pottery Fundamentals');
  assert.equal(pottery.session, 7);
  assert.equal(pottery.url, 'https://www.eventbrite.com/e/1');

  assert.equal(events.find((e) => e.allDay).dayKey, '2026-12-24');
});
