import './setup'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import worker, { type Env } from '../../backend/src/index'
import { billNo, blankConfig, blankOutlet, cleanBill, cleanConfig, cleanShift, exclAmounts, percentOf, fyOf, indiaDate, menuFor, missingSetup, toPaise, totalsFor, wholeRupees, type PosBill, type PosConfig, type PosShift } from '../src/data/posRules'
import { shiftChecks } from '../src/data/posShifts'
import { receiptHtml } from '../src/lib/posPrint'
import { moneyCheck } from '../src/data/posMoney'
import { PLATFORM } from './stubs/platform'

// Run from frontend/ (npm run test:pos). Nothing leaves this computer.

/* ---------- The real API on an in-memory SQLite database built from the real migrations ---------- */

const sqlite = new DatabaseSync(':memory:')
for (const f of readdirSync('../backend/migrations').sort()) sqlite.exec(readFileSync('../backend/migrations/' + f, 'utf8'))
let queries = 0
const DB = {
  prepare(sql: string) {
    let args: (string | number | null)[] = []
    const run = <T,>(f: (s: ReturnType<DatabaseSync['prepare']>) => T) => { queries++; return f(sqlite.prepare(sql)) }
    const stmt = {
      bind(...a: typeof args) { args = a; return stmt },
      async first() { return run((s) => s.get(...args)) ?? null },
      async all() { return { results: run((s) => s.all(...args)) } },
      async run() { return { meta: { changes: Number(run((s) => s.run(...args)).changes) } } },
    }
    return stmt
  },
}
const env = { DB, FILES: {}, PLATFORM, SUPABASE_URL: 'https://auth.test', SUPABASE_PUBLISHABLE_KEY: 'k', ALLOWED_ORIGINS: '' } as unknown as Env
// Stands in for Supabase: the token is "role@branch".
globalThis.fetch = (async (_url: string, init?: RequestInit) => {
  const [role, branch] = new Headers(init?.headers).get('Authorization')!.replace('Bearer ', '').split('@')
  return Response.json({ id: `${role}-${branch}`, email: `${role}@${branch}`, app_metadata: { role, branch } })
}) as typeof fetch
async function call(who: string, method: string, path: string, body?: unknown) {
  const res = await worker.fetch(new Request('https://api.test/api/pos/' + path, {
    method, headers: { Authorization: 'Bearer ' + who }, body: body === undefined ? undefined : JSON.stringify(body),
  }), env)
  return { status: res.status, body: (await res.json()) as any }
}
const pause = () => new Promise((r) => setTimeout(r, 5)) // so two saves never share a time

const config: PosConfig = {
  ...blankConfig(), gstMode: 'included', gstRate: 500, business: 'Test Foods', gstin: '29AAQFP6766L1Z5',
  outlets: { B1: { ...blankOutlet(), own: true, address: 'Road 1' }, B2: { ...blankOutlet(), own: true, petpooja: true, address: 'Road 2' } },
  menu: [
    { id: 'idli', name: 'Thatte Idli', category: 'Idli', price: 5000, active: true, outlets: { B2: { price: 6000 }, B3: { off: true } } },
    { id: 'old', name: 'Old', category: 'Idli', price: 1000, active: false, outlets: {} },
  ],
}
const DEVICE1 = '00000000-0000-4000-8000-000000000001', DEVICE2 = '00000000-0000-4000-8000-000000000002'
function makeBill(seq: number, p: Partial<PosBill> = {}): PosBill {
  const at = p.at ?? '2026-11-30T06:00:00.000Z'
  const branch = p.branch ?? 'B1', register = p.register ?? 1
  const lines = p.lines ?? [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 2 }]
  const totals = totalsFor(lines, 'included', 500, true)
  return {
    no: billNo(branch, register, indiaDate(at), seq), cart: `cart-${branch}-${register}-${seq}`, branch, register, token: `${register}-${seq}`,
    date: indiaDate(at), at, by: 'cashier@B1', type: 'dinein', channel: 'counter', orderRef: '', discountNote: '', lines, gstMode: 'included', gstRate: 500, rounded: true, totals,
    pay: { cash: totals.total, upi: 0, card: 0 }, given: 0,
    seller: { business: 'Test Foods', gstin: config.gstin, address: 'Road 1', phone: '', fssai: '', sac: '', footer: '' }, ...p,
  }
}
const send = (who: string, bills: unknown[], cancels: unknown[] = [], device = DEVICE1) => call(who, 'POST', 'sync', { device, bills, cancels })

/* ---------- Rules ---------- */

test('The app and the server use the same rules file', () => {
  assert.equal(readFileSync('src/data/posRules.ts', 'utf8'), readFileSync('../backend/src/posRules.ts', 'utf8'))
})

