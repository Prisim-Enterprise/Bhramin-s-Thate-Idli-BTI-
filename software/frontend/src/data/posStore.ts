import { useEffect, useSyncExternalStore } from 'react'
import { API_ON, getPosConfig, getPosGstr1, getPosItems, getPosShifts, getPosSummary, putPosConfig, registerPosDevice, sendPosBills, sendPosShifts, type PosCancel, type PosDay, type PosGstr1, type PosItemSale, type PosShiftRow } from '../lib/api'
import {
  CHANNEL_NAME, billNo, cleanBill, cleanConfig, cleanShift, fyOf, indiaDate, menuFor, missingSetup, totalsFor,
  type BillItem, type Channel, type OrderType, type Payments, type PosBill, type PosConfig, type PosShift,
} from './posRules'

// POS data on this device. Bills are saved in the browser's database (IndexedDB) first, then sent to the server.
// They don't use cloudStore: a bill must be on the disk before it's printed, and two tabs must never share a number.
// Bills belong to the device and its outlet, not to whoever is signed in, so changing cashier doesn't hide or lose them.

/* ---------- This device's database ---------- */

type Register = {
  key: string // reg:B1
  register: number
  seqs: Record<string, number> // financial year -> last bill number used
  day: string; dayCount: number // for tokens
  lastAt: string
}
export type LocalBill = {
  no: string; cart: string; branch: string; date: string
  bill: PosBill
  pending: 0 | 1 // 1 = something here still has to reach the server
  sent: boolean
  error?: string // why the server refused it
  cancel?: { reason: string; at: string; by: string; sent: boolean }
}

let opening: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    // Demo bills are kept apart, so they can never be sent as real ones.
    const req = indexedDB.open(API_ON ? 'bti-pos' : 'bti-pos-demo', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('meta', { keyPath: 'key' })
      const bills = req.result.createObjectStore('bills', { keyPath: 'no' })
      bills.createIndex('cart', 'cart', { unique: true })
      bills.createIndex('day', ['branch', 'date'])
      bills.createIndex('pending', 'pending')
    }
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); opening = null }
      req.result.onclose = () => { opening = null }
      resolve(req.result)
    }
    req.onerror = () => { opening = null; reject(new Error('This browser can’t save bills. Check that it isn’t a private window and that the device has free space.')) }
  }))
}

const ask = <T,>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })

/** Run work in one transaction. It resolves only once everything is on the disk; if anything fails, nothing is saved. */
async function write<T>(work: (meta: IDBObjectStore, bills: IDBObjectStore) => Promise<T>): Promise<T> {
  const tx = (await db()).transaction(['meta', 'bills'], 'readwrite', { durability: 'strict' })
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Not saved'))
  })
  done.catch(() => { /* reported by the await below */ })
  let result: T
  try {
    result = await work(tx.objectStore('meta'), tx.objectStore('bills'))
  } catch (e) {
    try { tx.abort() } catch { /* already ended */ }
    throw e
  }
  await done
  return result
}
const read = async <T,>(store: 'meta' | 'bills', get: (s: IDBObjectStore) => IDBRequest<T>) => ask(get((await db()).transaction(store).objectStore(store)))

/* ---------- What the screens watch ---------- */

type PosState = {
  config: PosConfig | null; at: string | null; by: string | null
  loaded: boolean // the server has answered (or there is no server)
  clockWrong: boolean
  pending: number | null // bills waiting on this device; null until they've been counted
  refused: number; waitingFor: string[] // logins whose cancellations are waiting for them
  sendError: string | null
  version: number // goes up when a bill changes
}
const CONFIG_KEY = 'prisim.pos.config'
const savedConfig = (): Pick<PosState, 'config' | 'at' | 'by'> => {
  try {
    const v = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as { config: unknown; at: string; by: string } | null
    const config = v && cleanConfig(v.config)
    if (v && config && typeof config !== 'string') return { config, at: v.at, by: v.by }
  } catch { /* nothing usable saved */ }
  return { config: null, at: null, by: null }
}
let state: PosState = { ...savedConfig(), loaded: !API_ON, clockWrong: false, pending: null, refused: 0, waitingFor: [], sendError: null, version: 0 }
const listeners = new Set<() => void>()
const set = (p: Partial<PosState>) => { state = { ...state, ...p }; listeners.forEach((l) => l()) }
export const usePos = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => state)

