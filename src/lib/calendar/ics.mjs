import ICAL from 'ical.js';

export function buildIcs(events, now = new Date()) {
  const calendar = new ICAL.Component(['vcalendar', [], []]);
  calendar.addPropertyWithValue('prodid', '-//Make Nashville//Events Calendar//EN');
  calendar.addPropertyWithValue('version', '2.0');
  calendar.addPropertyWithValue('calscale', 'GREGORIAN');
  calendar.addPropertyWithValue('method', 'PUBLISH');
  calendar.addPropertyWithValue('x-wr-calname', 'Make Nashville');
  calendar.addPropertyWithValue('x-wr-caldesc', 'Classes, workshops, orientations, and open houses at Make Nashville.');
  calendar.addPropertyWithValue('x-wr-timezone', 'America/Chicago');
  calendar.addPropertyWithValue('x-published-ttl', 'PT4H');
  calendar.addPropertyWithValue('refresh-interval', ICAL.Duration.fromString('PT4H'));

  const stamp = ICAL.Time.fromJSDate(now, true);

  for (const e of events) {
    const vevent = new ICAL.Component('vevent');
    const event = new ICAL.Event(vevent);
    event.uid = `${e.id}@makenashville.org`;
    vevent.addPropertyWithValue('dtstamp', stamp);

    let summary = e.session ? `${e.title} (Day ${e.session})` : e.title;
    if (e.membersOnly) summary += ' (Members only)';
    event.summary = summary;

    if (e.allDay) {
      event.startDate = ICAL.Time.fromDateString(e.dayKey);
    } else {
      event.startDate = ICAL.Time.fromJSDate(new Date(e.start), true);
      if (e.end) event.endDate = ICAL.Time.fromJSDate(new Date(e.end), true);
    }
    if (e.location) event.location = e.location;
    if (e.url) {
      vevent.addPropertyWithValue('url', e.url);
      event.description = `Details and tickets: ${e.url}`;
    }
    if (e.membersOnly) vevent.addPropertyWithValue('categories', 'Members only');
    if (e.openHouse) vevent.addPropertyWithValue('categories', 'Open house');

    calendar.addSubcomponent(vevent);
  }

  return calendar.toString().replace(/\r?\n/g, '\r\n') + '\r\n';
}
