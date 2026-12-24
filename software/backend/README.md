# Prisim RMIS – Backend

Empty for now. This is where the API for the frontend will live.

What the frontend needs from it (today it uses sample data in `frontend/src/data/mock.ts`):

- **Auth & roles** – login, users, role permission matrix
- **Branches** – central kitchen and outlets
- **Accounting** – bill upload, OCR results, verified bills (credited / other purchase expense), food costing
- **Kitchen** – indents, stock, purchase orders, vendors
- **Money** – sales, expenses, deductions rules, salary / payroll
- **Settings** – OCR on/off per branch, integrations, AI models

## Daily backup

Every night at 02:00 India time the Worker's cron (`[triggers]` in `wrangler.toml`, code in `src/backup.ts`) backs up into the R2 bucket **bti-backups**:

- `db/YYYY-MM-DD.sql`: the whole database. Daily copies are kept 35 days; the copy made on the 1st of each month is kept for good.
- `files/<key>`: a copy of every bill file, added as new files arrive.

Each run writes a line to the activity log: action `backup` when it worked, `backup-failed` with the error when it did not.
bti-backups is a separate bucket on purpose: the app's file download only reads the bills bucket, so no login can fetch a backup.

Check the last runs:

    npx wrangler d1 execute bti-db --remote --command "SELECT at, action, id FROM audit_log WHERE kind='backup' ORDER BY at DESC LIMIT 7"

Restore the database (replaces every table's contents with the copy):

    npx wrangler r2 object get bti-backups/db/2026-12-23.sql --remote --file restore.sql
    npx wrangler d1 export bti-db --remote --output before-restore.sql      # keep what is there now, just in case
    npx wrangler d1 execute bti-db --remote --file restore.sql

To restore into a new, empty database, first run `npx wrangler d1 migrations apply <database> --remote`, then the execute line.
Restore one bill file: `npx wrangler r2 object get bti-backups/files/<key> --remote --file f`, then `npx wrangler r2 object put bhraminsthateidli/<key> --remote --file f`.

Run a backup now (same code, live data): `npx wrangler dev --remote --test-scheduled`, then open `http://localhost:8787/__scheduled`.