test('GST: included in the price, or added on top', () => {
  const one = [{ price: 5000, qty: 1 }]
  assert.deepEqual(totalsFor(one, 'included', 500, true), { items: 5000, parcel: 0, discount: 0, discountExcl: 0, taxable: 4762, container: 0, cgst: 119, sgst: 119, roundOff: 0, total: 5000 })
  assert.deepEqual(totalsFor(one, 'added', 500, false), { items: 5000, parcel: 0, discount: 0, discountExcl: 0, taxable: 5000, container: 0, cgst: 125, sgst: 125, roundOff: 0, total: 5250 })
  // ₹52.50 exactly: 50 paise rounds down
  assert.deepEqual(totalsFor(one, 'added', 500, true), { items: 5000, parcel: 0, discount: 0, discountExcl: 0, taxable: 5000, container: 0, cgst: 125, sgst: 125, roundOff: -50, total: 5200 })
})

test('round off: 50 paise or less down, more than 50 paise up', () => {
  assert.equal(wholeRupees(737), 700)
  assert.equal(wholeRupees(750), 700)
  assert.equal(wholeRupees(751), 800)
  assert.equal(wholeRupees(799), 800)
  assert.equal(wholeRupees(800), 800)
  assert.equal(wholeRupees(1), 0)
})

test('Outlet sales default to 5% GST (2.5% CGST + 2.5% SGST), but how prices work must still be chosen', () => {
  assert.equal(blankConfig().gstRate, 500)
  assert.equal(blankConfig().gstMode, null)
  const old = cleanConfig({ ...config, gstRate: null, gstMode: null }) // saved before 5% became the default
  assert.ok(typeof old !== 'string' && old.gstRate === 500 && old.gstMode === null)
  const t = totalsFor([{ price: 10_000, qty: 1 }], 'added', 500, false)
  assert.deepEqual([t.taxable, t.cgst, t.sgst, t.total], [10_000, 250, 250, 10_500])
})

test('Item amounts (excl) add up exactly to the amount before GST', () => {
  for (const mode of ['included', 'added'] as const) for (let p = 1; p < 9000; p += 41) {
    const lines = [{ price: p, qty: 3 }, { price: 2550, qty: 1 }, { price: p + 7, qty: 2 }, { price: 2550, qty: 1 }]
    const t = totalsFor(lines, mode, 500, true)
    const excl = exclAmounts(lines, t)
    assert.equal(excl.reduce((s, n) => s + n, 0), t.taxable)
    excl.forEach((n, i) => assert.ok(Math.abs(n - (lines[i].price * lines[i].qty * t.taxable) / t.items) < 1))
    if (mode === 'added') assert.deepEqual(excl, lines.map((l) => l.price * l.qty))
  }
  assert.deepEqual(exclAmounts([], { items: 0, taxable: 0 }), [])
})

test('The receipt shows item amounts as excl, with CGST and SGST on their own lines', () => {
  const lines = [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 2 }, { id: 'coffee', name: 'Coffee', price: 2550, qty: 1 }]
  const show = (gstMode: 'included' | 'added') => {
    const totals = totalsFor(lines, gstMode, 500, true)
    const bill = makeBill(1, { lines, gstMode, totals, pay: { cash: totals.total, upi: 0, card: 0 } })
    assert.deepEqual(cleanBill(bill), bill)
    return receiptHtml({ no: bill.no, cart: bill.cart, branch: 'B1', date: bill.date, bill, pending: 0, sent: true }, { paper: 80, kitchenSlip: false, copy: false, demo: false })
      .replace(/<style>.*<\/style>/s, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  }
  const incl = show('included')
  assert.match(incl, /Item Item Amount \(excl\) Thatte Idli 2 × 50\.00 incl\. GST 95.24 Coffee 1 × 25\.50 incl\. GST 24.28 Item Amount \(excl\) 119\.52 CGST 2\.5% 2\.99 SGST 2\.5% 2\.99 Round off -0.50 TOTAL ₹125.00/)
  const added = show('added')
  assert.match(added, /Thatte Idli 2 × 50\.00 100\.00 Coffee 1 × 25\.50 25\.50 Item Amount \(excl\) 125\.50 CGST 2\.5% 3\.14 SGST 2\.5% 3\.14 Round off 0\.22 TOTAL ₹132\.00/)
})

test('Every bill adds up to the paisa', () => {
  for (const mode of ['included', 'added'] as const) for (const rate of [1, 500, 1200, 1800, 4000]) for (const rounded of [true, false]) {
    for (let price = 1; price < 12_000; price += 37) {
      const t = totalsFor([{ price, qty: 3 }], mode, rate, rounded)
      assert.equal(t.taxable + t.cgst + t.sgst + t.roundOff, t.total)
      assert.ok(Math.abs(t.roundOff) <= 50)
      if (rounded) assert.equal(t.total % 100, 0)
      else if (mode === 'included') assert.equal(t.total, price * 3)
    }
  }
})

test('Bill numbers fit the GST limit and follow the financial year in India', () => {
  assert.equal(billNo('B1', 1, '2026-11-30', 1), 'B101-2627-000001')
  assert.equal(billNo('B9', 99, '2026-11-30', 999_999).length, 16)
  assert.throws(() => billNo('B1', 100, '2026-11-30', 1))
  assert.throws(() => billNo('B1', 1, '2026-11-30', 1_000_000))
  assert.equal(fyOf('2027-03-31'), '2627')
  assert.equal(fyOf('2027-04-01'), '2728')
  assert.equal(indiaDate('2027-03-31T18:29:59.000Z'), '2027-03-31')
  assert.equal(indiaDate('2027-03-31T18:30:00.000Z'), '2027-04-01')
})

