import { cleanMatrix, cleanOutletAccess } from '../../../software/backend/src/permissions'
import { UserError, createLogin, listLogins, updateLogin } from '../../../software/backend/src/users'
import { audit, cache, cors, json, matrix, outletAccess, saveSetting, setting, systemState, userFrom, type Env } from '../../../software/backend/src/core'
import { enterHotel } from '../../../software/backend/src/hotels'

export type { Env } from '../../../software/backend/src/core'

// PRISIM Control Panel API: logins, the permission matrix, what each outlet may open, the dashboards switch,
// and the activity log. Central Kitchen admins only. It uses the same per-hotel databases as the PRISIM app API
// (software/backend), and the sign-in check, settings and audit log from software/backend/src/core.ts.
// Every request works inside the admin's own hotel (hotels.ts enterHotel); this Worker has no file buckets.

async function handle(req: Request, platformEnv: Env): Promise<Response> {
  const url = new URL(req.url)
  const parts = url.pathname.split('/').filter(Boolean) // ["api", ...]
  if (parts[0] !== 'api') return json({ error: 'Not found' }, 404)

  if (parts[1] === 'health') return json({ ok: true })

  const user = await userFrom(req, platformEnv)
  if (!user) return json({ error: 'Please sign in again.' }, 401)

  const entered = await enterHotel(platformEnv, user, false)
  if (entered instanceof Response) return entered
  const { env, hotel } = entered

  // GET /api/me
  if (parts[1] === 'me') return json({ ...user, hotelName: hotel.name })

  // Everything else is for Central Kitchen admins (an admin login tied to an outlet works as that outlet's manager).
  if (user.role !== 'admin') return json({ error: 'The Control Panel is for admins only.' }, 403)

  // GET /api/system -> are the dashboards turned off?   POST /api/system {off, message}
  if (parts[1] === 'system') {
    if (req.method === 'GET') return json(await systemState(env))
    if (req.method === 'POST') {
      const body = (await req.json()) as { off?: boolean; message?: string }
      await saveSetting(env, 'dashboards', { off: !!body.off, message: String(body.message ?? '').slice(0, 300) }, user.email)
      await audit(env, user.email, body.off ? 'turn-off' : 'turn-on', 'system', 'dashboards')
      return json(await systemState(env))
    }
    return json({ error: 'Not allowed' }, 405)
  }

  // PUT /api/permissions/outlets -> what each outlet may open
  if (parts[1] === 'permissions' && parts[2] === 'outlets') {
    if (req.method !== 'PUT') return json({ error: 'Not allowed' }, 405)
    const outlets = cleanOutletAccess(await req.json())
    if (!outlets) return json({ error: 'Bad outlet access' }, 400)
    await saveSetting(env, 'outletAccess', outlets, user.email)
    await audit(env, user.email, 'outlet-access', 'settings', 'outletAccess')
    return json({ outlets })
  }

  // GET /api/permissions -> the role permission matrix and every outlet's access.   PUT /api/permissions
  if (parts[1] === 'permissions') {
    if (req.method === 'GET') {
      const row = await setting(env, 'permissions')
      return json({ matrix: await matrix(env), outlets: await outletAccess(env), at: row?.updated_at ?? null, by: row?.updated_by ?? null })
    }
    if (req.method === 'PUT') {
      const m = cleanMatrix(await req.json())
      if (!m) return json({ error: 'Bad permissions' }, 400)
      await saveSetting(env, 'permissions', m, user.email)
      await audit(env, user.email, 'permissions', 'settings', 'permissions')
      return json({ matrix: m })
    }
    return json({ error: 'Not allowed' }, 405)
  }

  // Logins: GET /api/users, POST /api/users, PATCH /api/users/:id
  if (parts[1] === 'users') {
    try {
      if (req.method === 'GET' && !parts[2]) return json(await listLogins(env, user.hotel))
      if (req.method === 'POST' && !parts[2]) {
        const login = await createLogin(env, (await req.json()) as Record<string, unknown>, user.hotel)
        await audit(env, user.email, 'login-create', 'login', `${login.email} (${login.role})`)
        return json(login)
      }
      if (req.method === 'PATCH' && parts[2]) {
        const id = decodeURIComponent(parts[2])
        const input = (await req.json()) as Record<string, unknown>
        // Nobody can lock themselves out of the Control Panel.
        if (id === user.id && ((('role' in input) && input.role !== 'admin') || input.active === false)) {
          return json({ error: "You can't remove your own admin access or turn off your own login." }, 400)
        }
        const login = await updateLogin(env, id, input, user.hotel)
        const what = Object.keys(input).map((k) => (k === 'password' ? 'password' : k === 'active' ? (input.active ? 'turned on' : 'turned off') : `${k}=${String(input[k])}`))
        await audit(env, user.email, 'login-change', 'login', `${login.email}: ${what.join(', ')}`)
        // Role or access changes apply here at once. The app API notices within a minute (its sign-in check is cached that long).
        cache.clear()
        return json(login)
      }
      return json({ error: 'Not allowed' }, 405)
    } catch (e) {
      if (e instanceof UserError) return json({ error: e.message }, e.status)
      throw e
    }
  }

  // GET /api/activity?days=30&email=&kind= -> what happened, who did it, and what's stored
  if (parts[1] === 'activity' && req.method === 'GET') {
    const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days') ?? 30) || 30))
    const since = new Date(Date.now() - days * 86_400_000).toISOString()
    const email = url.searchParams.get('email') ?? ''
    const kind = url.searchParams.get('kind') ?? ''
    const filters = ['at >= ?']
    const args: string[] = [since]
    if (email) { filters.push('email = ?'); args.push(email) }
    if (kind) { filters.push('kind = ?'); args.push(kind) }
    const where = filters.join(' AND ')
    const [events, perUser, perKind, daily, stored] = await Promise.all([
      env.DB.prepare(`SELECT at, email, action, kind, id FROM audit_log WHERE ${where} ORDER BY at DESC LIMIT 300`).bind(...args).all(),
      env.DB.prepare(`SELECT email, action, kind, COUNT(*) AS n, MAX(at) AS last FROM audit_log WHERE ${where} GROUP BY email, action, kind`).bind(...args).all(),
      env.DB.prepare(`SELECT kind, action, COUNT(*) AS n FROM audit_log WHERE ${where} GROUP BY kind, action`).bind(...args).all(),
      env.DB.prepare(`SELECT substr(at, 1, 10) AS day, COUNT(*) AS n FROM audit_log WHERE ${where} GROUP BY day ORDER BY day`).bind(...args).all(),
      env.DB.prepare('SELECT kind, COUNT(*) AS n, MAX(updated_at) AS last, COUNT(DISTINCT updated_by) AS people FROM docs GROUP BY kind').all(),
    ])
    return json({ days, events: events.results, perUser: perUser.results, perKind: perKind.results, daily: daily.results, stored: stored.results })
  }

  return json({ error: 'Not found' }, 404)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const c = cors(req, env)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c })
    try {
      const res = await handle(req, env)
      for (const [k, v] of Object.entries(c)) res.headers.set(k, v)
      return res
    } catch (e) {
      return json({ error: 'Server error', detail: String(e) }, 500, c)
    }
  },
}
