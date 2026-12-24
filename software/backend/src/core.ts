import { hotelHasPermission } from './hotelModules'
import {
  DEFAULT_MATRIX, ROLES, cleanMatrix, cleanOutletAccess, effectiveRole, rightsFor, type Matrix, type OutletAccess, type Role,
} from './permissions'

// Shared by both Workers: the PRISIM app API (software/backend) and the Control Panel API (control-panel/backend).
// Sign-in check, settings (permissions, outlet access, dashboards on/off), CORS, JSON replies and the audit log.
// Every request must carry the Supabase login token; the hotel, role and branch come from the user's app_metadata.
// Each hotel has its own database: after sign-in, hotels.ts enterHotel() narrows Env so DB and FILES are that hotel's.

export interface Env {
  DB: D1Database // the hotel's own database (BTI's binding; narrowed to the login's hotel per request)
  FILES: R2Bucket // the hotel's own bill files (likewise)
  PLATFORM?: D1Database // PRISIM's list of hotels (platform-migrations/)
  HOTEL?: string // set by enterHotel(): the hotel this Env is narrowed to
  HOTEL_MODULES?: string[] // set by enterHotel(): the parts of PRISIM that hotel has (hotelModules.ts); unset = all
  PRISIM_STAFF?: string // secret: emails of the PRISIM team, comma separated (npx wrangler secret put PRISIM_STAFF)
  BACKUPS?: R2Bucket // the BTI app API only: daily backups (src/backup.ts), a bucket the app never serves
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
  ALLOWED_ORIGINS: string
  SARVAM_API_KEY?: string // secret: npx wrangler secret put SARVAM_API_KEY
  SUPABASE_SECRET_KEY?: string // secret, for managing logins: npx wrangler secret put SUPABASE_SECRET_KEY
}

// branch: 'CK' (Central Kitchen) or 'HO' = every outlet; otherwise the one outlet this login works in.
export type User = { id: string; email: string; role: Role; branch: string; hotel: string }

// Logins made before PRISIM served several hotels have no hotel in their app_metadata: they are BTI's.
export const DEFAULT_HOTEL = 'bti'

// Handwritten bills read by Sarvam per day, whole company (India time). Above this, bills are typed in.
export const HANDWRITTEN_PER_DAY = 10

/** Start of today in India (UTC+5:30), as an ISO time, for counting today's reads. */
function startOfIndianDay(now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000).toISOString()
}

/** Pages read by Sarvam today (each read is logged with its page count). */
export async function readsToday(env: Env): Promise<number> {
  const row = await env.DB.prepare("SELECT COALESCE(SUM(CAST(id AS INTEGER)), 0) AS n FROM audit_log WHERE action = 'sarvam-read' AND at >= ?")
    .bind(startOfIndianDay()).first<{ n: number }>()
  return row?.n ?? 0
}
export const MAX_FILE = 20 * 1024 * 1024 // 20 MB per bill file

/* ---------- Login check (cached briefly so each click isn't a round trip) ---------- */

export const cache = new Map<string, { user: User; until: number }>()

export async function userFrom(req: Request, env: Env): Promise<User | null> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const hit = cache.get(token)
  if (hit && hit.until > Date.now()) return hit.user
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_PUBLISHABLE_KEY },
  })
  if (!res.ok) return null
  const u = (await res.json()) as { id?: string; email?: string; banned_until?: string | null; app_metadata?: { role?: string; branch?: string; hotel?: string } }
  // A login turned off in the Control Panel can't use the API, even with a token issued earlier.
  if (u.banned_until && new Date(u.banned_until).getTime() > Date.now()) return null
  const r = u.app_metadata?.role as Role
  const branch = u.app_metadata?.branch || 'HO'
  const user: User = {
    id: u.id ?? '',
    email: u.email ?? 'unknown',
    role: effectiveRole(ROLES.includes(r) ? r : 'auditor', branch),
    branch,
    // app_metadata can only be set with the secret key (Control Panel), so a login can't move itself to another hotel.
    hotel: typeof u.app_metadata?.hotel === 'string' && u.app_metadata.hotel ? u.app_metadata.hotel : DEFAULT_HOTEL,
  }
  if (cache.size > 500) cache.clear()
  cache.set(token, { user, until: Date.now() + 60_000 })
  return user
}

/* ---------- Settings: dashboards on/off and the permission matrix ---------- */

export type SystemState = { off: boolean; message: string; at: string | null; by: string | null }
const settingsCache = new Map<string, { row: { value: string; updated_at: string; updated_by: string } | null; until: number }>()

// Cached per hotel: the same key (e.g. 'permissions') is a different row in every hotel's database.
const settingKey = (env: Env, key: string) => `${env.HOTEL ?? DEFAULT_HOTEL}:${key}`

export async function setting(env: Env, key: string) {
  const hit = settingsCache.get(settingKey(env, key))
  if (hit && hit.until > Date.now()) return hit.row
  const row = await env.DB.prepare('SELECT value, updated_at, updated_by FROM settings WHERE key = ?').bind(key)
    .first<{ value: string; updated_at: string; updated_by: string }>()
  settingsCache.set(settingKey(env, key), { row: row ?? null, until: Date.now() + 5_000 })
  return row ?? null
}

export async function saveSetting(env: Env, key: string, value: unknown, by: string) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  ).bind(key, JSON.stringify(value), new Date().toISOString(), by).run()
  settingsCache.delete(settingKey(env, key))
}

export async function systemState(env: Env): Promise<SystemState> {
  const row = await setting(env, 'dashboards')
  const v = row ? (JSON.parse(row.value) as { off?: boolean; message?: string }) : {}
  return { off: !!v.off, message: v.message ?? '', at: row?.updated_at ?? null, by: row?.updated_by ?? null }
}

export async function matrix(env: Env): Promise<Matrix> {
  const row = await setting(env, 'permissions')
  return (row && cleanMatrix(JSON.parse(row.value))) || DEFAULT_MATRIX
}

/** What each outlet may open, assigned by the Central Kitchen. */
export async function outletAccess(env: Env): Promise<OutletAccess> {
  const row = await setting(env, 'outletAccess')
  return (row && cleanOutletAccess(JSON.parse(row.value))) || {}
}

/** What this login may do right now: its role, narrowed by its outlet, and by the modules its hotel has. */
export async function rightsOf(env: Env, user: User) {
  const [m, access] = await Promise.all([matrix(env), outletAccess(env)])
  const rights = rightsFor(m, access, user.role, user.branch)
  for (const k of Object.keys(rights) as (keyof typeof rights)[]) if (!hotelHasPermission(env.HOTEL_MODULES, k)) rights[k] = []
  return rights
}

/* ---------- Helpers ---------- */

export function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? ''
  const ok = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).includes(origin)
  return ok
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, PUT, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-File-Name, X-Pages, X-Hotel',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : {}
}

export const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } })

export async function audit(env: Env, email: string, action: string, kind: string, id: string) {
  await env.DB.prepare('INSERT INTO audit_log (at, email, action, kind, id) VALUES (?, ?, ?, ?, ?)')
    .bind(new Date().toISOString(), email, action, kind, id).run()
}
