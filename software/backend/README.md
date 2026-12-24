# Prisim RMIS – Backend

Empty for now. This is where the API for the frontend will live.

What the frontend needs from it (today it uses sample data in `frontend/src/data/mock.ts`):

- **Auth & roles** – login, users, role permission matrix
- **Branches** – central kitchen and outlets
- **Accounting** – bill upload, OCR results, verified bills (credited / other purchase expense), food costing
- **Kitchen** – indents, stock, purchase orders, vendors
- **Money** – sales, expenses, deductions rules, salary / payroll
- **Settings** – OCR on/off per branch, integrations, AI models

## Hotels (one database per hotel)

PRISIM serves several hotels. Each hotel has its own D1 database and its own R2 bucket, bound to both Workers
(this one and control-panel/backend). Brahmins' Thatte Idli (`bti`) is hotel #1 on the original `DB` and `FILES`;
later hotels get `DB_<ID>` and `FILES_<ID>`.

- **prisim-platform** (binding `PLATFORM`, migrations in `platform-migrations/`) lists the hotels: name, status
  (`setup`, `active`, `suspended`), which bindings hold its data, and its details.
- Every login carries its hotel in Supabase `app_metadata.hotel` (only the secret key can set it). Logins without one are BTI's.
- After sign-in, `src/hotels.ts` `enterHotel()` narrows the request to that hotel: from there on `env.DB` and `env.FILES`
  are the hotel's own, so no route can read another hotel's data. A suspended hotel gets 403, one still being set up 503.
- Settings cached in memory are keyed by hotel (`core.ts`), and logins are listed and changed only within the admin's hotel (`users.ts`).

### The PRISIM team and the Control Panel

The Control Panel is for the PRISIM team only. Who that is lives in the Worker secret **PRISIM_STAFF** (emails,
comma separated), set on **both** Workers, and never in git:

    npx wrangler secret put PRISIM_STAFF                                     # here (bti-api)
    npx wrangler secret put PRISIM_STAFF --config ../../control-panel/backend/wrangler.toml

Each person on the list needs an ordinary PRISIM login (Supabase) with that email. In the Control Panel they pick a
hotel at the top; the pick is sent as the `X-Hotel` header, and both Workers honour it for staff only (anyone else
always stays in their own hotel). Staff work as that hotel's admin, and can still open a suspended hotel to look after it.
Without the secret, nobody can open the Control Panel.

### Adding a hotel

1. Control Panel → Hotels → **Add a hotel**: details, outlets, modules (`src/hotelModules.ts`) and the first admin
   login. The hotel is registered in `setup`, with bindings `DB_<CODE>` / `FILES_<CODE>`.
2. Here, with wrangler signed in to PRISIM's Cloudflare account: `npm run add-hotel -- <code>` (try `--dry-run` first).
   It makes the database `prisim-<code>` and bucket `prisim-<code>-files`, adds them to both `wrangler.toml` files,
   makes the tables, deploys both Workers and marks the hotel active (`scripts/add-hotel.mjs`).
3. Commit the two `wrangler.toml` files, so later deploys keep the hotel connected.

### What a hotel sees

`/api/me` returns `hotelInfo` (name, details, outlets, modules). The app (frontend `src/data/hotel.ts`) fills its outlet
lists with the hotel's own outlets, shows the hotel's name, starts Company Creation from its legal name and GSTIN, and
hides every page of a module the hotel doesn't have (`src/hotelModules.ts`: permission modules and page paths).
The server refuses the same: `core.ts rightsOf` drops the permission modules of switched-off modules, and the POS API
answers 403 when POS billing is off. Logins can only be tied to head office or one of the hotel's own outlets.

Suspending, reactivating, and changing a hotel's details, outlets and modules are on its page in the Control Panel;
each change is written to `platform_log`. A suspension reaches the app within 30 seconds (hotel lookups are cached that long).

Tests: `npm test` runs both Workers locally against in-memory databases for two hotels (and a suspended one, one being
set up, and unknown ones) and checks that nothing crosses between them, plus the staff rules, the hotel picker, and
adding and changing hotels (`scripts/test-hotels.mjs`, `tests/wrangler.test.toml`).

## Daily backup

Every night at 02:00 India time the Worker's cron (`[triggers]` in `wrangler.toml`, code in `src/backup.ts`) backs up into the R2 bucket **bti-backups**:

- `hotels/<hotel>/db/YYYY-MM-DD.sql`: each hotel's whole database (suspended hotels too).
- `hotels/<hotel>/files/<key>`: a copy of each hotel's bill files, added as new files arrive.
- `platform/YYYY-MM-DD.sql`: the list of hotels.
- Daily copies are kept 35 days; the copy made on the 1st of each month is kept for good.
- Copies made before PRISIM served several hotels (BTI only, up to 2026-12-24) are under `db/` and `files/`.

Each run writes a line to each hotel's activity log: action `backup` when it worked, `backup-failed` with the error when it did not.
One hotel failing does not stop the others.
bti-backups is a separate bucket on purpose: the app's file download only reads the hotel's own bills bucket, so no login can fetch a backup.

Check the last runs (BTI's database; use another hotel's database name for that hotel):

    npx wrangler d1 execute bti-db --remote --command "SELECT at, action, id FROM audit_log WHERE kind='backup' ORDER BY at DESC LIMIT 7"

Restore a hotel's database (replaces every table's contents with the copy):

    npx wrangler r2 object get bti-backups/hotels/bti/db/2026-12-25.sql --remote --file restore.sql
    npx wrangler d1 export bti-db --remote --output before-restore.sql      # keep what is there now, just in case
    npx wrangler d1 execute bti-db --remote --file restore.sql

To restore into a new, empty database, first run `npx wrangler d1 migrations apply <database> --remote`, then the execute line.
Restore one bill file: `npx wrangler r2 object get bti-backups/hotels/<hotel>/files/<key> --remote --file f`, then put it back into that hotel's bucket.

Run a backup now (same code, live data): `npx wrangler dev --remote --test-scheduled`, then open `http://localhost:8787/__scheduled`.