test('Rupees as typed', () => {
  assert.deepEqual(['50', '52.5', '1,250.05', '0.29'].map(toPaise), [5000, 5250, 125005, 29])
  assert.deepEqual(['', '-5', '5.123', 'abc', '1e3'].map(toPaise), [null, null, null, null, null])
})

test('An outlet sells only its own items, at its own prices, once setup is finished', () => {
  assert.deepEqual(menuFor(config, 'B1').map((i) => [i.id, i.price]), [['idli', 5000]])
  assert.equal(menuFor(config, 'B2')[0].price, 6000)
  assert.deepEqual(menuFor(config, 'B3'), [])
  assert.deepEqual(missingSetup(config, 'B1'), [])
  assert.equal(missingSetup({ ...config, gstMode: null }, 'B1').length, 1)
  assert.equal(missingSetup({ ...config, gstRate: null }, 'B1').length, 1)
  assert.ok(missingSetup(config, 'B4').length > 0)
  assert.deepEqual(cleanConfig(config), config)
  assert.equal(typeof cleanConfig({ ...config, menu: [{ ...config.menu[0], price: 0 }] }), 'string')
})

test('A bill that does not add up, or has the wrong number, is refused', () => {
  const good = makeBill(1)
  assert.deepEqual(cleanBill(good), good)
  const bad: Partial<PosBill>[] = [
    { no: 'B102-2627-000001' }, { no: 'B101-2728-000001' }, { date: '2026-12-01' }, { totals: { ...good.totals, total: 1 } },
    { pay: { cash: 1, upi: 0, card: 0 } }, { pay: { cash: 20000, upi: -10000, card: 0 } }, { given: 100 }, { lines: [] },
    { lines: [{ ...good.lines[0], qty: 1.5 }] }, { branch: 'CK' },
  ]
  for (const p of bad) assert.equal(typeof cleanBill({ ...good, ...p }), 'string', JSON.stringify(p))
})

/* ---------- The server ---------- */

test('Only the Central Kitchen admin changes the setup, and two admins cannot overwrite each other', async () => {
  assert.equal((await call('cashier@B1', 'GET', 'config')).body.config, null)
  assert.equal((await call('kitchen@CK', 'GET', 'config')).status, 200, 'the kitchen reads the menu (POS Food Cost)')
  assert.equal((await call('kitchen@CK', 'PUT', 'config', { config, at: null })).status, 403, 'but cannot change it')
  for (const who of ['manager@B1', 'admin@B1', 'cashier@CK']) assert.equal((await call(who, 'PUT', 'config', { config, at: null })).status, 403, who)
  const first = await call('admin@CK', 'PUT', 'config', { config, at: null })
  assert.equal(first.status, 200)
  assert.equal((await call('admin@CK', 'PUT', 'config', { config, at: null })).status, 409)
  assert.equal((await call('admin@CK', 'PUT', 'config', { config, at: '2020-01-01' })).status, 409)
  await pause()
  assert.equal((await call('admin@CK', 'PUT', 'config', { config, at: first.body.at })).status, 200)
  assert.deepEqual((await call('cashier@B1', 'GET', 'config')).body.config, config)
})

test('Each device gets its own number at an outlet, and keeps it', async () => {
  const reg = async (who: string, branch: string, device: string) => {
    const r = await call(who, 'POST', 'registers', { branch, device })
    return r.status === 200 ? r.body.register : r.status
  }
  assert.equal(await reg('cashier@B1', 'B1', DEVICE1), 1)
  assert.equal(await reg('cashier@B1', 'B1', DEVICE1), 1)
  assert.equal(await reg('cashier@B1', 'B1', DEVICE2), 2)
  assert.equal(await reg('cashier@B2', 'B2', DEVICE2), 1)
  assert.equal(await reg('cashier@B1', 'B2', DEVICE1), 403)
  assert.equal(await reg('auditor@CK', 'B1', DEVICE1), 403, 'view only')
  assert.equal(await reg('admin@CK', 'B3', DEVICE1), 409, 'our POS is off there')
})

test('A bill sent twice is saved once; a different bill with the same number is refused', async () => {
  assert.equal((await send('cashier@B1', [makeBill(1)])).body.results[0].error, undefined)
  assert.equal((await send('cashier@B1', [makeBill(1)])).body.results[0].error, undefined)
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM pos_bills').get()!.n, 1)
  const other = makeBill(1, { lines: [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 9 }] })
  assert.match((await send('cashier@B1', [other])).body.results[0].error, /already has this number/)
  assert.equal(sqlite.prepare('SELECT total FROM pos_bills').get()!.total, 10000, 'the first bill is unchanged')
})

