import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthGrid,
  cleanTitle,
  dayKey,
  extractLink,
  groupByDay,
  isMembersOnly,
  isOpenHouse,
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

test('cleanTitle drops members-only wording in any casing', () => {
  assert.equal(cleanTitle('Woodshop Orientation (Members Only)').title, 'Woodshop Orientation');
  assert.equal(cleanTitle('Metal Shop Orientation (members only)').title, 'Metal Shop Orientation');
  assert.equal(cleanTitle('Wood Shop for Women (Members Only) [2]').title, 'Wood Shop for Women');
  assert.equal(cleanTitle('Philicam CNC Orientation - Advanced CNC (Members Only)').title, 'Philicam CNC Orientation - Advanced CNC');
  assert.equal(cleanTitle('Sit & Sew - Members Only').title, 'Sit & Sew');
});

test('open houses get a short title', () => {
  assert.equal(isOpenHouse('Open House at the Makerspace! Guided 1/2 hours tours start at 6PM-7:30PM'), true);
  assert.equal(isOpenHouse('Woodshop Orientation'), false);
  assert.equal(cleanTitle('Open House at the Makerspace! Guided 1/2 hours tours').title, 'Open House');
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

test('buildIcs produces a feed calendar apps can parse back', async () => {
  const { buildIcs } = await import('../ics.mjs');
  const ICAL = (await import('ical.js')).default;
  const ics = buildIcs(
    [
      { id: 'eventbrite-1', title: 'Woodshop Orientation', session: null, start: '2027-01-09T20:00:00.000Z', end: '2027-01-09T22:00:00.000Z', allDay: false, dayKey: '2027-01-09', url: 'https://www.eventbrite.com/e/1', location: 'Make Nashville', membersOnly: true, openHouse: false },
      { id: 'google-2', title: 'Pottery, Fundamentals; Clay', session: 4, start: '2027-01-10T00:00:00.000Z', end: null, allDay: true, dayKey: '2027-01-10', url: null, location: null, membersOnly: false, openHouse: false },
    ],
    new Date('2026-12-20T00:00:00Z'),
  );
  assert.match(ics, /\r\nREFRESH-INTERVAL;VALUE=DURATION:PT4H\r\n/);
  const events = new ICAL.Component(ICAL.parse(ics)).getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
  assert.equal(events.length, 2);
  assert.equal(events[0].summary, 'Woodshop Orientation (Members only)');
  assert.equal(events[0].startDate.toJSDate().toISOString(), '2027-01-09T20:00:00.000Z');
  assert.equal(events[0].component.getFirstPropertyValue('url'), 'https://www.eventbrite.com/e/1');
  assert.equal(events[1].summary, 'Pottery, Fundamentals; Clay (Day 4)');
  assert.equal(events[1].startDate.isDate, true);
  assert.equal(events[1].startDate.toString(), '2027-01-10');
});

test('parseSessions reads month names, ordinals, slashes, and years', async () => {
  const { parseSessions } = await import('../normalize.mjs');
  assert.equal(parseSessions('No schedule here', '2026-10-22'), null);
  assert.deepEqual(parseSessions('Intro\nSessions: Oct 22, Oct 29th, November 5th and 11/12\nMore', '2026-10-22'), {
    dates: ['2026-10-22', '2026-10-29', '2026-11-05', '2026-11-12'],
    invalid: [],
  });
  assert.deepEqual(parseSessions('Session: Jan 5, 2027; 1/12/27', '2027-01-05').dates, ['2027-01-05', '2027-01-12']);
});

test('parseSessions rolls past December and reports what it cannot read', async () => {
  const { parseSessions } = await import('../normalize.mjs');
  assert.deepEqual(parseSessions('Sessions: Dec 10, Dec 17, Jan 7', '2026-12-10').dates, ['2026-12-10', '2026-12-17', '2027-01-07']);
  const result = parseSessions('Sessions: Oct 22, Feb 30, Oct 29 (skipping Thanksgiving)', '2026-10-22');
  assert.deepEqual(result.dates, ['2026-10-22', '2026-10-29']);
  assert.deepEqual(result.invalid, ['Feb 30', '(skippingThanksgiving)']);
});

test('parseSessions ignores "sessions:" mid-sentence', async () => {
  const { parseSessions } = await import('../normalize.mjs');
  assert.equal(parseSessions('This class has eight sessions: see below.', '2026-10-22'), null);
});

test('zonedTimeToUtc handles both sides of daylight saving time', async () => {
  const { zonedTimeToUtc } = await import('../normalize.mjs');
  assert.equal(zonedTimeToUtc('2026-10-22', '18:00:00').toISOString(), '2026-10-22T23:00:00.000Z');
  assert.equal(zonedTimeToUtc('2026-11-05', '18:00:00').toISOString(), '2026-11-06T00:00:00.000Z');
});

const POTTERY = {
  id: '2002245581433',
  name: { text: 'Pottery Fundamentals:  8-week Ceramics Workshop' },
  start: { local: '2026-10-22T18:00:00', utc: '2026-10-22T23:00:00Z', timezone: 'America/Chicago' },
  end: { local: '2026-10-22T21:00:00', utc: '2026-10-23T02:00:00Z', timezone: 'America/Chicago' },
  url: 'https://www.eventbrite.com/e/pottery-tickets-2002245581433',
  venue: { name: 'Make Nashville Makerspace' },
};

test('expandEventbriteEvent creates one entry per session at the class time', async () => {
  const { expandEventbriteEvent } = await import('../sources.mjs');
  const sessions = expandEventbriteEvent(POTTERY, 'Sessions: Oct 29, Nov 5, Dec 3');
  assert.deepEqual(
    sessions.map((s) => [s.id, s.session, s.start, s.end]),
    [
      ['eventbrite-2002245581433-1', 1, '2026-10-22T23:00:00.000Z', '2026-10-23T02:00:00.000Z'],
      ['eventbrite-2002245581433-2', 2, '2026-10-29T23:00:00.000Z', '2026-10-30T02:00:00.000Z'],
      ['eventbrite-2002245581433-3', 3, '2026-11-06T00:00:00.000Z', '2026-11-06T03:00:00.000Z'],
      ['eventbrite-2002245581433-4', 4, '2026-12-04T00:00:00.000Z', '2026-12-04T03:00:00.000Z'],
    ],
  );
  assert.equal(sessions[3].dayKey, '2026-12-03');
  assert.equal(sessions[3].title, 'Pottery Fundamentals: 8-week Ceramics Workshop');
  assert.ok(sessions.every((s) => s.url === POTTERY.url));
});

test('expandEventbriteEvent leaves single-date events alone', async () => {
  const { expandEventbriteEvent } = await import('../sources.mjs');
  const [only, ...rest] = expandEventbriteEvent(POTTERY, 'Just a normal description.');
  assert.equal(rest.length, 0);
  assert.equal(only.id, 'eventbrite-2002245581433');
  assert.equal(only.session, null);
});

test('dropDuplicateSessions prefers Eventbrite sessions over matching Google entries', async () => {
  const { dropDuplicateSessions } = await import('../sources.mjs');
  const events = [
    { id: 'eventbrite-2002245581433-4', source: 'eventbrite', dayKey: '2026-12-03', url: POTTERY.url },
    { id: 'google-a', source: 'google', dayKey: '2026-12-03', url: 'https://www.eventbrite.com/e/2002245581433' },
    { id: 'google-b', source: 'google', dayKey: '2026-12-10', url: 'https://www.eventbrite.com/e/2002245581433' },
    { id: 'google-c', source: 'google', dayKey: '2026-12-09', url: null },
  ];
  assert.deepEqual(dropDuplicateSessions(events).map((e) => e.id), ['eventbrite-2002245581433-4', 'google-b', 'google-c']);
});
