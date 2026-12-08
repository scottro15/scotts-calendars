// SANDY: poll Coach Studio bookings into the Minds Above Matters calendar.
// Called instantly by the MAM Worker after a booking write, and every 15 minutes by
// pg_cron as a backup (see migration + README).
// Secrets (function secrets only): SANDY_SYNC_SECRET, MAM_BOOKINGS_URL (optional),
// CRON_SECRET (optional, same idea as send-reminders). Never log secret values.
// Auth: x-cron-secret (CRON_SECRET) or Authorization: Bearer SANDY_SYNC_SECRET.
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.
import { applyMamBookings, EXT_PREFIX } from './sync.mjs';

const enc = new TextEncoder();
export function safeEq(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (x.length !== y.length) return false;
  let n = 0; for (let i = 0; i < x.length; i++) n |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return n === 0;
}

function bearerToken(req) {
  const h = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : '';
}

// pg_cron sends x-cron-secret (CRON_SECRET). The MAM Worker sends
// Authorization: Bearer SANDY_SYNC_SECRET after a booking write. Either is enough.
export function cronAuthorized(req, env) {
  const cron = env.CRON_SECRET;
  const sync = env.SANDY_SYNC_SECRET;
  if (!cron && !sync) return true; // local tests; production should set a secret
  const gotCron = req.headers.get('x-cron-secret') || '';
  if (cron && safeEq(gotCron, cron)) return true;
  const gotBearer = bearerToken(req);
  if (sync && gotBearer && safeEq(gotBearer, sync)) return true;
  return false;
}

export async function fetchMamBookings(env, fetchFn = fetch) {
  const url = env.MAM_BOOKINGS_URL || 'https://www.minds-above-matters.com/api/sandy/bookings';
  const secret = env.SANDY_SYNC_SECRET;
  if (!secret) throw new Error('SANDY_SYNC_SECRET is not set');
  const r = await fetchFn(url, { headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`MAM bookings HTTP ${r.status}`);
  return r.json();
}

export async function lookupOwnerId(env, fetchFn = fetch) {
  if (env.SANDY_OWNER_ID) return env.SANDY_OWNER_ID;
  const email = (env.OWNER_EMAIL || 'scottro1522@gmail.com').toLowerCase();
  const base = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('Supabase service credentials missing');
  const r = await fetchFn(`${base}/auth/v1/admin/users?page=1&per_page=200`, { headers: { Authorization: `Bearer ${key}`, apikey: key } });
  if (!r.ok) throw new Error(`owner lookup HTTP ${r.status}`);
  const body = await r.json();
  const users = body.users || body || [];
  const hit = users.find(u => String(u.email || '').toLowerCase() === email);
  if (!hit) throw new Error('Calendar owner not found');
  return hit.id;
}

function rest(env, path, init, fetchFn) {
  const base = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  return fetchFn(`${base}/rest/v1/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init && init.headers || {}) }
  });
}

function toRow(ev, ownerId) {
  return {
    id: ev.id, owner_id: ownerId, calendar: 'mam', category: ev.category || 'Booking', title: ev.title,
    all_day: false, start_at: ev.start.length === 16 ? ev.start + ':00' : ev.start,
    end_at: ev.end ? (ev.end.length === 16 ? ev.end + ':00' : ev.end) : null,
    time_zone: 'America/Chicago',
    recur_freq: 'none', recur_interval: 1, location: ev.location || '', notes: ev.notes || '',
    is_task: false, example: false, source: ev.source, canceled: !!ev.canceled, external_id: ev.externalId,
    ...(Array.isArray(ev.reminders) ? { reminders: ev.reminders } : {})
  };
}
// If the database hasn't got the reminders column yet, save the event without reminders rather than not at all
async function write(env, path, method, row, fetchFn) {
  let r = await rest(env, path, { method, body: JSON.stringify(row) }, fetchFn);
  if (!r.ok && 'reminders' in row && r.status === 400) {
    const t = await r.text().catch(() => '');
    if (/reminders/i.test(t)) { const { reminders, ...rest2 } = row; r = await rest(env, path, { method, body: JSON.stringify(rest2) }, fetchFn); }
  }
  return r;
}

export async function persistSync(env, { upserts, deletes }, ownerId, fetchFn = fetch) {
  let saved = 0, removed = 0;
  for (const ev of deletes) {
    if (!ev.id) continue;
    const r = await rest(env, `events?id=eq.${encodeURIComponent(ev.id)}&owner_id=eq.${encodeURIComponent(ownerId)}`, { method: 'DELETE' }, fetchFn);
    if (!r.ok) throw new Error(`delete HTTP ${r.status}`);
    removed++;
  }
  for (const ev of upserts) {
    if (!ev.start) continue;
    const row = toRow(ev, ownerId);
    if (ev.id) {
      const r = await write(env, `events?id=eq.${encodeURIComponent(ev.id)}`, 'PATCH', row, fetchFn);
      if (!r.ok) throw new Error(`patch HTTP ${r.status}`);
    } else {
      const r = await write(env, 'events', 'POST', row, fetchFn);
      if (!r.ok) throw new Error(`insert HTTP ${r.status}`);
    }
    saved++;
  }
  return { saved, removed };
}

export async function runSync(env, fetchFn = fetch) {
  const ownerId = await lookupOwnerId(env, fetchFn);
  const payload = await fetchMamBookings(env, fetchFn);
  const sel = `id,external_id,source,start_at,end_at,title,canceled,location,notes,reminders,category,owner_id`;
  const r = await rest(env, `events?select=${sel}&owner_id=eq.${encodeURIComponent(ownerId)}&external_id=like.${EXT_PREFIX}*`, { method: 'GET' }, fetchFn);
  if (!r.ok) throw new Error(`list HTTP ${r.status}`);
  const existing = (await r.json()).map(row => ({
    id: row.id, externalId: row.external_id, source: row.source, start: row.start_at, end: row.end_at,
    title: row.title, canceled: !!row.canceled, location: row.location, notes: row.notes, reminders: row.reminders, category: row.category
  }));
  const plan = applyMamBookings(existing, payload, { ownerId });
  const wrote = await persistSync(env, plan, ownerId, fetchFn);
  return { ok: true, fetched: (payload.bookings || []).length, upserts: plan.upserts.length, deletes: plan.deletes.length, ...wrote };
}

export async function handle(req, env) {
  if (req.method !== 'POST' && req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  if (!cronAuthorized(req, env)) return new Response('Unauthorized', { status: 401 });
  try {
    const out = await runSync(env, fetch);
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
}

const D = globalThis.Deno;
if (D && D.serve) D.serve((req) => handle(req, D.env.toObject()));
