# Prisim RMIS – Brahmins' Thatte Idli

Two separate apps, each with its own frontend and backend:

| Folder | What's in it | Runs at |
|---|---|---|
| [software/frontend/](software/frontend/) | The BTI app: Centre Kitchen and outlet dashboards, POS, accounting, kitchen | https://bhramin-s-thate-idli-bti.vercel.app (Vercel, Root Directory `software/frontend`) |
| [software/backend/](software/backend/) | BTI app API: Cloudflare Worker `bti-api`, D1 database `bti-db`, R2 bill files | https://bti-api.bti-api.workers.dev |
| [control-panel/frontend/](control-panel/frontend/) | Prisim Control Panel: settings, money rules, logins, roles, outlet access, activity. Admins only | https://bhramin-s-thate-idli-bti-frontend.vercel.app (Vercel, Root Directory `control-panel/frontend`) |
| [control-panel/backend/](control-panel/backend/) | Control Panel API: Cloudflare Worker `bti-control-api` (same D1 database) | https://bti-control-api.bti-api.workers.dev |

The Control Panel reuses the app's shared code (sign-in, roles, UI, data) from `software/frontend/src` as `@bti/...`,
and its Worker reuses the sign-in check and settings from `software/backend/src/core.ts`. Both apps use the same Supabase logins.

## Run them locally

```
cd software/frontend
npm install
npm run dev      # the BTI app: http://localhost:5173

cd control-panel/frontend
npm install
npm run dev      # the Control Panel: http://localhost:5174
```

Tests (in `software/frontend`): `npm run test:recon`, `npm run test:access` (covers both APIs), `npm run test:pos`.
