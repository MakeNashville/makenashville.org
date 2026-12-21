import ICAL from 'ical.js';
import {
  cleanTitle,
  dayKey,
  eventbriteIdFromUrl,
  extractLink,
  htmlToText,
  isMembersOnly,
  isOpenHouse,
  parseSessions,
  zonedTimeToUtc,
} from './normalize.mjs';

export const GOOGLE_ICS_URL =
  'https://calendar.google.com/calendar/ical/c_f18e7a7eb0b7a33288598b83013ac0ad116d9806f3765301cc8fd6ed27df8e60%40group.calendar.google.com/public/basic.ics';
export const EVENTBRITE_ORGANIZER_ID = '9796500814';
export const EVENTBRITE_PAGE_URL = `https://www.eventbrite.com/o/make-nashville-${EVENTBRITE_ORGANIZER_ID}`;

const TIMEOUT_MS = 15_000;
// Multi-session classes can start well before the visible range; look back far
// enough to catch their later sessions.
const EVENTBRITE_LOOKBACK_DAYS = 120;
const EVENTBRITE_CONCURRENCY = 6;

function toEvent({ id, rawTitle, start, end, allDay, url, location, source, session: sessionOverride }) {
  const { title, session } = cleanTitle(rawTitle);
  return {
    id,
    title,
    session: sessionOverride ?? session,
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

// Expands one Eventbrite event into one calendar entry per session. Sessions come
// from a "Sessions:" line in the description; each uses the event's time of day.
export function expandEventbriteEvent(e, descriptionText = '') {
  const startKey = e.start.local.slice(0, 10);
  const startTime = e.start.local.slice(11);
  const endTime = e.end.local.slice(11);
  const timeZone = e.start.timezone;
  const rawTitle = e.name?.text ?? '';

  const parsed = parseSessions(descriptionText, startKey);
  if (parsed?.invalid.length) {
    console.warn(`[calendar] Eventbrite ${e.id} "${rawTitle}": couldn't read "${parsed.invalid.join('", "')}" in its Sessions line`);
  }
  const keys = parsed ? [...new Set([startKey, ...parsed.dates])].sort() : [startKey];
  const multi = keys.length > 1;

  return keys.map((key, i) => {
    const start = multi ? zonedTimeToUtc(key, startTime, timeZone) : new Date(e.start.utc);
    let end = multi ? zonedTimeToUtc(key, endTime, timeZone) : new Date(e.end.utc);
    if (end <= start) end = new Date(end.getTime() + 86_400_000);
    return toEvent({
      id: multi ? `eventbrite-${e.id}-${i + 1}` : `eventbrite-${e.id}`,
      rawTitle,
      start,
      end,
      allDay: false,
      url: e.url,
      location: e.online_event ? 'Online' : e.venue?.name,
      source: 'eventbrite',
      session: multi ? i + 1 : undefined,
    });
  });
}

async function eventbriteGet(path, token) {
  const res = await fetch(`https://www.eventbriteapi.com/v3/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Eventbrite responded ${res.status} for ${path.split('?')[0]}`);
  return res.json();
}

async function fetchDescription(id, token) {
  try {
    const data = await eventbriteGet(`events/${id}/structured_content/?purpose=listing`, token);
    return htmlToText(
      (data.modules ?? [])
        .filter((m) => m.type === 'text')
        .map((m) => m.data?.body?.text ?? '')
        .join('\n'),
    );
  } catch (error) {
    console.warn(`[calendar] Eventbrite ${id}: description unavailable, showing first session only (${error.message})`);
    return '';
  }
}

async function fetchEventbrite(rangeStart, rangeEnd, token) {
  const lookback = new Date(rangeStart.getTime() - EVENTBRITE_LOOKBACK_DAYS * 86_400_000);
  const listed = [];
  let continuation = null;
  do {
    const params = new URLSearchParams({
      status: 'live,started,ended,completed',
      order_by: 'start_asc',
      expand: 'venue',
      'start_date.range_start': lookback.toISOString().slice(0, 19) + 'Z',
      'start_date.range_end': rangeEnd.toISOString().slice(0, 19) + 'Z',
    });
    if (continuation) params.set('continuation', continuation);
    const data = await eventbriteGet(`organizers/${EVENTBRITE_ORGANIZER_ID}/events/?${params}`, token);
    listed.push(...(data.events ?? []).filter((e) => e.listed !== false));
    continuation = data.pagination?.has_more_items ? data.pagination.continuation : null;
  } while (continuation);

  const events = [];
  for (let i = 0; i < listed.length; i += EVENTBRITE_CONCURRENCY) {
    const batch = listed.slice(i, i + EVENTBRITE_CONCURRENCY);
    const descriptions = await Promise.all(batch.map((e) => fetchDescription(e.id, token)));
    batch.forEach((e, j) => events.push(...expandEventbriteEvent(e, descriptions[j])));
  }
  return events;
}

// Drops Google entries for sessions Eventbrite already provides, so a class entered
// both ways during the switch to Sessions lines only shows once.
export function dropDuplicateSessions(events) {
  const eventbriteDays = new Set(
    events.filter((e) => e.source === 'eventbrite').map((e) => `${e.id.split('-')[1]}|${e.dayKey}`),
  );
  return events.filter(
    (e) => e.source !== 'google' || !eventbriteDays.has(`${eventbriteIdFromUrl(e.url)}|${e.dayKey}`),
  );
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
    return { events: dropDuplicateSessions(events), failed };
  })();
  return cached;
}
