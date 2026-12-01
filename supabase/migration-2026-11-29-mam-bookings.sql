-- SANDY 2026-11-29: Minds Above Matters (Coach Studio) bookings on the mam calendar.
-- Release candidate — do not apply on the live project until Scott approves going live.
-- Adds a stable external id so polls upsert without duplicates, and a canceled flag so
-- canceled bookings stay on the calendar (the app draws them crossed out).

alter table public.events add column if not exists external_id text;
alter table public.events add column if not exists canceled boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'events_external_id_len'
      and conrelid = 'public.events'::regclass
  ) then
    alter table public.events add constraint events_external_id_len
      check (external_id is null or (length(external_id) between 1 and 200));
  end if;
end $$;

create unique index if not exists events_owner_external_uidx
  on public.events (owner_id, external_id)
  where external_id is not null;

create index if not exists events_external_idx
  on public.events (external_id)
  where external_id is not null;

comment on column public.events.external_id is 'Stable id from an external system (e.g. mam:<booking-id>) so sync can upsert without duplicates.';
comment on column public.events.canceled is 'True when an imported booking was canceled; it stays visible, crossed out.';
