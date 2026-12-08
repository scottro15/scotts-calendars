// Pure booking-sync helpers. Used by the Edge Function and by Node tests. No secrets, no I/O.
export const TZ = 'America/Chicago';
export const EXT_PREFIX = 'mam:';
export const SOURCES = ['calendly', 'coach', 'group'];
// Scott (2026-12-08): every booked appointment reminds him 1 hour and 30 minutes before.
// The MAM feed can send its own list (minutes before); these are used when it doesn't.
export const DEFAULT_REMINDERS = [60, 30];
export function bookingReminders(b) {
  if (b && b.status === 'canceled') return [];
  const list = Array.isArray(b && b.reminders) ? b.reminders : DEFAULT_REMINDERS;
  return [...new Set(list.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 59940))].sort((a, z) => z - a).slice(0, 6);
}

export function extId(id) {
  const s = String(id || '');
  return s.startsWith(EXT_PREFIX) ? s : EXT_PREFIX + s;
}

export function chicagoWall(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d)) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(d);
  const g = t => parts.find(p => p.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
}

export function isBookingSource(source) {
  return SOURCES.includes(source);
}

/** Turn a MAM feed item into a SANDY event patch (no id until matched). */
export function eventFromBooking(b, ownerId) {
  const source = SOURCES.includes(b.source) ? b.source : 'coach';
  const start = chicagoWall(b.start_time);
  let end = chicagoWall(b.end_time);
  if (start && !end) {
    const base = b.start_time ? new Date(new Date(b.start_time).getTime() + 60 * 60000).toISOString() : null;
    end = chicagoWall(base);
  }
  return {
    calendar: 'mam',
    category: source === 'group' ? 'Group meeting' : (String(b.title || '').split(' · ')[0] || 'Booking'),
    title: String(b.title || 'Booking').slice(0, 300),
    allDay: false,
    start,
    end,
    location: String(b.location || '').slice(0, 500),
    notes: '',
    source,
    canceled: b.status === 'canceled',
    externalId: extId(b.id),
    reminders: bookingReminders(b),
    kind: 'event',
    recurrence: { freq: 'none', interval: 1 },
    owner_id: ownerId || null
  };
}

/**
 * Merge a MAM bookings payload into existing SANDY events.
 * existing: [{ id, externalId, source, start, end, title, canceled, ... }]
 * Returns { upserts, deletes } where deletes are events to remove (replaced, not kept as canceled).
 */
export function applyMamBookings(existing, payload, { ownerId } = {}) {
  const items = (payload && payload.bookings) || [];
  const byExt = new Map();
  for (const ev of existing || []) {
    if (ev && ev.externalId) byExt.set(ev.externalId, ev);
  }
  const replaced = new Set();
  for (const b of items) {
    if (b && b.replaces_id) replaced.add(extId(b.replaces_id));
  }
  const upserts = [];
  const seen = new Set();
  for (const b of items) {
    if (!b || !b.id) continue;
    const externalId = extId(b.id);
    if (replaced.has(externalId) && b.status === 'canceled') continue; // old row, already replaced
    seen.add(externalId);
    const patch = eventFromBooking(b, ownerId);
    const prev = byExt.get(externalId);
    // reminders Scott set himself on an event stay; events with none get the booking reminders
    if (prev) upserts.push({ ...prev, ...patch, id: prev.id, notes: prev.notes || '', reminders: patch.canceled ? [] : (prev.reminders && prev.reminders.length ? prev.reminders : patch.reminders) });
    else upserts.push(patch);
  }
  const deletes = [];
  for (const ev of existing || []) {
    if (!ev || !ev.externalId || !String(ev.externalId).startsWith(EXT_PREFIX)) continue;
    if (replaced.has(ev.externalId) && !seen.has(ev.externalId)) deletes.push(ev);
  }
  return { upserts, deletes, replaced: [...replaced] };
}