async function countPending() {
  const list = await read<LocalBill[]>('bills', (s) => s.index('pending').getAll(1))
  const shifts = (await read<LocalShift[]>('meta', (s) => s.getAll(SHIFTS()))).filter((x) => !x.sent)
  set({
    pending: API_ON ? list.length + shifts.length : 0,
    refused: list.filter((b) => b.error).length + shifts.filter((x) => x.error).length,
    waitingFor: [...new Set(list.filter((b) => b.sent && b.cancel && !b.cancel.sent && b.cancel.by !== login?.email).map((b) => b.cancel!.by))],
    version: state.version + 1,
  })
}

/* ---------- Menu and settings ---------- */

const keepConfig = (v: Pick<PosState, 'config' | 'at' | 'by'>) => {
  set({ ...v, loaded: true })
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify(v)) } catch { /* still usable until the page closes */ }
}

const MAX_CLOCK_DRIFT = 10 * 60_000
const checkClock = (serverNow: string) => set({ clockWrong: Math.abs(new Date(serverNow).getTime() - Date.now()) > MAX_CLOCK_DRIFT })

/** Load the latest menu and settings. If the server can't be reached, this device keeps using its last copy. */
export async function refreshConfig() {
  if (!API_ON) return
  const { config, at, by, now } = await getPosConfig()
  checkClock(now)
  keepConfig({ config, at, by })
}

export async function saveConfig(config: PosConfig, editedFrom: string | null, email: string) {
  const clean = cleanConfig(config)
  if (typeof clean === 'string') throw new Error(clean)
  keepConfig(API_ON ? await putPosConfig(clean, editedFrom) : { config: clean, at: new Date().toISOString(), by: email })
}

/* ---------- Setting up this device ---------- */

export const getRegister = async (branch: string): Promise<number | null> =>
  (await read<Register | undefined>('meta', (s) => s.get('reg:' + branch)))?.register ?? null

const deviceId = () => write(async (meta) => {
  const row = (await ask(meta.get('device'))) as { id: string } | undefined
  const id = row?.id ?? crypto.randomUUID()
  if (!row) meta.put({ key: 'device', id })
  return id
})

/** Give this device its own bill number series at an outlet. Needs internet once; billing doesn't after that. */
export async function setUpDevice(branch: string): Promise<number> {
  const register = API_ON ? (await registerPosDevice(branch, await deviceId())).register : 1
  // Ask the browser not to clear bills when the device runs low on space.
  await navigator.storage?.persist?.().catch(() => false)
  return write(async (meta) => {
    const had = (await ask(meta.get('reg:' + branch))) as Register | undefined
    if (had) return had.register
    const row: Register = { key: 'reg:' + branch, register, seqs: {}, day: '', dayCount: 0, lastAt: '' }
    meta.put(row)
    return register
  })
}

/* ---------- Bills ---------- */

export type Sale = {
  cart: string; branch: string; type: OrderType; lines: BillItem[]; pay: Payments; given: number; by: string; config: PosConfig
  channel?: Channel; orderRef?: string
  discount?: number; discountNote?: string // off the food, paise as priced
}

