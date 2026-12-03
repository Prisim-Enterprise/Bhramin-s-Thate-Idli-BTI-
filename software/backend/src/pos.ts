import { outletOf, type Rights } from './permissions'
import { MAX_REGISTERS, cleanBill, cleanConfig, indiaDate, isOutlet, type PosConfig } from './posRules'

// POS (billing counter) routes under /api/pos. Bills are made on the counter's device, with or without internet,
// and sent here afterwards. Sending the same bill again is safe; a different bill with a used number is refused.

type Db = { DB: D1Database }
type Who = { email: string; branch: string }
type Reply = { status: number; body: unknown }
type Audit = (action: string, kind: string, id: string) => Promise<void>

const ok = (body: unknown): Reply => ({ status: 200, body })
const no = (status: number, error: string): Reply => ({ status, body: { error } })
const MAX_BATCH = 16 // keeps one request under 50 database queries (the limit on Cloudflare's free plan)
const DATE = /^\d{4}-\d{2}-\d{2}$/

type Saved = { value: string; updated_at: string; updated_by: string }
async function readConfig(env: Db): Promise<{ config: PosConfig | null; at: string | null; by: string | null }> {
  const row = await env.DB.prepare('SELECT value, updated_at, updated_by FROM settings WHERE key = ?').bind('pos').first<Saved>()
  return { config: row ? (JSON.parse(row.value) as PosConfig) : null, at: row?.updated_at ?? null, by: row?.updated_by ?? null }
}

