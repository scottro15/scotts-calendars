// Node tests for the Coach Studio (MAM) bookings sync helpers and Edge Function.
// No network, no secrets required.   node tests/mam_bookings_sync.test.mjs
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { chicagoWall, extId, eventFromBooking, applyMamBookings, EXT_PREFIX, isBookingSource } from '../supabase/functions/sync-mam-bookings/sync.mjs';

const assert = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok -', m); };

assert(chicagoWall('2026-12-02T16:00:00.000Z') === '2026-12-02T10:00', 'CST: 16:00Z is 10:00 America/Chicago');
assert(chicagoWall('2026-07-02T16:00:00.000Z') === '2026-07-02T11:00', 'CDT: 16:00Z is 11:00 America/Chicago');
assert(chicagoWall('') == null && chicagoWall('not-a-date') == null, 'chicagoWall rejects empty/invalid');
assert(extId('abc') === 'mam:abc' && extId('mam:abc') === 'mam:abc', 'extId is stable and prefixed once');
assert(isBookingSource('calendly') && isBookingSource('coach') && isBookingSource('group') && !isBookingSource('app') && !isBookingSource('practice'), 'only calendly/coach/group are booking sources');

const ev = eventFromBooking({
  id: 'inv_1', source: 'calendly', status: 'active', title: 'Mental Performance Meeting · Alexandra',
  start_time: '2026-12-02T16:00:00.000Z', end_time: '2026-12-02T17:00:00.000Z', location: 'Zoom'
}, 'owner-1');
assert(ev.calendar === 'mam' && ev.source === 'calendly' && ev.canceled === false && ev.externalId === 'mam:inv_1', 'eventFromBooking tags mam + calendly + external id');
assert(ev.start === '2026-12-02T10:00' && ev.end === '2026-12-02T11:00', 'eventFromBooking uses Chicago wall times');
assert(ev.title === 'Mental Performance Meeting · Alexandra' && ev.category === 'Mental Performance Meeting', 'title and category stay readable');

const noEnd = eventFromBooking({ id: 'x', source: 'coach', status: 'active', title: 'Skill Development · Jordan', start_time: '2026-12-02T20:00:00.000Z' }, 'o');
assert(noEnd.end === '2026-12-02T15:00', 'missing end_time falls back to start + 60 minutes in Chicago');

const canceled = eventFromBooking({ id: 'c1', source: 'calendly', status: 'canceled', title: 'Free Initial Assessment · Sam', start_time: '2026-12-02T22:00:00.000Z', end_time: '2026-12-02T22:30:00.000Z' }, 'o');
assert(canceled.canceled === true && canceled.source === 'calendly', 'canceled flag is set, booking is kept');

// ---- applyMamBookings: upsert, keep canceled, drop replaced old rows, no duplicates
const existing = [
  { id: 'row-old', externalId: 'mam:cal-old', source: 'calendly', start: '2026-12-02T09:00', title: 'Old slot', canceled: true },
  { id: 'row-keep', externalId: 'mam:keep-1', source: 'coach', start: '2026-12-02T14:00', title: 'Skill Development · Jordan', notes: 'keep my note', reminders: [30] }
];
const payload = {
  bookings: [
    { id: 'cal-old', source: 'calendly', status: 'canceled', title: 'Old slot', start_time: '2026-12-02T15:00:00.000Z', end_time: '2026-12-02T16:00:00.000Z' },
    { id: 'coach-new', source: 'coach', status: 'active', title: 'Skill Development · Jordan', start_time: '2026-12-02T16:30:00.000Z', end_time: '2026-12-02T17:00:00.000Z', replaces_id: 'cal-old' },
    { id: 'keep-1', source: 'coach', status: 'active', title: 'Skill Development · Jordan', start_time: '2026-12-02T20:00:00.000Z', end_time: '2026-12-02T20:30:00.000Z' },
    { id: 'grp-1', source: 'group', status: 'active', title: 'Mental Stability Community', start_time: '2026-12-03T00:00:00.000Z', end_time: '2026-12-03T01:00:00.000Z' },
    { id: 'cnx-1', source: 'calendly', status: 'canceled', title: 'Free Initial Assessment · Sam', start_time: '2026-12-02T22:00:00.000Z', end_time: '2026-12-02T22:30:00.000Z' }
  ]
};
const plan = applyMamBookings(existing, payload, { ownerId: 'owner-1' });
assert(plan.deletes.length === 1 && plan.deletes[0].id === 'row-old', 'replaced canceled Calendly event is deleted, not duplicated');
assert(!plan.upserts.some(e => e.externalId === 'mam:cal-old'), 'replaced canceled item is not upserted again');
const moved = plan.upserts.find(e => e.externalId === 'mam:coach-new');
assert(moved && moved.source === 'coach' && moved.start === '2026-12-02T10:30' && !moved.id, 'moved booking lands as a new coach event at the new time');
const kept = plan.upserts.find(e => e.externalId === 'mam:keep-1');
assert(kept && kept.id === 'row-keep' && kept.notes === 'keep my note' && kept.reminders[0] === 30, 'existing notes and reminders survive a poll');
const grp = plan.upserts.find(e => e.externalId === 'mam:grp-1');
assert(grp && grp.source === 'group' && grp.category === 'Group meeting', 'group meetings upsert with group source');
const cx = plan.upserts.find(e => e.externalId === 'mam:cnx-1');
assert(cx && cx.canceled === true && cx.title.includes('Sam'), 'standalone canceled booking stays on the calendar');
assert(plan.upserts.filter(e => e.externalId === 'mam:coach-new').length === 1, 'no duplicate for the moved booking');