/** Save a sale. Returns only after it's on the disk, so it's safe to print. The same cart always gives the same bill. */
export async function createBill(sale: Sale): Promise<LocalBill> {
  const { branch, config } = sale
  const missing = missingSetup(config, branch)
  if (missing.length) throw new Error('This outlet isn’t ready to bill: ' + missing.join(', ') + '.')
  if (state.clockWrong) throw new Error('This device’s date or time is wrong. Correct it, then try again.')
  const channel = sale.channel ?? 'counter'
  const sold = new Map(menuFor(config, branch, channel).map((i) => [i.id, i.price]))
  if (sale.lines.some((l) => sold.get(l.id) !== l.price)) throw new Error('The menu changed while this bill was open. Clear the bill and add the items again.')
  const discount = sale.discount ?? 0
  const food = sale.lines.reduce((s, l) => s + l.price * l.qty, 0)
  if (discount && discount * 10_000 > food * (config.maxDiscount ?? 0)) throw new Error(`The discount is more than the ${(config.maxDiscount ?? 0) / 100}% allowed.`)
  if (channel !== 'counter' && !sale.orderRef?.trim()) throw new Error(`Enter the ${CHANNEL_NAME[channel]} order number.`)

  const saved = await write(async (meta, bills) => {
    const already = (await ask(bills.index('cart').get(sale.cart))) as LocalBill | undefined
    if (already) return already
    const reg = (await ask(meta.get('reg:' + branch))) as Register | undefined
    if (!reg) throw new Error('This device isn’t set up for billing at this outlet yet.')
    const shift = ((await ask(meta.getAll(SHIFTS()))) as LocalShift[]).find((x) => x.branch === branch && !x.closedAt)
    if (!shift) throw new Error('Start your shift before billing.')
    if (shift.by !== sale.by) throw new Error(`${shift.by}’s shift is still open on this device. It must be closed before you bill.`)

    // Time never goes backwards between bills. A small clock change is absorbed; a big one stops billing.
    const now = new Date().toISOString()
    if (reg.lastAt && Date.now() < new Date(reg.lastAt).getTime() - MAX_CLOCK_DRIFT) {
      throw new Error('This device’s date or time is earlier than its last bill. Correct it, then try again.')
    }
    const at = now > reg.lastAt ? now : reg.lastAt
    const date = indiaDate(at)
    const fy = fyOf(date)
    const seq = (reg.seqs[fy] ?? 0) + 1
    const dayCount = reg.day === date ? reg.dayCount + 1 : 1
    const o = config.outlets[branch]
    const bill = cleanBill({
      no: billNo(branch, reg.register, date, seq), cart: sale.cart, branch, register: reg.register, token: `${reg.register}-${dayCount}`,
      date, at, by: sale.by, shift: shift.id, type: sale.type, channel, orderRef: sale.orderRef ?? '', discountNote: sale.discountNote ?? '',
      lines: sale.lines, gstMode: config.gstMode, gstRate: config.gstRate, rounded: config.roundOff,
      totals: totalsFor(sale.lines, config.gstMode!, config.gstRate!, config.roundOff, sale.type === 'takeaway', discount), pay: sale.pay, given: sale.given,
      seller: { business: config.business, gstin: config.gstin, address: o.address, phone: o.phone, fssai: o.fssai, sac: config.sac, footer: config.footer },
    } satisfies Record<keyof PosBill, unknown>)
    if (typeof bill === 'string') throw new Error(bill)

    const row: LocalBill = { no: bill.no, cart: bill.cart, branch, date, bill, pending: 1, sent: false }
    bills.add(row)
    meta.put({ ...reg, seqs: { ...reg.seqs, [fy]: seq }, day: date, dayCount, lastAt: at } satisfies Register)
    return row
  })
  void countPending().catch(() => {})
  void syncPos()
  return saved
}

/** Bills made on this device, newest first. */
export async function billsOn(branch: string, date: string): Promise<LocalBill[]> {
  const list = await read<LocalBill[]>('bills', (s) => s.index('day').getAll([branch, date]))
  return list.sort((a, b) => b.no.localeCompare(a.no))
}

/** Cancel a bill on the day it was made. The bill and its number are kept. */
export async function cancelBill(no: string, reason: string, by: string) {
  const why = reason.trim().slice(0, 200)
  if (!why) throw new Error('Enter a reason.')
  if (state.clockWrong) throw new Error('This device’s date or time is wrong. Correct it, then try again.')
  await write(async (_meta, bills) => {
    const row = (await ask(bills.get(no))) as LocalBill | undefined
    if (!row) throw new Error('That bill isn’t on this device.')
    if (row.cancel) return
    const now = new Date().toISOString()
    const at = now > row.bill.at ? now : row.bill.at
    if (indiaDate(at) !== row.date) throw new Error('A bill can only be cancelled on the day it was made.')
    bills.put({ ...row, pending: 1, cancel: { reason: why, at, by, sent: false } } satisfies LocalBill)
  })
  void countPending().catch(() => {})
  void syncPos()
}

/* ---------- Cashier shifts ---------- */

// Each cashier bills in their own shift on a device, and closes it by typing the cash counted in the drawer (blind).
// Shifts live in this device's database with the bills, so they start and close without internet, then are sent.
export type LocalShift = PosShift & { key: string; sent: boolean; error?: string }
const SHIFTS = () => IDBKeyRange.bound('shift:', 'shift:\uffff') // made when needed: tests load this file outside a browser

