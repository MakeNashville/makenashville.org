export const TIME_ZONE = 'America/Chicago';

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function dayKey(date) {
  return dayKeyFormat.format(date);
}

export function isMembersOnly(title) {
  return /\borientation\b|\bmembers?[\s-]*only\b/i.test(title);
}

export function isOpenHouse(title) {
  return /\bopen house\b/i.test(title);
}

export function cleanTitle(raw) {
  if (isOpenHouse(raw)) return { title: 'Open House', session: null };
  let title = raw.replace(/\s+/g, ' ').trim();
  let session = null;
  const prefix = title.match(/^\[Day\s*(\d+)\]\s*/i);
  if (prefix) {
    session = Number(prefix[1]);
    title = title.slice(prefix[0].length);
  }
  const suffix = title.match(/\s*\[(\d+)\]$/);
  if (suffix) {
    session = Number(suffix[1]);
    title = title.slice(0, suffix.index);
  }
  // The "Members" tag carries this, so drop it from the visible title.
  title = title.replace(/\s*[-–(]?\s*\bmembers?[\s-]*only\b\s*\)?/i, '').trim();
  return { title, session };
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

// Google wraps links as google.com/url?q=...; EventsCalendar.co links encode
// the Eventbrite event ID as base64url JSON. Resolve both to the real target.
export function resolveLink(raw) {
  let url = safeUrl(raw.replace(/&amp;/g, '&'));
  if (!url) return null;

  if (/(^|\.)google\.com$/.test(url.hostname) && url.pathname === '/url') {
    url = safeUrl(url.searchParams.get('q') ?? '');
    if (!url) return null;
  }

  if (url.hostname === 'mycalendar.page') {
    const token = url.pathname.split('/').filter(Boolean)[1];
    try {
      const data = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
      if (data.provider === 'eventbrite' && /^\d+$/.test(String(data.event))) {
        return `https://www.eventbrite.com/e/${data.event}`;
      }
    } catch {}
    return null;
  }

  return url.href;
}

export function extractLink(description) {
  if (!description) return null;
  const href = description.match(/href="([^"]+)"/i)?.[1];
  const bare = description.match(/https?:\/\/[^\s"<>]+/i)?.[0];
  return resolveLink(href ?? bare ?? '');
}

// Weeks run Sunday to Saturday. Keys are YYYY-MM-DD in TIME_ZONE.
export function buildMonthGrid(year, month, eventsByDay, todayKey) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cellCount = Math.ceil((first.getUTCDay() + daysInMonth) / 7) * 7;
  const start = Date.UTC(year, month - 1, 1 - first.getUTCDay());

  const weeks = [];
  for (let i = 0; i < cellCount; i++) {
    const date = new Date(start + i * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    const inMonth = date.getUTCMonth() === month - 1;
    if (i % 7 === 0) weeks.push([]);
    weeks.at(-1).push({
      key,
      day: date.getUTCDate(),
      inMonth,
      isToday: key === todayKey,
      isPast: key < todayKey,
      events: inMonth ? (eventsByDay.get(key) ?? []) : [],
    });
  }
  return weeks;
}

export function groupByDay(events) {
  const byDay = new Map();
  for (const event of events) {
    if (!byDay.has(event.dayKey)) byDay.set(event.dayKey, []);
    byDay.get(event.dayKey).push(event);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => (a.allDay === b.allDay ? a.start.localeCompare(b.start) : a.allDay ? -1 : 1));
  }
  return byDay;
}

// Current month plus the next `count - 1`, relative to `now` in TIME_ZONE.
export function monthsFrom(now, count) {
  const [y, m] = dayKey(now).split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(y, m - 1 + i, 1));
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    return { year, month, slug: `${year}-${String(month).padStart(2, '0')}` };
  });
}