test('One refused bill does not hold up the rest; no sending for another outlet or device', async () => {
  const r = (await send('cashier@B1', [{ no: 'junk' }, null, makeBill(1, { branch: 'B2' }), makeBill(1, { register: 2 }), makeBill(2)])).body.results
  assert.deepEqual(r.map((x: any) => !x.error), [false, false, false, false, true])
  assert.ok((await send('auditor@B1', [makeBill(3)])).body.results[0].error)
})

test('A bill made offline is still accepted after its outlet is turned off or prices change', async () => {
  const now = (await call('admin@CK', 'GET', 'config')).body
  const changed = { ...config, outlets: { ...config.outlets, B1: { ...config.outlets.B1, own: false } }, menu: [{ ...config.menu[0], price: 9900 }] }
  const saved = await call('admin@CK', 'PUT', 'config', { config: changed, at: now.at })
  assert.equal(saved.status, 200)
  assert.equal((await send('cashier@B1', [makeBill(3)])).body.results[0].error, undefined)
  await pause()
  assert.equal((await call('admin@CK', 'PUT', 'config', { config, at: saved.body.at })).status, 200)
})

test('Cancelling: same day, with a reason, by someone who can edit sales; the bill is kept', async () => {
  const no = makeBill(2).no
  const cancel = async (who: string, p: object = {}) =>
    (await send(who, [], [{ no, branch: 'B1', reason: 'Wrong item', at: '2026-11-30T07:00:00.000Z', by: who, ...p }])).body.results[0].error
  assert.ok(await cancel('cashier@B1'))
  assert.ok(await cancel('manager@B2'))
  assert.ok(await cancel('manager@B1', { by: 'someone@else' }))
  assert.ok(await cancel('manager@B1', { reason: ' ' }))
  assert.ok(await cancel('manager@B1', { at: '2026-11-30T18:30:00.000Z' }), 'the next day in India')
  assert.ok(await cancel('manager@B1', { at: '2026-11-30T05:00:00.000Z' }), 'before the bill')
  assert.equal(await cancel('manager@B1'), undefined)
  assert.equal(await cancel('manager@B1', { reason: 'Again' }), undefined, 'sending again is fine')
  const row = sqlite.prepare('SELECT * FROM pos_bills WHERE no = ?').get(no)!
  assert.equal(row.cancelled_reason, 'Wrong item')
  assert.equal(row.cancelled_by, 'manager@B1')
  assert.deepEqual(JSON.parse(row.data as string), makeBill(2))
  // A bill made and cancelled offline arrives together.
  const both = await send('manager@B1', [makeBill(4)], [{ no: makeBill(4).no, branch: 'B1', reason: 'Test', at: '2026-11-30T07:00:00.000Z', by: 'manager@B1' }])
  assert.equal(both.body.results.length, 2)
  assert.ok(both.body.results.every((r: any) => !r.error))
})

test('Totals leave out cancelled bills, keep sources separate, and stay within the outlet', async () => {
  assert.equal((await send('cashier@B2', [makeBill(1, { branch: 'B2' })], [], DEVICE2)).body.results[0].error, undefined)
  sqlite.exec(`INSERT INTO pos_bills (source, branch, no, date, at, taxable, tax, round_off, total, cash, upi, card, data, received_at, sent_by)
    VALUES ('petpooja', 'B2', 'B201-2627-000001', '2026-11-30', '', 900, 100, 0, 1000, 0, 1000, 0, '{}', '', '')`)
  const get = async (who: string) => (await call(who, 'GET', 'summary?from=2026-11-30&to=2026-11-30')).body
  const all = await get('admin@CK')
  assert.deepEqual(all.map((r: any) => [r.branch, r.source, r.bills, r.cancelled, r.total]),
    [['B1', 'own', 2, 2, 20000], ['B2', 'own', 1, 0, 10000], ['B2', 'petpooja', 1, 0, 1000]])
  for (const r of all) {
    assert.equal(r.cash + r.upi + r.card, r.total)
    assert.equal(r.taxable + r.tax + r.roundOff, r.total)
  }
  assert.deepEqual((await get('manager@B1')).map((r: any) => r.branch), ['B1'])
  assert.deepEqual((await call('admin@CK', 'GET', 'summary?from=2026-12-01&to=2026-12-01')).body, [])
})

test('A full batch stays under 50 database queries, and a bigger one is refused', async () => {
  const bills = Array.from({ length: 8 }, (_, i) => makeBill(100 + i))
  const cancels = bills.map((b) => ({ no: b.no, branch: 'B1', reason: 'Test', at: '2026-11-30T07:00:00.000Z', by: 'manager@B1' }))
  queries = 0
  const r = await send('manager@B1', bills, cancels)
  assert.equal(r.body.results.length, 16)
  assert.ok(r.body.results.every((x: any) => !x.error))
  assert.ok(queries < 50, `${queries} queries`)
  assert.equal((await send('manager@B1', Array.from({ length: 17 }, (_, i) => makeBill(200 + i)))).status, 413)
})

/* ---------- Parcel (container) charges ---------- */

