import ICAL from 'ical.js';
import { cleanTitle, dayKey, extractLink, isMembersOnly, isOpenHouse } from './normalize.mjs';

export const GOOGLE_ICS_URL =
  'https://calendar.google.com/calendar/ical/c_f18e7a7eb0b7a33288598b83013ac0ad116d9806f3765301cc8fd6ed27df8e60%40group.calendar.google.com/public/basic.ics';
export const EVENTBRITE_ORGANIZER_ID = '9796500814';
export const EVENTBRITE_PAGE_URL = `https://www.eventbrite.com/o/make-nashville-${EVENTBRITE_ORGANIZER_ID}`;

const TIMEOUT_MS = 15_000;

function toEvent({ id, rawTitle, start, end, allDay, url, location, source }) {
  const { title, session } = cleanTitle(rawTitle);
  return {
    id,
    title,
    session,
    start: start.toISOString(),
    end: end?.toISOString() ?? null,
    allDay,
    dayKey: allDay ? start.toISOString().slice(0, 10) : dayKey(start),
    url,
    location: location || null,
    membersOnly: isMembersOnly(rawTitle),
    openHouse: isOpenHouse(rawTitle),
    source,
  };
}

export function parseGoogleIcs(text, rangeStart, rangeEnd) {
  const calendar = new ICAL.Component(ICAL.parse(text));
  for (const tz of calendar.getAllSubcomponents('vtimezone')) {
    ICAL.TimezoneService.register(tz);
  }

  const vevents = calendar.getAllSubcomponents('vevent');
  const exceptions = vevents.filter((v) => v.hasProperty('recurrence-id')).map((v) => new ICAL.Event(v));
  const events = [];

  const push = (item, startTime, endTime) => {
    if (item.component.getFirstPropertyValue('status') === 'CANCELLED') return;
    const allDay = startTime.isDate;
    const start = allDay ? new Date(`${startTime.toString()}T00:00:00Z`) : startTime.toJSDate();
    if (start < rangeStart || start >= rangeEnd) return;
    events.push(
      toEvent({
        id: `google-${item.uid}-${startTime.toString()}`,
        rawTitle: item.summary ?? '',
        start,
        end: endTime && !allDay ? endTime.toJSDate() : null,
        allDay,
        url: extractLink(item.description),
        location: item.location,
        source: 'google',
      }),
    );
  };

  for (const vevent of vevents) {
    if (vevent.hasProperty('recurrence-id')) continue;
    const event = new ICAL.Event(vevent);
    if (!event.isRecurring()) {
      push(event, event.startDate, event.endDate);
      continue;
    }
    for (const exception of exceptions) {
      if (exception.uid === event.uid) event.relateException(exception);
    }
    const iterator = event.iterator();
    for (let next = iterator.next(), i = 0; next && i < 1000; next = iterator.next(), i++) {
      if (next.toJSDate() >= rangeEnd) break;
      const details = event.getOccurrenceDetails(next);
      push(details.item, details.startDate, details.endDate);
    }
  }
  return events;
}

async function fetchGoogle(rangeStart, rangeEnd) {
  const res = await fetch(GOOGLE_ICS_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Google Calendar responded ${res.status}`);
  return parseGoogleIcs(await res.text(), rangeStart, rangeEnd);
}

async function fetchEventbrite(rangeStart, rangeEnd, token) {
  const events = [];
  let continuation = null;
  do {
    const url = new URL(`https://www.eventbriteapi.com/v3/organizers/${EVENTBRITE_ORGANIZER_ID}/events/`);
    url.searchParams.set('status', 'live');
    url.searchParams.set('order_by', 'start_asc');
    url.searchParams.set('expand', 'venue');
    url.searchParams.set('start_date.range_start', rangeStart.toISOString().slice(0, 19) + 'Z');
    url.searchParams.set('start_date.range_end', rangeEnd.toISOString().slice(0, 19) + 'Z');
    if (continuation) url.searchParams.set('continuation', continuation);

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Eventbrite responded ${res.status}`);
    const data = await res.json();

    for (const e of data.events ?? []) {
      if (e.listed === false) continue;
      events.push(
        toEvent({
          id: `eventbrite-${e.id}`,
          rawTitle: e.name?.text ?? '',
          start: new Date(e.start.utc),
          end: new Date(e.end.utc),
          allDay: false,
          url: e.url,
          location: e.online_event ? 'Online' : e.venue?.name,
          source: 'eventbrite',
        }),
      );
    }
    continuation = data.pagination?.has_more_items ? data.pagination.continuation : null;
  } while (continuation);
  return events;
}

let cached;

// Returns { events, failed } where `failed` lists sources that could not be loaded.
// Never throws, so a source outage degrades the page instead of breaking the deploy.
export function getEvents(rangeStart, rangeEnd) {
  cached ??= (async () => {
    const token = process.env.EVENTBRITE_TOKEN ?? import.meta.env?.EVENTBRITE_TOKEN;
    const [google, eventbrite] = await Promise.allSettled([
      fetchGoogle(rangeStart, rangeEnd),
      token ? fetchEventbrite(rangeStart, rangeEnd, token) : Promise.reject(new Error('EVENTBRITE_TOKEN not set')),
    ]);

    const failed = [];
    const events = [];
    for (const [name, result] of [['google', google], ['eventbrite', eventbrite]]) {
      if (result.status === 'fulfilled') {
        events.push(...result.value);
      } else {
        failed.push(name);
        console.warn(`[calendar] ${name} unavailable: ${result.reason.message}`);
      }
    }
    return { events, failed };
  })();
  return cached;
}