// ---- Reminders (Scott 2026-12-08): 1 hour and 30 minutes before every booked appointment
assert(JSON.stringify(ev.reminders) === '[60,30]', 'new bookings get reminders 1 hour and 30 minutes before');
assert(JSON.stringify(canceled.reminders) === '[]', 'canceled bookings get no reminders');
assert(JSON.stringify(eventFromBooking({ id: 'r1', source: 'coach', status: 'active', title: 'x', start_time: '2026-12-02T20:00:00.000Z', reminders: [15] }, 'o').reminders) === '[15]', 'the feed can send its own reminder times');
assert(JSON.stringify(moved.reminders) === '[60,30]', 'a moved booking (new event) gets the reminders');
const plan2 = applyMamBookings([{ id: 'row-none', externalId: 'mam:n1', source: 'coach', start: '2026-12-02T14:00', title: 't', reminders: [] }], { bookings: [{ id: 'n1', source: 'coach', status: 'active', title: 'Skill Development · Jon Gray', start_time: '2026-12-02T20:00:00.000Z' }] }, { ownerId: 'o' });
assert(JSON.stringify(plan2.upserts[0].reminders) === '[60,30]' && plan2.upserts[0].title === 'Skill Development · Jon Gray', 'events already synced without reminders get them, and the full name');
const plan3 = applyMamBookings([{ id: 'row-c', externalId: 'mam:c9', source: 'coach', start: '2026-12-02T14:00', title: 't', reminders: [60, 30] }], { bookings: [{ id: 'c9', source: 'coach', status: 'canceled', title: 't', start_time: '2026-12-02T20:00:00.000Z' }] }, { ownerId: 'o' });
assert(JSON.stringify(plan3.upserts[0].reminders) === '[]', 'canceling a booking clears its reminders');

// ---- Edge Function: auth, fetch, persist (mocked fetch; temp file so Node can import the typeless TS)
const dir = mkdtempSync(join(tmpdir(), 'mamfn-'));
const src = readFileSync(new URL('../supabase/functions/sync-mam-bookings/index.ts', import.meta.url), 'utf8')
  .replace("from './sync.mjs'", `from '${pathToFileURL(fileURLToPath(new URL('../supabase/functions/sync-mam-bookings/sync.mjs', import.meta.url))).href}'`);
const f = join(dir, 'fn.mjs');
writeFileSync(f, src);
const F = await import(pathToFileURL(f).href);

