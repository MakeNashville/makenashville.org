import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

export const GET: APIRoute = async ({ site }) => {
  const shops = (await getCollection('shops')).sort((a, b) => a.data.order - b.data.order);
  const url = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, site).href;

  const body = `# Make Nashville

> Make Nashville is a volunteer-run 501(c)(3) nonprofit community makerspace in Nashville, Tennessee, with 12,000 square feet of shared shops and tools. "Like a gym, but with tools for making stuff."

- Address: 620b Davidson St, Nashville, TN 37213
- Email: info@makenashville.org
- Membership: $75/month, no contract, cancel anytime. 18+ with valid photo ID. Includes 24/7 access by key fob.
- How to join: visit an open house (every two weeks, alternating Wednesdays and Fridays at 6 PM), sign the membership agreement, then complete orientations for the shops you want to use.
- Classes: member-led classes and workshops, some open to the public, listed on Eventbrite.

## Shops

${shops.map(s => `- ${s.data.title}: ${s.data.tagline}${s.data.orientationRequired ? ' (orientation required)' : ''}`).join('\n')}

## Pages

- [Home](${url('')}): overview of the makerspace
- [Our Space](${url('our-space/')}): each shop and its equipment
- [Get Involved](${url('get-involved/')}): membership, pricing, policies, volunteering, donations
- [Calendar](${url('calendar/')}): classes, workshops, orientations, and open houses
- [History](${url('history/')}): how Make Nashville started
- [Sponsors](${url('sponsors/')}): organizations that support Make Nashville

## Links

- [Classes on Eventbrite](https://www.eventbrite.com/o/make-nashville-9796500814)
- [Open house RSVP](https://www.eventbrite.com/e/165415485169)
- [Donate](https://go.makenashville.org/sustaining)
- [Instagram](https://www.instagram.com/makenashville/)
`;

  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