test('Parcel charges: a takeaway bill adds the container charge with GST on it; a dine-in bill does not', () => {
  const lines = [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 2, container: 500 }] // ₹50 a plate, ₹5 a container, GST included
  const dine = totalsFor(lines, 'included', 500, true)
  assert.deepEqual([dine.parcel, dine.container, dine.total], [0, 0, 10000])
  const take = totalsFor(lines, 'included', 500, true, true)
  // ₹110 with GST: food ₹100 + containers ₹10; GST 5% on the whole ₹110 (₹2.62 CGST + ₹2.62 SGST).
  assert.deepEqual(take, { items: 10000, parcel: 1000, discount: 0, discountExcl: 0, taxable: 10476, container: 952, cgst: 262, sgst: 262, roundOff: 0, total: 11000 })
  assert.equal(exclAmounts(lines, take).reduce((s, n) => s + n, 0), take.taxable - take.container, 'item amounts + containers = the amount before GST')
  // GST added on top: the containers are charged as priced and GST is added to them as well.
  assert.deepEqual(totalsFor(lines, 'added', 500, false, true), { items: 10000, parcel: 1000, discount: 0, discountExcl: 0, taxable: 11000, container: 1000, cgst: 275, sgst: 275, roundOff: 0, total: 11550 })
})

test('The receipt shows the container charges on their own line', () => {
  const lines = [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 2, container: 500 }]
  const totals = totalsFor(lines, 'included', 500, true, true)
  const html = receiptHtml({ bill: makeBill(800, { type: 'takeaway', lines, totals, pay: { cash: totals.total, upi: 0, card: 0 } }) } as never, { paper: 80, kitchenSlip: false, copy: false, demo: false })
  assert.match(html, /Container charges \(parcel, excl\)<\/td><td class="r">9\.52/)
  assert.match(html, /Item Amount \(excl\)<\/td><td class="r">95\.24/)
})

test('The server works the parcel charge out again, refuses a bill that leaves it out, and keeps it apart in the day totals', async () => {
  const at = '2026-12-05T06:00:00.000Z'
  const lines = [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 2, container: 500 }]
  const totals = totalsFor(lines, 'included', 500, true, true)
  const take = makeBill(900, { at, type: 'takeaway', lines, totals, pay: { cash: totals.total, upi: 0, card: 0 } })
  // Containers dropped from the total (as if the device skipped them): refused.
  const noGst = totalsFor(lines, 'included', 500, true)
  const short = makeBill(901, { at, type: 'takeaway', lines, totals: noGst, pay: { cash: noGst.total, upi: 0, card: 0 } })
  const res = (await send('cashier@B1', [take, short])).body.results
  assert.equal(res[0].error, undefined)
  assert.match(res[1].error, /does not add up/)
  // A bill made before parcel charges existed (no parcel / container figures) is still accepted.
  const old = makeBill(902, { at })
  delete (old.totals as Partial<typeof old.totals>).parcel; delete (old.totals as Partial<typeof old.totals>).container
  assert.equal(typeof cleanBill(old), 'object')
  const day = (await call('admin@CK', 'GET', 'summary?from=2026-12-05&to=2026-12-05')).body
  assert.deepEqual(day.map((r: any) => [r.branch, r.bills, r.taxable, r.container, r.tax, r.total]), [['B1', 1, 10476, 952, 524, 11000]])
})

/* ---------- Phase 3: match the money ---------- */

test('Cash: POS cash against the Imprest Book cash received, short or excess, at POS-only outlets only', () => {
  // POS day: ₹935 billed; cash ₹330, UPI ₹375, card ₹230 (paise).
  const d = { branch: 'B1', date: '2026-12-01', source: 'own', bills: 4, cancelled: 1, taxable: 89048, container: 0, tax: 4452, roundOff: 0, total: 93500, cash: 33000, upi: 37500, card: 23000 }
  // Imprest Book: bill total ₹935 less Mobikwik ₹605 = ₹330 cash received; opening ₹1,000; paid out ₹200.
  const e = { opening: 1000, sales: 890.48, cgst: 22.26, sgst: 22.26, container: 0, roundOff: 0, discount: 0, mobikwik: 605, swiggy: 0, zomato: 0, rapido: 0, payouts: [{ amount: 200 }] }
  const ok = moneyCheck(d, e, { upi: 375, card: 230, report: 605 }, 'pos-only')
  assert.equal(ok.cash.status, 'agrees')
  assert.deepEqual(ok.inHand, { pos: 1130, imprest: 1130 })
  assert.deepEqual([ok.upi.diff, ok.card.diff, ok.problems], [0, 0, 0])
  // ₹50 less cash recorded than the POS took: short. Mobikwik card ₹10 less than the POS card.
  const short = moneyCheck(d, { ...e, mobikwik: 655 }, { upi: 375, card: 220, report: 595 }, 'pos-only')
  assert.deepEqual([short.cash.status, short.cash.diff, short.card.diff], ['short', -50, -10])
  assert.equal(short.problems, 2)
  assert.equal(moneyCheck(d, { ...e, mobikwik: 555 }, null, 'pos-only').cash.status, 'excess')
  // Where Petpooja also bills, the Imprest cash is Petpooja's alone: not compared.
  const both = moneyCheck(d, { ...e, mobikwik: 0 }, null, 'pos-and-petpooja')
  assert.deepEqual([both.cash.status, both.problems, both.missing], ['not compared', 0, null])
})

