import { callAt, type Login, type SavedPermissions, type SystemState } from '@bti/lib/api'
import type { OutletAccess } from '@bti/data/access'

// Talks to the Prisim Control Panel API (control-panel/backend, Worker bti-control-api): logins, the permission
// matrix, what each outlet may open, the dashboards switch and the activity log. Central Kitchen admins only.
// Everything else (sales, expenses, bills, POS) is read from the BTI app API through @bti/lib/api.
const BASE = ((import.meta.env.VITE_CONTROL_API_URL as string | undefined) || 'https://bti-control-api.bti-api.workers.dev').replace(/\/+$/, '')

export type { Login } from '@bti/lib/api'
const call = (path: string, init: RequestInit = {}) => callAt(BASE, path, init)
const sendJson = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Is the Control Panel API up? */
export async function controlHealth(): Promise<boolean> {
  try { return (await fetch(BASE + '/api/health')).ok } catch { return false }
}

/* ---------- Dashboards on/off ---------- */
export async function setSystem(off: boolean, message = ''): Promise<SystemState> {
  return (await call('/api/system', sendJson('POST', { off, message }))).json() as Promise<SystemState>
}

/* ---------- Logins ---------- */
export async function listLogins(): Promise<Login[]> {
  return (await call('/api/users')).json() as Promise<Login[]>
}
export async function createLogin(input: { email: string; name: string; role: string; branch: string; password: string }): Promise<Login> {
  return (await call('/api/users', sendJson('POST', input))).json() as Promise<Login>
}
export async function updateLogin(id: string, patch: Partial<{ name: string; role: string; branch: string; active: boolean; password: string }>): Promise<Login> {
  return (await call('/api/users/' + encodeURIComponent(id), sendJson('PATCH', patch))).json() as Promise<Login>
}

/* ---------- Permissions and outlet access ---------- */
export async function getPermissions<M>(): Promise<SavedPermissions<M>> {
  return (await call('/api/permissions')).json() as Promise<SavedPermissions<M>>
}
export async function putPermissions<M>(matrix: M): Promise<SavedPermissions<M>> {
  return (await call('/api/permissions', sendJson('PUT', matrix))).json() as Promise<SavedPermissions<M>>
}
/** What each outlet may open. */
export async function putOutletAccess(outlets: OutletAccess): Promise<{ outlets: OutletAccess }> {
  return (await call('/api/permissions/outlets', sendJson('PUT', outlets))).json() as Promise<{ outlets: OutletAccess }>
}

/* ---------- Activity ---------- */
export type ActivityEvent = { at: string; email: string; action: string; kind: string; id: string }
export type Activity = {
  days: number
  events: ActivityEvent[]
  perUser: { email: string; action: string; kind: string; n: number; last: string }[]
  perKind: { kind: string; action: string; n: number }[]
  daily: { day: string; n: number }[]
  stored: { kind: string; n: number; last: string; people: number }[]
}
export async function getActivity(days = 30, email = ''): Promise<Activity> {
  const q = new URLSearchParams({ days: String(days), ...(email ? { email } : {}) })
  return (await call('/api/activity?' + q.toString())).json() as Promise<Activity>
}
