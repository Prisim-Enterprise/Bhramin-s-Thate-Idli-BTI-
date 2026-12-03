# Prisim Control Panel

Settings, money rules and access for the BTI app. A separate app with its own address, for Central Kitchen admins only.
Other roles are refused, by the screens and by its API.

| Folder | What it is |
|---|---|
| `frontend/` | React app (Vite). Its own Vercel project with Root Directory `control-panel/frontend`. Locally http://localhost:5174 |
| `backend/` | Cloudflare Worker `bti-control-api`. Same D1 database (`bti-db`) as the BTI app API |

## How it connects to the BTI app (`software/`)

- **Sign-in:** the same Supabase logins. Each app has its own address, so you sign in to each once.
- **Shared code:** the frontend imports the app's sign-in, roles, UI and data from `software/frontend/src` as `@bti/...`.
  The Worker imports the sign-in check, settings and audit log from `software/backend/src/core.ts`.
- **Its own API (`bti-control-api`):** logins (list, add, change), the permission matrix, what each outlet may open,
  turning the dashboards on or off, and the activity log.
- **The app's API (`bti-api`):** everything the Control Panel only reads (sales, expenses, bills, POS, Sarvam usage).
  The app API still reads permissions and the dashboards switch; it no longer changes them.
- **Links between them:** in the Control Panel, a link to an app page (`/admin/...`) opens the app at `VITE_APP_URL`.
  In the app, the admin's "Prisim Control Panel" button and old `/control/...` links open the Control Panel at `VITE_CONTROL_URL`.

## Pages

| Section | Pages |
|---|---|
| Setup | Control Overview, Whole App, Restaurants & Branches, Branch Integrations, Centre Kitchen |
| Money | Sales, Expenses, Bill Reading, Purchases & Vendors, Deductions, Salary |
| Access & System | Users & Login, Roles & Outlet Access, Activity, Data Flow, Integrations & AI |

## Settings

Frontend (`frontend/.env`, public values only; on Vercel as Environment Variables):

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | same as the BTI app |
| `VITE_API_URL` | the BTI app API, `https://bti-api.bti-api.workers.dev` |
| `VITE_CONTROL_API_URL` | this app's API, `https://bti-control-api.bti-api.workers.dev` |
| `VITE_APP_URL` | the BTI app, `https://bhramin-s-thate-idli-bti.vercel.app` |

The BTI app needs `VITE_CONTROL_URL` = this app's Vercel address (its links to the Control Panel are hidden until it is set).

Backend: `backend/wrangler.toml` holds only public values. Add the Control Panel's Vercel address to `ALLOWED_ORIGINS`
there and in `software/backend/wrangler.toml`. The one secret, for managing logins:
`npx wrangler secret put SUPABASE_SECRET_KEY` (run it yourself in `backend/`; never put the key in a file).

## Run locally

```
cd control-panel/frontend
npm install
npm run dev        # http://localhost:5174 (the BTI app on 5173)
```

Its tests run with the app's: `npm run test:access` in `software/frontend` checks both APIs.
