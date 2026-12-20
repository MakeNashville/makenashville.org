import { buildIcs } from '../lib/calendar/ics.mjs';
import { loadAll } from '../lib/calendar/load.mjs';

export async function GET() {
  const { events } = await loadAll();
  return new Response(buildIcs(events), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
  });
}