/** This device's shifts at an outlet, oldest first. */
export async function shiftsHere(branch: string): Promise<LocalShift[]> {
  const list = await read<LocalShift[]>('meta', (s) => s.getAll(SHIFTS()))
  return list.filter((x) => x.branch === branch).sort((a, b) => a.openedAt.localeCompare(b.openedAt))
}
/** The shift open on this device at this outlet, whoever started it. */
export const openShiftHere = async (branch: string) => (await shiftsHere(branch)).find((x) => !x.closedAt) ?? null
/** The day's first shift on a device counts the cash it starts with; later shifts carry on from the last count. */
export const firstShiftToday = async (branch: string) => !(await shiftsHere(branch)).some((x) => x.date === indiaDate(new Date()))

/** Start a shift. opening: paise counted in the drawer, needed for the day's first shift only. */
export async function startShift(branch: string, by: string, opening: number | null): Promise<LocalShift> {
  if (state.clockWrong) throw new Error('This device’s date or time is wrong. Correct it, then try again.')
  const saved = await write(async (meta) => {
    const reg = (await ask(meta.get('reg:' + branch))) as Register | undefined
    if (!reg) throw new Error('This device isn’t set up for billing at this outlet yet.')
    const list = ((await ask(meta.getAll(SHIFTS()))) as LocalShift[]).filter((x) => x.branch === branch)
    const open = list.find((x) => !x.closedAt)
    if (open) throw new Error(open.by === by ? 'Your shift is already open.' : `${open.by}’s shift is still open on this device. It must be closed first.`)
    const at = new Date().toISOString()
    const first = !list.some((x) => x.date === indiaDate(at))
    if (first && opening === null) throw new Error('Count the cash in the drawer and enter it to start the day.')
    const shift = cleanShift({ id: crypto.randomUUID(), branch, register: reg.register, date: indiaDate(at), openedAt: at, by, opening: first ? opening : null, closedAt: null, closedBy: null, counted: null, note: '' })
    if (typeof shift === 'string') throw new Error(shift)
    const row: LocalShift = { ...shift, key: 'shift:' + shift.id, sent: false }
    meta.put(row)
    return row
  })
  void countPending().catch(() => {})
  void syncPos()
  return saved
}

/** Close a shift with the cash counted in the drawer (paise). by: the cashier, or a manager closing it for them. */
export async function closeShift(id: string, counted: number, by: string, note: string): Promise<void> {
  if (state.clockWrong) throw new Error('This device’s date or time is wrong. Correct it, then try again.')
  await write(async (meta) => {
    const row = (await ask(meta.get('shift:' + id))) as LocalShift | undefined
    if (!row) throw new Error('That shift isn’t on this device.')
    if (row.closedAt) throw new Error('This shift is already closed.')
    const now = new Date().toISOString()
    const shift = cleanShift({ ...row, closedAt: now > row.openedAt ? now : row.openedAt, closedBy: by, counted, note })
    if (typeof shift === 'string') throw new Error(shift)
    meta.put({ ...shift, key: row.key, sent: false } satisfies LocalShift)
  })
  void countPending().catch(() => {})
  void syncPos()
}

/** Send shifts not yet on the server. A shift changed while it was being sent is sent again next time. */
async function sendShifts(me: { email: string; outlet: string | null }) {
  const waiting = (await read<LocalShift[]>('meta', (s) => s.getAll(SHIFTS()))).filter((x) => !x.sent && (!me.outlet || x.branch === me.outlet))
  if (!waiting.length) return
  const device = await deviceId()
  for (let i = 0; i < waiting.length; i += BATCH) {
    if (login !== me) return
    const part = waiting.slice(i, i + BATCH)
    const reply = await sendPosShifts(device, part.map(({ key: _k, sent: _s, error: _e, ...shift }) => shift))
    checkClock(reply.now)
    await write(async (meta) => {
      for (const x of part) {
        const row = (await ask(meta.get(x.key))) as LocalShift | undefined
        if (!row || row.closedAt !== x.closedAt) continue
        const error = reply.results.find((r) => r.id === x.id)?.error
        const next: LocalShift = { ...row, sent: !error }
        if (error) next.error = error
        else delete next.error
        meta.put(next)
      }
    })
  }
}

