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
