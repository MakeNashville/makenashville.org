import { buildMonthGrid, dayKey, groupByDay, monthsFrom } from './normalize.mjs';
import { getEvents } from './sources.mjs';

export const MONTH_COUNT = 3;

// Build-time "now". The deploy workflow rebuilds on a schedule to keep this current.
const now = new Date();
export const months = monthsFrom(now, MONTH_COUNT).map((m, i) => ({
  ...m,
  path: i === 0 ? 'calendar/' : `calendar/${m.slug}/`,
}));

export async function loadMonth(slug) {
  const first = months[0];
  const last = months.at(-1);
  // Pad a day each side; events are bucketed by local day key below.
  const rangeStart = new Date(Date.UTC(first.year, first.month - 1, 0));
  const rangeEnd = new Date(Date.UTC(last.year, last.month, 2));
  const { events, failed } = await getEvents(rangeStart, rangeEnd);

  const index = months.findIndex((m) => m.slug === slug);
  const month = months[index];
  const monthEvents = events.filter((e) => e.dayKey.startsWith(month.slug));
  const byDay = groupByDay(monthEvents);
  const todayKey = dayKey(now);

  return {
    month,
    prev: months[index - 1] ?? null,
    next: months[index + 1] ?? null,
    isCurrent: index === 0,
    weeks: buildMonthGrid(month.year, month.month, byDay, todayKey),
    agenda: [...byDay.entries()]
      .filter(([key]) => key >= todayKey)
      .sort(([a], [b]) => a.localeCompare(b)),
    failed,
  };
}