/** Shifts that started in these dates, with each one's POS takings for managers. Without a server (demo), from this device. */
export async function shiftsBetween(from: string, to: string): Promise<PosShiftRow[]> {
  if (API_ON) return getPosShifts(from, to)
  const shifts = (await read<LocalShift[]>('meta', (s) => s.getAll(SHIFTS()))).filter((x) => x.date >= from && x.date <= to)
  const bills = await read<LocalBill[]>('bills', (s) => s.getAll())
  return shifts.sort((a, b) => a.openedAt.localeCompare(b.openedAt)).map(({ key: _k, sent: _s, error: _e, ...x }) => {
    const mine = bills.filter((b) => b.bill.shift === x.id)
    const live = mine.filter((b) => !b.cancel)
    const add = (f: (b: LocalBill) => number) => live.reduce((t, b) => t + f(b), 0)
    return { ...x, sums: { bills: live.length, cancelled: mine.length - live.length, total: add((b) => b.bill.totals.total), cash: add((b) => b.bill.pay.cash), upi: add((b) => b.bill.pay.upi), card: add((b) => b.bill.pay.card) } }
  })
}

/* ---------- Sending to the server ---------- */

let login: { email: string; outlet: string | null } | null = null
let sending = false
let again = false
const BATCH = 8 // a bill and its cancellation count separately; the server takes 16
const KEEP_DAYS = 60

/** Send everything waiting. Safe to call at any time: a bill sent twice is saved once. */
export async function syncPos(): Promise<void> {
  if (!API_ON || !login) return
  if (sending) { again = true; return }
  sending = true
  const me = login
  try {
    await sendShifts(me)
    const list = (await read<LocalBill[]>('bills', (s) => s.index('pending').getAll(1))).filter((b) => !me.outlet || b.branch === me.outlet)
    const toSend = list.filter((b) => !b.sent || (b.cancel && !b.cancel.sent && b.cancel.by === me.email))
    const device = toSend.length ? await deviceId() : ''
    for (let i = 0; i < toSend.length; i += BATCH) {
      if (login !== me) break // someone else signed in
      const part = toSend.slice(i, i + BATCH)
      const cancels: PosCancel[] = part.flatMap((b) => (b.cancel && !b.cancel.sent && b.cancel.by === me.email
        ? [{ no: b.no, branch: b.branch, reason: b.cancel.reason, at: b.cancel.at, by: b.cancel.by }] : []))
      const reply = await sendPosBills(device, part.filter((b) => !b.sent).map((b) => b.bill), cancels)
      checkClock(reply.now)
      await write(async (_meta, bills) => {
        for (const b of part) {
          const row = (await ask(bills.get(b.no))) as LocalBill | undefined // it may have been cancelled meanwhile
          if (!row) continue
          const mine = reply.results.filter((r) => r.no === b.no)
          const sent = row.sent || mine.some((r) => r.what === 'bill' && !r.error)
          const cancel = row.cancel && { ...row.cancel, sent: row.cancel.sent || mine.some((r) => r.what === 'cancel' && !r.error) }
          const next: LocalBill = { ...row, sent, cancel, pending: sent && (!cancel || cancel.sent) ? 0 : 1 }
          const error = mine.find((r) => r.error)?.error
          if (error) next.error = error
          else delete next.error
          bills.put(next)
        }
      })
    }
    // Older bills are safe on the server, so this device doesn't keep them for ever. Anything unsent always stays.
    const oldest = indiaDate(new Date(Date.now() - KEEP_DAYS * 86_400_000))
    await write(async (_meta, bills) => {
      const done = (await ask(bills.index('pending').getAll(0))) as LocalBill[]
      for (const b of done) if (b.date < oldest) bills.delete(b.no)
    })
    await write(async (meta) => {
      for (const x of (await ask(meta.getAll(SHIFTS()))) as LocalShift[]) if (x.sent && x.closedAt && x.date < oldest) meta.delete(x.key)
    })
    set({ sendError: null })
  } catch (e) {
    set({ sendError: e instanceof Error ? e.message : String(e) })
  } finally {
    sending = false
    await countPending().catch(() => {})
    if (again) { again = false; void syncPos() }
  }
}

/** Keeps sending bills and loading menu changes on every page, not just the POS. */
export function usePosSync(email: string | null, outlet: string | null, on: boolean) {
  useEffect(() => {
    if (!API_ON || !email || !on) return
    login = { email, outlet }
    const me = login
    let checked = 0
    // Waiting bills are tried every 30 seconds (no request is made when there are none). The menu is checked every
    // 5 minutes, or sooner while it hasn't loaded or the clock is wrong.
    const run = () => {
      void syncPos()
      if (state.loaded && !state.clockWrong && Date.now() - checked < 5 * 60_000) return
      checked = Date.now()
      refreshConfig().catch(() => { checked = 0 /* keep this device's copy and try again next time */ })
    }
    const onOnline = () => { checked = 0; run() }
    void countPending().catch(() => {})
    run()
    const timer = setInterval(run, 30_000)
    window.addEventListener('online', onOnline)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', onOnline)
      if (login === me) login = null
    }
  }, [email, outlet, on])
}