test('A POS-only day missing its Imprest Book or its POS bills is flagged', () => {
  const d = { branch: 'B1', date: '2026-12-01', source: 'own', bills: 2, cancelled: 0, taxable: 1000, container: 0, tax: 50, roundOff: 0, total: 1050, cash: 1050, upi: 0, card: 0 }
  const e = { opening: 0, sales: 10, cgst: 0.25, sgst: 0.25, container: 0, roundOff: 0, discount: 0, mobikwik: 0, swiggy: 0, zomato: 0, rapido: 0, payouts: [] }
  assert.deepEqual([moneyCheck(d, null, null, 'pos-only').missing, moneyCheck(d, null, null, 'pos-only').cash.status], ['imprest', 'no imprest'])
  assert.deepEqual([moneyCheck(null, e, null, 'pos-only').missing, moneyCheck(null, e, null, 'pos-only').cash.status], ['pos', 'no pos'])
  assert.equal(moneyCheck(null, e, null, 'pos-and-petpooja').missing, null)
})

/* ---------- Phase 4: discounts and app orders ---------- */

test('A discount comes off the food before GST; item amounts less the discount equal the taxable value', () => {
  const lines = [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 2 }, { id: 'cof', name: 'Coffee', price: 2550, qty: 1 }]
  // Prices include GST: ₹125.50 less 10% (₹12.55) = ₹112.95 with GST.
  const t = totalsFor(lines, 'included', 500, false, false, percentOf(12550, 1000))
  assert.equal(t.discount, 1255)
  assert.equal(t.taxable + t.cgst + t.sgst, 11295)
  assert.equal(exclAmounts(lines, t).reduce((s, n) => s + n, 0) - t.discountExcl, t.taxable - t.container)
  // GST added: the discount is taken off as priced, and GST is on what is left.
  const a = totalsFor(lines, 'added', 500, false, true, 2000)
  assert.deepEqual([a.discountExcl, a.taxable, a.cgst], [2000, 10550, 264])
  // Never more than the food, and never off the containers.
  const c = totalsFor([{ id: 'x', name: 'X', price: 1000, qty: 1, container: 500 }], 'added', 500, false, true, 99_999)
  assert.deepEqual([c.discount, c.taxable, c.container], [1000, 500, 500])
})

test('Bills: a discount needs a reason; app orders are parcels paid to the app', () => {
  const lines = [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 2 }]
  const t = totalsFor(lines, 'included', 500, true, false, 1000)
  const disc = makeBill(901, { totals: t, pay: { cash: t.total, upi: 0, card: 0 }, discountNote: 'Regular' })
  assert.deepEqual(cleanBill(disc), disc)
  assert.match(String(cleanBill({ ...disc, discountNote: '' })), /reason/)
  assert.match(String(cleanBill({ ...disc, totals: { ...t, discount: 20000 } })), /more than the food/)
  const at = totalsFor(lines, 'included', 500, true, true)
  const app = makeBill(902, { channel: 'swiggy', orderRef: '12345', type: 'takeaway', totals: at, pay: { cash: 0, upi: 0, card: 0 } })
  assert.deepEqual(cleanBill(app), app)
  assert.match(String(cleanBill({ ...app, pay: { cash: at.total, upi: 0, card: 0 } })), /paid to Swiggy/)
  assert.match(String(cleanBill({ ...app, type: 'dinein', totals: totalsFor(lines, 'included', 500, true) })), /parcels/)
  assert.match(String(cleanBill({ ...app, channel: 'ubereats' })), /source/)
  // A bill from before phase 4 (no channel, no discount fields) is still a good counter bill.
  const old = makeBill(903) as Partial<PosBill>
  delete old.channel; delete old.orderRef; delete old.discountNote
  assert.equal((cleanBill(old) as PosBill).channel, 'counter')
  // The app price is used for app orders.
  const c = { ...config, menu: [{ ...config.menu[0], appPrice: 6500 }] }
  assert.deepEqual([menuFor(c, 'B1')[0].price, menuFor(c, 'B1', 'zomato')[0].price], [5000, 6500])
})

