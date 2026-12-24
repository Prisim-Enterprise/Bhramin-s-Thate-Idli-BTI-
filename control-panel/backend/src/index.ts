import { cleanMatrix, cleanOutletAccess } from '../../../software/backend/src/permissions'
import { UserError, createLogin, listLogins, updateLogin } from '../../../software/backend/src/users'
import { audit, cache, cors, json, matrix, outletAccess, saveSetting, setting, systemState, userFrom, type Env, type User } from '../../../software/backend/src/core'
import {
  HotelError, changeHotel, cleanDetails, enterHotel, hotelById, insertHotel, isConnected, isHotelPlace, isStaff, listHotels, logPlatform,
  platformLog, removeNewHotel, type Hotel,
} from '../../../software/backend/src/hotels'
import { ALL_HOTEL_MODULES, cleanHotelModules } from '../../../software/backend/src/hotelModules'

export type { Env } from '../../../software/backend/src/core'

// PRISIM Control Panel API, for the PRISIM team only (the PRISIM_STAFF secret): the hotels on PRISIM, and inside
// the hotel picked at the top of the Control Panel (X-Hotel header), its logins, the permission matrix, what each
// outlet may open, the dashboards switch, and the activity log. Each hotel's data is in its own database, the same
// ones the PRISIM app API (software/backend) uses; the sign-in check, settings and audit log come from core.ts.
// This Worker has no file buckets.

const hotelOut = (env: Env, h: Hotel) => ({ ...h, connected: isConnected(env, h) })

/** /api/hotels: list, add and change hotels. These work on PRISIM's hotel list, not inside one hotel. */
async function hotelsRoute(req: Request, env: Env, parts: string[], me: User): Promise<Response> {
  try {
    // GET /api/hotels
    if (!parts[2] && req.method === 'GET') return json((await listHotels(env)).map((h) => hotelOut(env, h)))

    // POST /api/hotels {id, name, city, ..., outlets, modules, admin: {email, name, password}}
    if (!parts[2] && req.method === 'POST') {
      const input = (await req.json()) as Record<string, unknown>
      const id = String(input.id ?? '').trim().toLowerCase()
      const details = cleanDetails({ modules: ALL_HOTEL_MODULES, ...input }, cleanHotelModules)
      if (!details.name) throw new HotelError("Type the hotel's name.")
      if (!details.data.outlets) throw new HotelError('Add at least one outlet.')
      const admin = (input.admin ?? {}) as Record<string, unknown>
      const hotel = await insertHotel(env, id, details.name, details.data, me.email)
      // The hotel's first login: its admin, at head office. If Supabase refuses it, the hotel isn't kept either.
      let login
      try {
        login = await createLogin(env, { ...admin, role: 'admin', branch: 'HO' }, hotel.id)
      } catch (e) {
        await removeNewHotel(env, hotel.id)
        throw e
      }
      await logPlatform(env, me.email, hotel.id, 'hotel-add', `${hotel.name}; ${(details.data.outlets as unknown[]).length} outlets; modules ${(details.data.modules as string[]).join(', ')}; admin ${login.email}`)
      return json({ hotel: hotelOut(env, hotel), admin: login })
    }

    const id = decodeURIComponent(parts[2] ?? '')
    const hotel = await hotelById(env, id)
    if (!hotel) return json({ error: 'No such hotel.' }, 404)

    // GET /api/hotels/:id   GET /api/hotels/:id/log
    if (req.method === 'GET' && !parts[3]) return json(hotelOut(env, hotel))
    if (req.method === 'GET' && parts[3] === 'log') return json(await platformLog(env, hotel.id))

    // PATCH /api/hotels/:id {name?, city?, ..., outlets?, modules?, status?}
    if (req.method === 'PATCH' && !parts[3]) {
      const input = (await req.json()) as Record<string, unknown>
      const details = cleanDetails(input, cleanHotelModules)
      const next = await changeHotel(env, hotel, { ...details, status: input.status }, me.email)
      const what: string[] = []
      if (next.status !== hotel.status) what.push(next.status === 'suspended' ? 'suspended' : hotel.status === 'setup' ? 'set up finished: active' : 'reactivated')
      if (details.name && details.name !== hotel.name) what.push(`name: ${details.name}`)
      for (const k of Object.keys(details.data)) {
        if (JSON.stringify(details.data[k]) === JSON.stringify(hotel.data[k])) continue
        if (k === 'modules') {
          const was = (hotel.data.modules as string[] | undefined) ?? []
          const now = details.data.modules as string[]
          const on = now.filter((m) => !was.includes(m)), off = was.filter((m) => !now.includes(m))
          what.push(['modules', on.length ? `on ${on.join(', ')}` : '', off.length ? `off ${off.join(', ')}` : ''].filter(Boolean).join(' '))
        } else if (k === 'outlets') what.push(`outlets: ${(details.data.outlets as { id: string; name: string }[]).map((o) => `${o.id} ${o.name}`).join(', ')}`)
        else what.push(`${k}: ${String(details.data[k])}`)
      }
      if (what.length) await logPlatform(env, me.email, hotel.id, 'hotel-change', what.join('; '))
      return json(hotelOut(env, next))
    }
    return json({ error: 'Not allowed' }, 405)
  } catch (e) {
    if (e instanceof HotelError || e instanceof UserError) return json({ error: e.message }, e.status)
    throw e
  }
}

async function handle(req: Request, platformEnv: Env): Promise<Response> {
  const url = new URL(req.url)
  const parts = url.pathname.split('/').filter(Boolean) // ["api", ...]
  if (parts[0] !== 'api') return json({ error: 'Not found' }, 404)

  if (parts[1] === 'health') return json({ ok: true })

  const signedIn = await userFrom(req, platformEnv)
  if (!signedIn) return json({ error: 'Please sign in again.' }, 401)

  // The PRISIM team only: they add hotels and look after every hotel's logins, permissions and switches.
  if (!isStaff(platformEnv, signedIn.email)) {
    return json({ error: platformEnv.PRISIM_STAFF ? 'The Control Panel is for the PRISIM team.' : 'The Control Panel has no PRISIM team set up yet (the PRISIM_STAFF secret).', notStaff: true }, 403)
  }

  if (parts[1] === 'hotels') return hotelsRoute(req, platformEnv, parts, signedIn)

  // Everything else works inside the hotel picked at the top of the Control Panel, as its admin.
  const entered = await enterHotel(platformEnv, signedIn, req, false)

  // GET /api/me: who this is, and the hotel being worked on (answered even if that hotel can't be entered right now).
  if (parts[1] === 'me') {
    if (entered instanceof Response) return json({ ...signedIn, staff: true, hotel: null, hotelError: ((await entered.clone().json()) as { error?: string }).error ?? '' })
    return json({ ...entered.user, staff: true, hotelName: entered.hotel.name, hotelStatus: entered.hotel.status })
  }
  if (entered instanceof Response) return entered
  const { env, user, hotel } = entered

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
      // A login is tied to head office or one of this hotel's own outlets.
      if ((req.method === 'POST' || req.method === 'PATCH')) {
        const peek = (await req.clone().json().catch(() => ({}))) as Record<string, unknown>
        if ('branch' in peek && !isHotelPlace(hotel, peek.branch)) return json({ error: `${String(peek.branch)} isn't one of ${hotel.name}'s outlets.` }, 400)
      }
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
