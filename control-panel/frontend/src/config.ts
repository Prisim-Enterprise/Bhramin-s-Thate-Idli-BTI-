// The BTI app (software/frontend) has its own address. Links from the Control Panel to app pages (/admin/...) open it there.
// VITE_APP_URL is its address; locally it runs on port 5173.
export const APP_URL = ((import.meta.env.VITE_APP_URL as string | undefined) || (import.meta.env.DEV ? 'http://localhost:5173' : 'https://bhramin-s-thate-idli-bti.vercel.app')).replace(/\/+$/, '')
