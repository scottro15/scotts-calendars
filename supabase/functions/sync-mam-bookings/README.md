# sync-mam-bookings

Polls Coach Studio (`https://www.minds-above-matters.com/api/sandy/bookings`) every 15 minutes and upserts those bookings onto Scott’s **mam** calendar.

This folder is a **release candidate**. Do not deploy the function, apply the migration, or set production secrets until Scott says to go live.

## Secrets (never paste in chat or commit)

1. Shared sync secret — already generated at `Minds-Above-Matters-GitHub-2/.secrets/SANDY_SYNC_SECRET` (gitignored).
2. Store the same value in two places only:
   - Cloudflare Worker secret `SANDY_SYNC_SECRET` (`wrangler secret put SANDY_SYNC_SECRET`, pipe from the file).
   - Supabase function secret `SANDY_SYNC_SECRET`.
3. Optional function secrets: `MAM_BOOKINGS_URL` (defaults to the live path above), `CRON_SECRET`, `OWNER_EMAIL` (defaults to Scott’s login email), `SANDY_OWNER_ID`.

## After approval to go live

- Deploy the MAM Worker (includes `/api/sandy/bookings` and the Skill Development slug refresh).
- Put the secrets, deploy this function with `--no-verify-jwt`, then apply `supabase/migration-2026-11-29-mam-bookings.sql` and the cron setup in `supabase/cron-sync-mam-bookings.sql`.

## Instant trigger (this RC)

The MAM Worker POSTs here immediately after a successful booking or group-meeting write (coach session create / move / cancel, group save / delete, Calendly webhook, and the hourly Calendly poll when it actually changes rows). Auth is `Authorization: Bearer $SANDY_SYNC_SECRET` (the same shared secret the function already uses to call the Coach Studio feed) or the existing `x-cron-secret: $CRON_SECRET` header used by pg_cron.

The 15-minute pg_cron job stays in place as a backup. This branch is a **release candidate**: do not deploy the function or the Worker until Scott approves go-live. After approval, deploy the function first (so Bearer auth is live), then the Worker.

## Tests

```
node tests/mam_bookings_sync.test.mjs
```