test('Server totals: app orders, discounts, item sales and GSTR-1 figures', async () => {
  const day = '2026-12-01', at = '2026-12-01T06:00:00.000Z'
  const lines = [{ id: 'idli', name: 'Thatte Idli', price: 5000, qty: 2 }]
  const t = totalsFor(lines, 'included', 500, true, false, 1000)
  const at2 = totalsFor(lines, 'included', 500, true, true)
  const r = await send('cashier@B1', [
    makeBill(501, { at, totals: t, pay: { cash: t.total, upi: 0, card: 0 }, discountNote: 'Staff' }),
    makeBill(502, { at, channel: 'zomato', orderRef: 'Z1', type: 'takeaway', totals: at2, pay: { cash: 0, upi: 0, card: 0 } }),
  ])
  assert.ok(r.body.results.every((x: any) => !x.error), JSON.stringify(r.body))
  const [s] = (await call('admin@CK', 'GET', `summary?from=${day}&to=${day}`)).body
  assert.deepEqual([s.bills, s.discount, s.zomato, s.swiggy, s.cash], [2, t.discountExcl, at2.total, 0, t.total])
  assert.equal(s.cash + s.upi + s.card + s.swiggy + s.zomato + s.rapido, s.taxable + s.tax + s.roundOff, 'every rupee is held by someone')
  const items = (await call('admin@CK', 'GET', `items?from=${day}&to=${day}`)).body
  assert.deepEqual(items.map((i: any) => [i.channel, i.id, i.qty, i.value]), [['counter', 'idli', 2, 10000], ['zomato', 'idli', 2, 10000]])
  const g = (await call('admin@CK', 'GET', `gstr1?from=${day}&to=${day}`)).body
  assert.deepEqual(g.rates.map((x: any) => [x.rate, x.channel, x.bills]), [[500, 'counter', 1], [500, 'zomato', 1]])
  assert.deepEqual(g.series.map((x: any) => [x.series, x.first, x.last, x.issued, x.cancelled]), [['B101-2627', 'B101-2627-000501', 'B101-2627-000502', 2, 0]])
  assert.equal((await call('manager@B2', 'GET', `gstr1?from=${day}&to=${day}`)).body.series.length, 0, 'an outlet sees only its own bills')
})

test('The kitchen login reads the menu and item sales (POS Food Cost), and nothing else of the POS', async () => {
  assert.equal((await call('kitchen@CK', 'GET', 'config')).status, 200)
  assert.equal((await call('kitchen@CK', 'GET', 'items?from=2026-12-01&to=2026-12-01')).status, 200)
  assert.equal((await call('kitchen@CK', 'GET', 'summary?from=2026-12-01&to=2026-12-01')).status, 403)
  assert.equal((await call('kitchen@CK', 'GET', 'gstr1?from=2026-12-01&to=2026-12-01')).status, 403)
})

/* ---------- Cashier shifts: two cashiers a day, each counting the drawer blind ---------- */

const SHIFT_A = '10000000-0000-4000-8000-00000000000a', SHIFT_B = '10000000-0000-4000-8000-00000000000b'
function shiftOf(p: Partial<PosShift> = {}): PosShift {
  const openedAt = p.openedAt ?? '2026-12-10T03:30:00.000Z' // 9:00 in India
  return { id: SHIFT_A, branch: 'B1', register: 1, date: indiaDate(openedAt), openedAt, by: 'cashier@B1', opening: 200000, closedAt: null, closedBy: null, counted: null, note: '', ...p }
}
const sendShifts = (who: string, shifts: unknown[], device = DEVICE1) => call(who, 'POST', 'shifts', { device, shifts })
const shut = (x: PosShift, closedAt: string, counted: number): PosShift => ({ ...x, closedAt, closedBy: x.by, counted })

test('Shifts are checked like bills, and a bill keeps the shift it was made in', () => {
  assert.equal(typeof cleanShift(shiftOf()), 'object')
  assert.match(cleanShift({ ...shiftOf(), id: 'not-an-id' }) as string, /could not be read/)
  assert.match(cleanShift({ ...shiftOf(), date: '2026-12-11' }) as string, /date does not match/)
  assert.match(cleanShift({ ...shiftOf(), closedAt: '2026-12-10T08:00:00.000Z', closedBy: 'cashier@B1' }) as string, /cash counted/)
  assert.match(cleanShift(shut(shiftOf(), '2026-12-10T01:00:00.000Z', 5)) as string, /close time/, 'it can’t close before it started')
  assert.match(cleanShift({ ...shiftOf(), counted: 5 }) as string, /could not be read/, 'an open shift has no count')
  assert.equal((cleanBill({ ...makeBill(900), shift: SHIFT_A }) as PosBill).shift, SHIFT_A)
  assert.equal('shift' in (cleanBill(makeBill(901)) as PosBill), false, 'bills from before shifts stay exactly as they were')
  assert.match(cleanBill({ ...makeBill(902), shift: 'nope' }) as string, /shift/)
})