/* ---------- Totals ---------- */

/** Totals from the server. Without a server (demo), from the bills on this device. */
export async function salesTotals(from: string, to: string, outlet: string | null): Promise<PosDay[]> {
  if (API_ON) return getPosSummary(from, to)
  const days = new Map<string, PosDay>()
  for (const { bill, cancel } of await read<LocalBill[]>('bills', (s) => s.getAll())) {
    if (bill.date < from || bill.date > to || (outlet && bill.branch !== outlet)) continue
    const key = bill.branch + bill.date
    const d = days.get(key) ?? { branch: bill.branch, date: bill.date, source: 'own', bills: 0, cancelled: 0, taxable: 0, container: 0, discount: 0, tax: 0, roundOff: 0, total: 0, cash: 0, upi: 0, card: 0, swiggy: 0, zomato: 0, rapido: 0 }
    days.set(key, d)
    if (cancel) { d.cancelled++; continue }
    d.bills++
    d.taxable += bill.totals.taxable; d.container = (d.container ?? 0) + (bill.totals.container ?? 0); d.discount = (d.discount ?? 0) + (bill.totals.discountExcl ?? 0)
    d.tax += bill.totals.cgst + bill.totals.sgst; d.roundOff += bill.totals.roundOff; d.total += bill.totals.total
    d.cash += bill.pay.cash; d.upi += bill.pay.upi; d.card += bill.pay.card
    const ch = bill.channel ?? 'counter'
    if (ch !== 'counter') d[ch] = (d[ch] ?? 0) + bill.totals.total
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || a.branch.localeCompare(b.branch))
}

/** Bills on this device in a period (demo: there is no server to ask). */
async function localBills(from: string, to: string, outlet: string | null) {
  return (await read<LocalBill[]>('bills', (s) => s.getAll())).filter(({ bill }) => bill.date >= from && bill.date <= to && (!outlet || bill.branch === outlet))
}

/** Each menu item's sales (phase 5). From the server; without one (demo), from the bills on this device. */
export async function itemSales(from: string, to: string, outlet: string | null): Promise<PosItemSale[]> {
  if (API_ON) return getPosItems(from, to)
  const m = new Map<string, PosItemSale>()
  for (const { bill, cancel } of await localBills(from, to, outlet)) {
    if (cancel) continue
    for (const l of bill.lines) {
      const ch = bill.channel ?? 'counter', k = [bill.branch, ch, l.id, l.name].join('|')
      const r = m.get(k) ?? { branch: bill.branch, channel: ch, id: l.id, name: l.name, qty: 0, value: 0 }
      r.qty += l.qty; r.value += l.qty * l.price
      m.set(k, r)
    }
  }
  return [...m.values()]
}

/** GSTR-1 figures from the POS bills (phase 6). From the server; without one (demo), from the bills on this device. */
export async function gstr1Figures(from: string, to: string, outlet: string | null): Promise<PosGstr1> {
  if (API_ON) return getPosGstr1(from, to)
  const rates = new Map<string, PosGstr1['rates'][number]>(), series = new Map<string, PosGstr1['series'][number]>()
  for (const { bill, cancel } of await localBills(from, to, outlet)) {
    const sk = bill.branch + '|' + bill.no.slice(0, 9)
    const s = series.get(sk) ?? { branch: bill.branch, series: bill.no.slice(0, 9), first: bill.no, last: bill.no, issued: 0, cancelled: 0 }
    s.issued++; if (cancel) s.cancelled++
    if (bill.no < s.first) s.first = bill.no
    if (bill.no > s.last) s.last = bill.no
    series.set(sk, s)
    const ch = bill.channel ?? 'counter', rk = bill.gstRate + '|' + ch
    const r = rates.get(rk) ?? { rate: bill.gstRate, channel: ch, bills: 0, taxable: 0, tax: 0, total: 0 }
    rates.set(rk, r)
    if (cancel) continue
    r.bills++; r.taxable += bill.totals.taxable; r.tax += bill.totals.cgst + bill.totals.sgst; r.total += bill.totals.total
  }
  return { rates: [...rates.values()], series: [...series.values()].sort((a, b) => a.series.localeCompare(b.series)) }
}
