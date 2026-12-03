// True only in the shareable demo build (npm run build:share).
// That build runs inside a claude.ai page, where printing and file downloads are blocked.
export const IS_SHARE = import.meta.env.VITE_SHARE === '1'

// Shows a "Demo · sample data" label. On for the shared page and the Vercel build (VITE_DEMO=1).
export const IS_DEMO = IS_SHARE || import.meta.env.VITE_DEMO === '1'

// The Prisim Control Panel is a separate app (control-panel/ in the repo) with its own address.
// VITE_CONTROL_URL is its address; locally it runs on port 5174. Links to it are hidden when it isn't set.
const CONTROL_URL = ((import.meta.env.VITE_CONTROL_URL as string | undefined) || (import.meta.env.DEV ? 'http://localhost:5174' : '')).replace(/\/+$/, '')
/** Full address of a Control Panel page (path like '/control/branches'), or null when there is no Control Panel address. */
export const controlUrl = (path = '/control') => (CONTROL_URL ? CONTROL_URL + path : null)