export async function posRoute(req: Request, env: Db, user: Who, rights: Rights, path: string[], audit: Audit): Promise<Reply> {
  const only = outletOf(user.branch)
  const mine = (b: unknown): b is string => isOutlet(b) && (!only || b === only)
  const canView = rights.sales.includes('view')
  const canBill = rights.sales.includes('create')
  const route = `${req.method} ${path.join('/')}`
  // The kitchen (Indents) sees the menu and item sales for POS Food Cost, nothing else of the POS.
  const kitchenRead = (route === 'GET config' || route === 'GET items') && rights.indent.includes('view')
  if (!canView && !kitchenRead) return no(403, 'Your login can’t open the POS.')

  // Menu and settings, which each device also keeps for billing offline.
  if (route === 'GET config') return ok({ ...(await readConfig(env)), now: new Date().toISOString() })

  // { config, at }: at is the version being edited, so two admins can't overwrite each other.
  if (route === 'PUT config') {
    if (only || !rights.settings.includes('edit')) return no(403, 'Only the Central Kitchen admin can change the POS setup.')
    const body = (await req.json()) as { config?: unknown; at?: string | null }
    const config = cleanConfig(body.config)
    if (typeof config === 'string') return no(400, config)
    const value = JSON.stringify(config)
    if (value.length > 500_000) return no(413, 'The menu is too large to save.')
    const at = new Date().toISOString()
    const { meta } = body.at
      ? await env.DB.prepare("UPDATE settings SET value = ?, updated_at = ?, updated_by = ? WHERE key = 'pos' AND updated_at = ?").bind(value, at, user.email, body.at).run()
      : await env.DB.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('pos', ?, ?, ?) ON CONFLICT (key) DO NOTHING").bind(value, at, user.email).run()
    if (!meta.changes) return no(409, 'Someone else changed the POS setup. Reload the page to see their changes, then make yours again.')
    await audit('pos-setup', 'settings', 'pos')
    return ok({ config, at, by: user.email })
  }

  // { branch, device } -> { register }. Asking again from the same device gives the same number.
  if (route === 'POST registers') {
    const { branch, device } = (await req.json()) as { branch?: unknown; device?: unknown }
    if (!canBill || !mine(branch)) return no(403, 'Your login can’t bill at this outlet.')
    if (typeof device !== 'string' || !/^[0-9a-f-]{36}$/.test(device)) return no(400, 'This device could not be identified.')
    if (!(await readConfig(env)).config?.outlets[branch]?.own) return no(409, 'Our POS isn’t turned on for this outlet yet.')
    const find = () => env.DB.prepare('SELECT num FROM pos_registers WHERE branch = ? AND device = ?').bind(branch, device).first<{ num: number }>()
    let row = await find()
    if (!row) {
      // One statement, so two devices set up at the same moment can't get the same number.
      await env.DB.prepare(
        `INSERT INTO pos_registers (branch, num, device, created_at, created_by)
         SELECT ?, COALESCE(MAX(num), 0) + 1, ?, ?, ? FROM pos_registers WHERE branch = ? HAVING COALESCE(MAX(num), 0) < ?
         ON CONFLICT DO NOTHING`,
      ).bind(branch, device, new Date().toISOString(), user.email, branch, MAX_REGISTERS).run()
      row = await find()
      if (!row) return no(409, `This outlet already has ${MAX_REGISTERS} billing devices.`)
      await audit('pos-device', 'posDevice', `${branch} device ${row.num}`)
    }
    return ok({ register: row.num })
  }

  // { device, bills, cancels } -> each one's result, so one bad bill never holds up the rest.
  if (route === 'POST sync') {
    const body = (await req.json()) as { device?: unknown; bills?: unknown; cancels?: unknown }
    const bills = Array.isArray(body.bills) ? (body.bills as unknown[]) : []
    const cancels = Array.isArray(body.cancels) ? (body.cancels as Record<string, unknown>[]) : []
    if (bills.length + cancels.length > MAX_BATCH) return no(413, `Send up to ${MAX_BATCH} at a time.`)
    const results: { no: string; what: 'bill' | 'cancel'; error?: string }[] = []

    const devices = new Map<string, string | undefined>() // each billing device is looked up once
    for (const input of bills) {
      const sentNo = String((input as { no?: unknown } | null)?.no ?? '')
      const refuse = (error: string) => results.push({ no: sentNo, what: 'bill', error })
      const bill = cleanBill(input)
      if (typeof bill === 'string') { refuse(bill); continue }
      if (!canBill || !mine(bill.branch)) { refuse('This login can’t send bills for this outlet.'); continue }
      const key = `${bill.branch} ${bill.register}`
      if (!devices.has(key)) {
        devices.set(key, (await env.DB.prepare('SELECT device FROM pos_registers WHERE branch = ? AND num = ?').bind(bill.branch, bill.register).first<{ device: string }>())?.device)
      }
      const device = devices.get(key)
      if (!device || device !== body.device) { refuse('This bill’s number belongs to a different device.'); continue }
      const data = JSON.stringify(bill)
      const t = bill.totals
      await env.DB.prepare(
        `INSERT INTO pos_bills (source, branch, no, date, at, taxable, container, discount, channel, tax, round_off, total, cash, upi, card, data, received_at, sent_by)
         VALUES ('own', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      ).bind(bill.branch, bill.no, bill.date, bill.at, t.taxable, t.container, t.discountExcl, bill.channel, t.cgst + t.sgst, t.roundOff, t.total, bill.pay.cash, bill.pay.upi, bill.pay.card,
        data, new Date().toISOString(), user.email).run()
      const stored = await env.DB.prepare("SELECT data FROM pos_bills WHERE source = 'own' AND branch = ? AND no = ?").bind(bill.branch, bill.no).first<{ data: string }>()
      if (stored?.data !== data) { refuse('A different bill already has this number. Stop billing on this device and tell the admin.'); continue }
      results.push({ no: bill.no, what: 'bill' })
    }

    for (const c of cancels) {
      const billId = String(c?.no ?? '')
      const refuse = (error: string) => results.push({ no: billId, what: 'cancel', error })
      const reason = String(c?.reason ?? '').trim().slice(0, 200)
      const at = new Date(String(c?.at))
      if (!rights.sales.includes('edit') || !mine(c?.branch)) { refuse('This login can’t cancel bills at this outlet.'); continue }
      if (c.by !== user.email) { refuse('Only the person who cancelled this bill can send the cancellation.'); continue }
      if (!reason) { refuse('A cancelled bill needs a reason.'); continue }
      const bill = await env.DB.prepare("SELECT date, at, cancelled_at FROM pos_bills WHERE source = 'own' AND branch = ? AND no = ?").bind(c.branch as string, billId)
        .first<{ date: string; at: string; cancelled_at: string | null }>()
      if (!bill) { refuse('The bill hasn’t reached the server yet.'); continue }
      if (!bill.cancelled_at) {
        if (Number.isNaN(at.getTime()) || indiaDate(at) !== bill.date || at.toISOString() < bill.at) { refuse('A bill can only be cancelled on the day it was made.'); continue }
        await env.DB.prepare("UPDATE pos_bills SET cancelled_at = ?, cancelled_by = ?, cancelled_reason = ? WHERE source = 'own' AND branch = ? AND no = ? AND cancelled_at IS NULL")
          .bind(at.toISOString(), user.email, reason, c.branch as string, billId).run()
        await audit('pos-cancel', 'posBill', billId)
      }
      results.push({ no: billId, what: 'cancel' })
    }
    return ok({ results, now: new Date().toISOString() })
  }

  // Totals per outlet, day and source. Cancelled bills are counted separately and never added in.
  if (route === 'GET summary') {
    const q = new URL(req.url).searchParams
    const from = q.get('from') ?? '', to = q.get('to') ?? ''
    if (!DATE.test(from) || !DATE.test(to)) return no(400, 'Choose the dates.')
    const live = (col: string) => `SUM(CASE WHEN cancelled_at IS NULL THEN ${col} ELSE 0 END)`
    const app = (c: string) => live(`CASE WHEN channel = '${c}' THEN total ELSE 0 END`)
    const { results } = await env.DB.prepare(
      `SELECT branch, date, source, ${live('1')} AS bills, ${live('taxable')} AS taxable, ${live('container')} AS container, ${live('discount')} AS discount, ${live('tax')} AS tax, ${live('round_off')} AS roundOff,
       ${live('total')} AS total, ${live('cash')} AS cash, ${live('upi')} AS upi, ${live('card')} AS card,
       ${app('swiggy')} AS swiggy, ${app('zomato')} AS zomato, ${app('rapido')} AS rapido, SUM(cancelled_at IS NOT NULL) AS cancelled
       FROM pos_bills WHERE date >= ? AND date <= ?${only ? ' AND branch = ?' : ''}
       GROUP BY branch, date, source ORDER BY date DESC, branch, source`,
    ).bind(...(only ? [from, to, only] : [from, to])).all()
    return ok(results)
  }

  // Item by item: how many of each menu item were sold, and for how much (as priced, before any bill discount).
  // Feeds food cost and the stock used (phase 5). Cancelled bills are left out.
  if (route === 'GET items') {
    const q = new URL(req.url).searchParams
    const from = q.get('from') ?? '', to = q.get('to') ?? ''
    if (!DATE.test(from) || !DATE.test(to)) return no(400, 'Choose the dates.')
    const { results } = await env.DB.prepare(
      `SELECT b.branch AS branch, b.channel AS channel, json_extract(l.value, '$.id') AS id, json_extract(l.value, '$.name') AS name,
       SUM(json_extract(l.value, '$.qty')) AS qty, SUM(json_extract(l.value, '$.qty') * json_extract(l.value, '$.price')) AS value
       FROM pos_bills b, json_each(b.data, '$.lines') l
       WHERE b.cancelled_at IS NULL AND b.date >= ? AND b.date <= ?${only ? ' AND b.branch = ?' : ''}
       GROUP BY b.branch, b.channel, id, name ORDER BY b.branch, name`,
    ).bind(...(only ? [from, to, only] : [from, to])).all()
    return ok(results)
  }

  // GSTR-1 from the POS bills (phase 6): totals by GST rate and order source, and each bill number series
  // (one per outlet, device and year) with its first and last number, bills issued and bills cancelled.
  if (route === 'GET gstr1') {
    const q = new URL(req.url).searchParams
    const from = q.get('from') ?? '', to = q.get('to') ?? ''
    if (!DATE.test(from) || !DATE.test(to)) return no(400, 'Choose the dates.')
    const live = (col: string) => `SUM(CASE WHEN cancelled_at IS NULL THEN ${col} ELSE 0 END)`
    const where = `source = 'own' AND date >= ? AND date <= ?${only ? ' AND branch = ?' : ''}`
    const args = only ? [from, to, only] : [from, to]
    const rates = await env.DB.prepare(
      `SELECT json_extract(data, '$.gstRate') AS rate, channel, ${live('1')} AS bills, ${live('taxable')} AS taxable, ${live('tax')} AS tax, ${live('total')} AS total
       FROM pos_bills WHERE ${where} GROUP BY rate, channel ORDER BY rate, channel`).bind(...args).all()
    const series = await env.DB.prepare(
      `SELECT branch, substr(no, 1, 9) AS series, MIN(no) AS first, MAX(no) AS last, COUNT(*) AS issued, SUM(cancelled_at IS NOT NULL) AS cancelled
       FROM pos_bills WHERE ${where} GROUP BY branch, series ORDER BY branch, series`).bind(...args).all()
    return ok({ rates: rates.results, series: series.results })
  }

  return no(404, 'Not found')
}
