import { runBackup } from './backup'
import { readBillWithSarvam, readStatementWithSarvam } from './sarvam'
import { DEFAULT_PO_RULES, FILE_RULE, KIND_RULES, READ_BILL_RULE, OUTLET_READS_SHARED, OUTLET_WRITES_SHARED, allowed, canRead, outletOf, poChangeRefused, settlementChangeRefused, type PoRules } from './permissions'
import { enterHotel, hotelInfo } from './hotels'
import { hotelHasPath } from './hotelModules'
import { posRoute } from './pos'
import { UserError, listLogins } from './users'
import {
  HANDWRITTEN_PER_DAY, MAX_FILE, audit, cors, json, matrix, outletAccess, readsToday, rightsOf, saveSetting, setting, systemState, userFrom, type Env,
} from './core'

export type { Env } from './core'

// PRISIM app API: dashboard records in D1, bill files in R2, one database and one bucket per hotel.
// Every request must carry the Supabase login token; the hotel, role and branch come from the user's app_metadata.
// After sign-in the request enters its hotel (hotels.ts): from there on env.DB and env.FILES are that hotel's only.
// Logins, permission changes, outlet access, the dashboards switch and activity are in the Control Panel API (control-panel/backend).

/* ---------- Routes ---------- */

async function handle(req: Request, platformEnv: Env): Promise<Response> {
  const url = new URL(req.url)
  const parts = url.pathname.split('/').filter(Boolean) // ["api", ...]
  if (parts[0] !== 'api') return json({ error: 'Not found' }, 404)

  if (parts[1] === 'health') return json({ ok: true })

  const signedIn = await userFrom(req, platformEnv)
  if (!signedIn) return json({ error: 'Please sign in again.' }, 401)

  // Everything below reads and writes this hotel's own database and files, and nothing else.
  // user is the login as it works in this hotel (PRISIM staff work as the admin of the hotel they picked).
  const entered = await enterHotel(platformEnv, signedIn, req)
  if (entered instanceof Response) return entered
  const { env, hotel, user, staff } = entered
  const isAdmin = user.role === 'admin'

  // GET /api/me
  if (parts[1] === 'me') return json({ ...user, hotelName: hotel.name, staff, hotelInfo: hotelInfo(hotel) })

  // GET /api/system -> are the dashboards turned off? (switched in the Control Panel)
  if (parts[1] === 'system') {
    if (req.method === 'GET') return json(await systemState(env))
    return json({ error: 'Turn the dashboards on or off in the Control Panel.' }, 405)
  }

  // While the dashboards are turned off, only admins can read or change anything.
  if (!isAdmin && (await systemState(env)).off) {
    return json({ error: 'The dashboards are turned off by an admin.', off: true }, 503)
  }

  // GET /api/permissions -> the role permission matrix (everyone needs it to draw their screens).
  // Changing it, and what each outlet may open, is done in the Control Panel.
  if (parts[1] === 'permissions') {
    if (req.method !== 'GET' || parts[2]) return json({ error: 'Change permissions in the Control Panel.' }, 405)
    const row = await setting(env, 'permissions')
    const outlets = await outletAccess(env)
    // An outlet login only needs its own outlet's settings.
    const own = outletOf(user.branch)
    return json({ matrix: await matrix(env), outlets: own ? { [own]: outlets[own] ?? {} } : outlets, at: row?.updated_at ?? null, by: row?.updated_by ?? null })
  }

  // GET /api/settings/mis -> where each ledger goes in the MIS Profit & Loss (everyone reads it)
  // PUT /api/settings/mis {ledgerKey: heading} (admins only)
  // GET /api/settings/ck -> Centre Kitchen reorder levels {itemKey: {reorder, unit}}   PUT (admins only)
  if (parts[1] === 'settings' && parts[2] === 'ck') {
    if (req.method === 'GET') {
      const row = await setting(env, 'ck')
      return json({ items: row ? JSON.parse(row.value) : {}, at: row?.updated_at ?? null, by: row?.updated_by ?? null })
    }
    if (req.method === 'PUT') {
      if (!isAdmin) return json({ error: 'Only admins can change Centre Kitchen settings.' }, 403)
      const input = (await req.json()) as Record<string, { reorder?: unknown; unit?: unknown }>
      const items: Record<string, { reorder: number; unit: string }> = {}
      for (const [k, v] of Object.entries(input ?? {}).slice(0, 1000)) {
        const reorder = Number(v?.reorder)
        if (Number.isFinite(reorder) && reorder >= 0) items[k.slice(0, 120)] = { reorder, unit: String(v?.unit ?? '').slice(0, 20) }
      }
      await saveSetting(env, 'ck', items, user.email)
      await audit(env, user.email, 'ck-settings', 'settings', 'ck')
      return json({ items })
    }
    return json({ error: 'Not allowed' }, 405)
  }

  if (parts[1] === 'settings' && parts[2] === 'mis') {
    const HEADS = ['food', 'salary', 'bonus', 'rent', 'remuneration', 'fixed', 'electricity', 'water', 'variable', 'finance', 'salaries', 'utilities']
    if (req.method === 'GET') {
      const row = await setting(env, 'mis')
      return json({ map: row ? JSON.parse(row.value) : {}, at: row?.updated_at ?? null, by: row?.updated_by ?? null })
    }
    if (req.method === 'PUT') {
      if (!isAdmin) return json({ error: 'Only admins can change the MIS layout.' }, 403)
      const input = (await req.json()) as Record<string, unknown>
      const map: Record<string, string> = {}
      for (const [k, v] of Object.entries(input ?? {}).slice(0, 500)) if (typeof v === 'string' && HEADS.includes(v)) map[k.slice(0, 120)] = v
      await saveSetting(env, 'mis', map, user.email)
      await audit(env, user.email, 'mis-layout', 'settings', 'mis')
      return json({ map })
    }
    return json({ error: 'Not allowed' }, 405)
  }

  // GET /api/users (admins only): the list of logins, e.g. who an expense was paid to.
  // Adding and changing logins, and the activity log, are in the Control Panel.
  if (parts[1] === 'users') {
    if (!isAdmin) return json({ error: 'Only admins can see logins.' }, 403)
    if (req.method !== 'GET' || parts[2]) return json({ error: 'Manage logins in the Control Panel.' }, 405)
    try {
      return json(await listLogins(env, user.hotel))
    } catch (e) {
      if (e instanceof UserError) return json({ error: e.message }, e.status)
      throw e
    }
  }

  // /api/pos/...: menu and settings, billing devices, bills, sales totals (see pos.ts)
  if (parts[1] === 'pos') {
    if (!hotelHasPath(env.HOTEL_MODULES, '/admin/pos')) return json({ error: `POS billing isn't switched on for ${hotel.name}. Please contact PRISIM.`, module: 'pos' }, 403)
    const r = await posRoute(req, env, user, await rightsOf(env, user), parts.slice(2), (action, kind, id) => audit(env, user.email, action, kind, id))
    return json(r.body, r.status)
  }

  // /api/docs/:kind and /api/docs/:kind/:id
  if (parts[1] === 'docs') {
    const kind = parts[2]
    const rules = KIND_RULES[kind]
    if (!rules) return json({ error: 'Unknown record type' }, 404)
    const id = parts[3] ? decodeURIComponent(parts[3]) : ''
    const only = outletOf(user.branch)
    const rights = await rightsOf(env, user)

    if (req.method === 'GET' && !id) {
      // Not theirs to see: an empty list, not an error, so the rest of the dashboard still loads.
      if (!canRead(rights, kind)) return json([])
      // An outlet login sees its own outlet's records (and the few kinds every outlet shares, like ledgers).
      const mine = OUTLET_READS_SHARED.includes(kind) ? '(branch = ? OR branch IS NULL)' : 'branch = ?'
      const { results } = only
        ? await env.DB.prepare(`SELECT data FROM docs WHERE kind = ? AND ${mine} ORDER BY date DESC, updated_at DESC`).bind(kind, only).all<{ data: string }>()
        : await env.DB.prepare('SELECT data FROM docs WHERE kind = ? ORDER BY date DESC, updated_at DESC').bind(kind).all<{ data: string }>()
      return json(results.map((r) => JSON.parse(r.data)))
    }

    const existing = id ? await env.DB.prepare('SELECT branch FROM docs WHERE kind = ? AND id = ?').bind(kind, id).first<{ branch: string | null }>() : null
    // An outlet changes only its own records: not another outlet's, and not the company's (no outlet), except shared ledgers.
    const otherBranch = (b: string | null) => !!only && b !== only && !(b === null && OUTLET_WRITES_SHARED.includes(kind))
    // Finalised weekly statements (Aggregator Reconciliation) are locked, and so are their bank matches.
    const dataOf = async (k: string, i: string) => {
      const r = await env.DB.prepare('SELECT data FROM docs WHERE kind = ? AND id = ?').bind(k, i).first<{ data: string }>()
      return r ? (JSON.parse(r.data) as Record<string, unknown>) : null
    }
    const finalisedWeek = async (settlement: unknown) => typeof settlement === 'string' && !!(await dataOf('settlements', settlement))?.finalised

    if (req.method === 'PUT' && id) {
      if (!allowed(rights, rules.write)) return json({ error: `Your role (${user.role}) can only view.` }, 403)
      const doc = (await req.json()) as Record<string, unknown>
      const branch = typeof doc.branch === 'string' ? doc.branch : null
      if (otherBranch(branch) || (existing && otherBranch(existing.branch))) return json({ error: 'Your login can only change records of your own branch.' }, 403)
      if (kind === 'settlements') {
        const refused = settlementChangeRefused(await dataOf(kind, id), doc, allowed(rights, [['accounts', ['approve']]]))
        if (refused) return json({ error: refused }, 409)
      }
      if (kind === 'purchaseOrders') {
        const saved = (await dataOf('controlSettings', 'purchase-rules'))?.rules as Partial<PoRules> | undefined
        const rules = { ...DEFAULT_PO_RULES, ...(saved ?? {}) }
        const role = user.role === 'admin' && only ? 'manager' : user.role // an Admin tied to an outlet works as its Manager
        const refused = poChangeRefused(await dataOf(kind, id), doc, role, rules)
        if (refused) return json({ error: refused }, 409)
      }
      if (kind === 'bankMatches') {
        const before = await dataOf(kind, id)
        if ((await finalisedWeek(doc.settlementId)) || (before && (await finalisedWeek(before.settlementId)))) return json({ error: 'That week is finalised. Reopen it before changing its bank matches.' }, 409)
      }
      const body = JSON.stringify({ ...doc, id })
      if (body.length > 900_000) return json({ error: 'Record too large. Upload big files separately.' }, 413)
      const date = typeof doc.date === 'string' ? doc.date : null
      await env.DB.prepare(
        `INSERT INTO docs (kind, id, branch, date, data, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (kind, id) DO UPDATE SET branch = excluded.branch, date = excluded.date, data = excluded.data,
         updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      ).bind(kind, id, branch, date, body, new Date().toISOString(), user.email).run()
      await audit(env, user.email, 'save', kind, id)
      return json({ ok: true })
    }
    if (req.method === 'DELETE' && id) {
      if (!allowed(rights, rules.remove)) return json({ error: `Your role (${user.role}) can't delete.` }, 403)
      // Shared ledgers can be added by an outlet, but deleting one would affect every outlet.
      if (only && existing && existing.branch !== only) return json({ error: 'Your login can only change records of your own branch.' }, 403)
      if (kind === 'settlements' && (await dataOf(kind, id))?.finalised) return json({ error: 'That week is finalised and cannot be deleted.' }, 409)
      if (kind === 'purchaseOrders' && ((await dataOf(kind, id))?.status ?? 'draft') !== 'draft') return json({ error: 'Only a draft purchase order can be deleted. Cancel it instead.' }, 409)
      if (kind === 'bankMatches' && (await finalisedWeek((await dataOf(kind, id))?.settlementId))) return json({ error: 'That week is finalised. Reopen it before changing its bank matches.' }, 409)
      await env.DB.prepare('DELETE FROM docs WHERE kind = ? AND id = ?').bind(kind, id).run()
      await audit(env, user.email, 'delete', kind, id)
      return json({ ok: true })
    }
    return json({ error: 'Not allowed' }, 405)
  }

  // POST /api/import/sheet {url} -> the Google Sheet as .xlsx (Aggregator Reconciliation: a statement kept in Google Sheets).
  // Only docs.google.com spreadsheets, fetched by ID; the sheet must be shared "anyone with the link can view".
  if (parts[1] === 'import' && parts[2] === 'sheet' && req.method === 'POST') {
    if (!allowed(await rightsOf(env, user), [['accounts', ['create', 'edit']]])) return json({ error: `Your role (${user.role}) can't import statements.` }, 403)
    const { url: link } = (await req.json().catch(() => ({}))) as { url?: string }
    const sheetId = String(link ?? '').match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})(?:[/?#]|$)/)?.[1]
    if (!sheetId) return json({ error: 'Paste a Google Sheets link (https://docs.google.com/spreadsheets/d/…).' }, 400)
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`, { redirect: 'follow' })
    const type = res.headers.get('Content-Type') ?? ''
    if (!res.ok || !/spreadsheetml|octet-stream/.test(type)) return json({ error: 'Could not open that sheet. Share it as “Anyone with the link can view”, or download it as Excel and upload the file.' }, 400)
    const bytes = await res.arrayBuffer()
    if (bytes.byteLength > 15 * 1024 * 1024) return json({ error: 'That sheet is larger than 15 MB.' }, 413)
    await audit(env, user.email, 'import-sheet', 'settlements', sheetId)
    return new Response(bytes, { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'X-Sheet-Id': sheetId } })
  }

  // GET /api/read-bill/usage  ->  { used, limit }   (handwritten reads today)
  if (parts[1] === 'read-bill' && parts[2] === 'usage' && req.method === 'GET') {
    return json({ used: await readsToday(env), limit: HANDWRITTEN_PER_DAY })
  }

  // POST /api/read-bill  (body = bill image/PDF, X-File-Name, X-Pages = pages in it)  ->  bill read by Sarvam
  if (parts[1] === 'read-bill' && req.method === 'POST') {
    if (!allowed(await rightsOf(env, user), READ_BILL_RULE)) return json({ error: `Your role (${user.role}) can only view.` }, 403)
    if (!env.SARVAM_API_KEY) return json({ error: 'Bill reading is not set up (no Sarvam key on the server).' }, 503)
    const pages = Math.max(1, Number(req.headers.get('X-Pages') ?? 1) || 1)
    const used = await readsToday(env)
    if (used + pages > HANDWRITTEN_PER_DAY) {
      return json({ error: `Today's limit of ${HANDWRITTEN_PER_DAY} handwritten bills is used (${used} read). Enter this bill manually.`, used, limit: HANDWRITTEN_PER_DAY }, 429)
    }
    const body = await req.blob()
    if (body.size > 20 * 1024 * 1024) return json({ error: 'File is over 20 MB.' }, 413)
    const name = decodeURIComponent(req.headers.get('X-File-Name') ?? 'bill.jpg').replace(/[^\w.\- ]+/g, '_').slice(0, 120)
    try {
      const { bill, pages: read } = await readBillWithSarvam(env.SARVAM_API_KEY, new Blob([body], { type: req.headers.get('Content-Type') ?? 'image/jpeg' }), name)
      // Logged with the page count, which is what the daily limit counts.
      await audit(env, user.email, 'sarvam-read', 'bill', String(read))
      return json({ bill, used: used + read, limit: HANDWRITTEN_PER_DAY })
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : 'Reading failed' }, 502)
    }
  }

  // POST /api/read-statement  (body = scanned statement PDF/photo)  ->  weekly payout statement read by Sarvam
  // Shares the daily reading limit with handwritten bills.
  if (parts[1] === 'read-statement' && req.method === 'POST') {
    if (!allowed(await rightsOf(env, user), KIND_RULES.settlements.write)) return json({ error: `Your role (${user.role}) can only view.` }, 403)
    if (!env.SARVAM_API_KEY) return json({ error: 'Statement reading is not set up (no Sarvam key on the server).' }, 503)
    const pages = Math.max(1, Number(req.headers.get('X-Pages') ?? 1) || 1)
    const used = await readsToday(env)
    if (used + pages > HANDWRITTEN_PER_DAY) {
      return json({ error: `Today's reading limit of ${HANDWRITTEN_PER_DAY} pages is used (${used} read). Type the statement in, or upload its PDF/CSV.`, used, limit: HANDWRITTEN_PER_DAY }, 429)
    }
    const body = await req.blob()
    if (body.size > MAX_FILE) return json({ error: 'File is over 20 MB.' }, 413)
    const name = decodeURIComponent(req.headers.get('X-File-Name') ?? 'statement.pdf').replace(/[^\w.\- ]+/g, '_').slice(0, 120)
    try {
      const { statement, pages: read } = await readStatementWithSarvam(env.SARVAM_API_KEY, new Blob([body], { type: req.headers.get('Content-Type') ?? 'application/pdf' }), name)
      await audit(env, user.email, 'sarvam-read', 'statement', String(read))
      return json({ statement, used: used + read, limit: HANDWRITTEN_PER_DAY })
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : 'Reading failed' }, 502)
    }
  }

  // POST /api/files  (body = the file, X-File-Name header = its name)  ->  { key }
  // GET  /api/files/:key
  if (parts[1] === 'files') {
    if (req.method === 'POST') {
      if (!allowed(await rightsOf(env, user), FILE_RULE)) return json({ error: `Your role (${user.role}) can only view.` }, 403)
      const size = Number(req.headers.get('Content-Length') ?? 0)
      if (size > MAX_FILE) return json({ error: 'File is over 20 MB.' }, 413)
      // Read whole (20 MB at most) so the limit is checked on the real size, not only the size the browser states.
      const bytes = await req.arrayBuffer()
      if (bytes.byteLength > MAX_FILE) return json({ error: 'File is over 20 MB.' }, 413)
      const name = decodeURIComponent(req.headers.get('X-File-Name') ?? 'bill').replace(/[^\w.\- ]+/g, '_').slice(0, 120)
      const type = req.headers.get('Content-Type') ?? 'application/octet-stream'
      const key = `bills/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}-${name}`
      await env.FILES.put(key, bytes, { httpMetadata: { contentType: type }, customMetadata: { uploadedBy: user.email, name } })
      await audit(env, user.email, 'upload', 'file', key)
      return json({ key })
    }
    if (req.method === 'GET' && parts.length > 2) {
      const key = parts.slice(2).map(decodeURIComponent).join('/')
      const obj = await env.FILES.get(key)
      if (!obj) return json({ error: 'File not found' }, 404)
      const headers = new Headers()
      obj.writeHttpMetadata(headers)
      headers.set('Cache-Control', 'private, max-age=3600')
      return new Response(obj.body, { headers })
    }
    return json({ error: 'Not allowed' }, 405)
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

  // Daily backup of every hotel (cron in wrangler.toml). Each hotel's result or failure is in its own activity log;
  // a failure before any hotel is reached (e.g. the hotel list) is written to BTI's (the DB binding).
  // Awaited, not passed to waitUntil: a cron run may take up to 15 minutes, waitUntil only ~30 seconds after the handler returns.
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    try {
      await runBackup(env)
    } catch (e) {
      await audit(env, 'system', 'backup-failed', 'backup', String(e).slice(0, 500))
      throw e
    }
  },
}