assert(F.cronAuthorized(new Request('https://x', { headers: { 'x-cron-secret': 'abc' } }), { CRON_SECRET: 'abc' }), 'cron secret accepted');
assert(!F.cronAuthorized(new Request('https://x', { headers: { 'x-cron-secret': 'nope' } }), { CRON_SECRET: 'abc' }), 'wrong cron secret rejected');
assert(!F.cronAuthorized(new Request('https://x', { headers: { 'x-cron-secret': 'ab' } }), { CRON_SECRET: 'abc' }), 'length-mismatched cron secret rejected');
assert(F.cronAuthorized(new Request('https://x'), {}), 'cron auth open when no secret is configured (local tests)');
assert(F.cronAuthorized(new Request('https://x', { headers: { Authorization: 'Bearer sync-secret' } }), { SANDY_SYNC_SECRET: 'sync-secret' }), 'Worker Bearer SANDY_SYNC_SECRET is accepted');
assert(!F.cronAuthorized(new Request('https://x', { headers: { Authorization: 'Bearer nope' } }), { SANDY_SYNC_SECRET: 'sync-secret' }), 'wrong Bearer secret is rejected');
assert(!F.cronAuthorized(new Request('https://x'), { SANDY_SYNC_SECRET: 'sync-secret' }), 'missing Bearer is rejected when only SANDY_SYNC_SECRET is set');
assert(F.cronAuthorized(new Request('https://x', { headers: { Authorization: 'Bearer sync-secret' } }), { CRON_SECRET: 'abc', SANDY_SYNC_SECRET: 'sync-secret' }), 'Bearer works even when CRON_SECRET is also set');
assert(F.cronAuthorized(new Request('https://x', { headers: { 'x-cron-secret': 'abc' } }), { CRON_SECRET: 'abc', SANDY_SYNC_SECRET: 'sync-secret' }), 'x-cron-secret still works when both secrets are set');
assert(!F.cronAuthorized(new Request('https://x', { headers: { Authorization: 'Bearer abc' } }), { CRON_SECRET: 'abc', SANDY_SYNC_SECRET: 'sync-secret' }), 'cron secret as Bearer is not accepted');

const restCalls = [];
const fetchFn = async (url, init = {}) => {
  const u = String(url);
  restCalls.push({ u, method: (init.method || 'GET'), body: init.body });
  if (u.includes('/auth/v1/admin/users')) return json({ users: [{ id: 'owner-1', email: 'scottro1522@gmail.com' }, { id: 'other', email: 'qa@example.com' }] });
  if (u.includes('/api/sandy/bookings')) {
    const h = init.headers || {};
    if (h.Authorization !== 'Bearer test-secret') return new Response('no', { status: 401 });
    return json({ ok: true, bookings: payload.bookings });
  }
  if (u.includes('/rest/v1/events') && (init.method || 'GET') === 'GET') {
    return json([{ id: 'row-old', external_id: 'mam:cal-old', source: 'calendly', start_at: '2026-12-02T09:00:00', title: 'Old slot', canceled: true },
      { id: 'row-keep', external_id: 'mam:keep-1', source: 'coach', start_at: '2026-12-02T14:00:00', title: 'Skill Development · Jordan', notes: 'keep my note', reminders: [30] }]);
  }
  if (init.method === 'DELETE' || init.method === 'PATCH' || init.method === 'POST') return json([{ ok: true }]);
  return new Response('unexpected ' + u, { status: 500 });
};
function json(obj) { return new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json' } }); }

const env = {
  SANDY_SYNC_SECRET: 'test-secret',
  MAM_BOOKINGS_URL: 'https://www.minds-above-matters.com/api/sandy/bookings',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
  OWNER_EMAIL: 'scottro1522@gmail.com'
};
const out = await F.runSync(env, fetchFn);
assert(out.ok && out.deletes === 1 && out.removed === 1, 'runSync deletes the replaced event: ' + JSON.stringify(out));
assert(out.saved >= 3 && out.upserts >= 3, 'runSync upserts the moved, kept, group, and canceled bookings');
assert(restCalls.some(c => c.method === 'DELETE' && c.u.includes('row-old')), 'delete targets the replaced row id');
assert(!restCalls.some(c => (c.body || '').includes('test-secret') && c.u.includes('/rest/v1/')), 'sync secret is not written to the events table');

let denied = 0;
try { await F.fetchMamBookings({ MAM_BOOKINGS_URL: env.MAM_BOOKINGS_URL, SANDY_SYNC_SECRET: 'wrong' }, fetchFn); } catch (e) { if (/HTTP 401/.test(e.message)) denied++; }
assert(denied === 1, 'wrong MAM feed secret is rejected');

console.log('ALL PASSED');