test('Two cashiers on one device: the manager sees each shift’s takings against the count; a cashier sees no totals', async () => {
  // 9:00 the first cashier starts with ₹2,000 in the drawer; bills ₹200 cash and ₹100 UPI; at 13:00 counts ₹2,200.
  const a = shiftOf({ id: SHIFT_A, by: 'cashier@B1', opening: 200000 })
  assert.equal((await sendShifts('cashier@B1', [a])).body.results[0].error, undefined)
  const bill = (seq: number, at: string, shift: string, upi = false) => {
    const b = makeBill(seq, { at })
    return { ...b, shift, pay: upi ? { cash: 0, upi: b.totals.total, card: 0 } : b.pay }
  }
  let r = await send('cashier@B1', [bill(910, '2026-12-10T04:00:00.000Z', SHIFT_A), bill(911, '2026-12-10T05:00:00.000Z', SHIFT_A), bill(912, '2026-12-10T06:00:00.000Z', SHIFT_A, true)])
  assert.ok(r.body.results.every((x: any) => !x.error), JSON.stringify(r.body))
  assert.equal((await sendShifts('cashier@B1', [shut(a, '2026-12-10T07:30:00.000Z', 220000)])).body.results[0].error, undefined)
  // 13:01 the second cashier carries on (the cash stays in the drawer); bills ₹200 cash; at 17:00 counts ₹2,390: ₹10 short.
  const b = shiftOf({ id: SHIFT_B, by: 'second@B1', openedAt: '2026-12-10T07:31:00.000Z', opening: null })
  r = await send('cashier@B1', [bill(913, '2026-12-10T09:00:00.000Z', SHIFT_B), bill(914, '2026-12-10T10:00:00.000Z', SHIFT_B)])
  assert.ok(r.body.results.every((x: any) => !x.error), JSON.stringify(r.body))
  assert.equal((await sendShifts('cashier@B1', [b, shut(b, '2026-12-10T11:30:00.000Z', 239000)])).body.results.filter((x: any) => x.error).length, 0)

  // Sent again: saved once. A different count for a closed shift is refused, and the first count stays.
  assert.equal((await sendShifts('cashier@B1', [shut(a, '2026-12-10T07:30:00.000Z', 220000)])).body.results[0].error, undefined)
  assert.match((await sendShifts('cashier@B1', [shut(a, '2026-12-10T07:30:00.000Z', 250000)])).body.results[0].error, /already closed/)
  assert.match((await sendShifts('cashier@B1', [shiftOf({ id: SHIFT_A, opening: 1 })])).body.results[0].error, /different shift/)
  assert.match((await sendShifts('cashier@B1', [shiftOf({ id: '10000000-0000-4000-8000-00000000000c' })], DEVICE2)).body.results[0].error, /different device/)
  assert.match((await sendShifts('cashier@B2', [shiftOf({ id: '10000000-0000-4000-8000-00000000000d' })], DEVICE2)).body.results[0].error, /can’t send shifts for this outlet/)

  // The manager: each shift with its POS takings, checked against the count.
  const rows = (await call('manager@B1', 'GET', 'shifts?from=2026-12-10&to=2026-12-10')).body
  assert.deepEqual(rows.map((x: any) => [x.by, x.sums.bills, x.sums.cash, x.sums.upi]), [['cashier@B1', 3, 20000, 10000], ['second@B1', 2, 20000, 0]])
  const checks = shiftChecks(rows, () => 0)
  assert.deepEqual(checks.map((c) => [c.opening, c.expected, c.collected, c.diff, c.status]), [
    [200000, 220000, 20000, 0, 'agrees'],
    [220000, 240000, 19000, -1000, 'short'], // carried on from the first cashier's count
  ])
  // A cashier: only their own shifts, without the drawer figures; and no day totals or item sales at all.
  const mine = (await call('cashier@B1', 'GET', 'shifts?from=2026-12-10&to=2026-12-10')).body
  assert.deepEqual(mine.map((x: any) => [x.by, x.opening, x.counted, 'sums' in x]), [['cashier@B1', null, null, false]])
  assert.equal((await call('cashier@B1', 'GET', 'summary?from=2026-12-10&to=2026-12-10')).status, 403)
  assert.equal((await call('cashier@B1', 'GET', 'items?from=2026-12-10&to=2026-12-10')).status, 403)
  assert.equal((await call('manager@B1', 'GET', 'summary?from=2026-12-10&to=2026-12-10')).status, 200)
  assert.equal((await call('cashier@B2', 'GET', 'shifts?from=2026-12-10&to=2026-12-10')).body.length, 0, 'an outlet sees only its own')
})

test('Shift cash: counter expenses paid out lower what the drawer should hold; an open or unsendable count can’t be checked', () => {
  const sums = (cash: number) => ({ bills: 1, cancelled: 0, total: cash, cash, upi: 0, card: 0 })
  const a = { ...shut(shiftOf({ id: SHIFT_A }), '2026-12-10T07:30:00.000Z', 215000), sums: sums(20000) }
  const b = { ...shiftOf({ id: SHIFT_B, openedAt: '2026-12-10T07:31:00.000Z', opening: null }), sums: sums(5000) }
  const [ca, cb] = shiftChecks([b, a], (id) => (id === SHIFT_A ? 5000 : 0)) // ₹50 paid to the water tanker in the first shift
  assert.deepEqual([ca.expected, ca.collected, ca.diff, ca.status], [215000, 20000, 0, 'agrees'])
  assert.deepEqual([cb.opening, cb.expected, cb.status], [215000, 220000, 'open'])
  const [, lost] = shiftChecks([{ ...shiftOf({ id: SHIFT_A }) }, { ...shut(shiftOf({ id: SHIFT_B, openedAt: '2026-12-10T07:31:00.000Z', opening: null }), '2026-12-10T11:00:00.000Z', 1) }], () => 0)
  assert.deepEqual([lost.opening, lost.status], [null, 'unknown'], 'the shift before it is still open, so there is nothing to carry on from')
})
