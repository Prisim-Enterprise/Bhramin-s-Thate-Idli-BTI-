import { useEffect } from 'react'
import { imprestLedger } from './books'
import { branchName } from './mock'
import { addManualVoucher, deleteManualVoucher, manualVouchersNow, updateManualVoucher, type ManualVoucher, type VoucherLine } from './ledgerStore'
import { DEFAULT_GST_RATE, type PosConfig } from './posRules'
import { salesTotals } from './posStore'
import type { PosDay } from '../lib/api'

// POS sales into the books (phase 1 and 2 of the POS → accounting plan).
//
// Phase 1: each outlet's POS day (bills from this app's POS, cancelled bills left out) is posted as one sales Journal,
// the same shape as the Imprest Book's sale entry, and posted again by itself when late bills sync or a bill is cancelled:
//     Dr  <Outlet> - Imprest          cash
//     Dr  Mobikwik - <Outlet>         UPI + card (Mobikwik takes the counter's UPI and card payments)
//     Dr  Swiggy / Zomato - <Outlet>, Rapido   app orders (phase 4): the app collected the money and owes it to us
//     Dr  Discount Allowed            discounts given on bills, without GST (phase 4)
//     Cr  Sales - <Outlet>            food before discounts, without GST
//     Cr  Container Charges           parcel containers on takeaway bills, without GST
//     Cr  Output CGST @ 2.5%          half the GST
//     Cr  Output SGST @ 2.5%          the other half
//     Cr/Dr Round Off                 bills rounded to the rupee
//
// Phase 2, one source of sales per outlet (from POS Setup):
//  - POS only: the POS gives the sales. That day's Imprest Book still posts its payments (expenses) but not its sale
//    entry, so the same sales are never counted twice; its sales are kept as a check against the POS.
//  - POS + Petpooja: both are posted. The POS has the counter bills, the Imprest Book (Petpooja → Tally) the rest.
//  - Petpooja only: as before, the Imprest Book alone.

export const posVoucherId = (branch: string, date: string) => `pos-${branch}-${date}`
const rupees = (paise: number) => Math.round(paise) / 100

import type { PosRule } from './posMoney'
export type { PosRule }
export function posRuleOf(config: PosConfig | null, branch: string): PosRule {
  const o = config?.outlets?.[branch]
  if (!o?.own) return 'petpooja'
  return o.petpooja ? 'pos-and-petpooja' : 'pos-only'
}

/** The sales Journal lines for one outlet's POS day, in rupees. Debits equal credits to the paisa. */
export function posDayLines(d: PosDay, gstRate: number): { lines: VoucherLine[]; balanced: boolean } {
  const b = branchName(d.branch)
  const half = Math.round(d.tax / 2)
  const pct = gstRate / 200 // hundredths of a percent, CGST + SGST together -> each half in %
  const lines: VoucherLine[] = [
    { ledger: imprestLedger(d.branch), dr: rupees(d.cash), cr: 0 },
    { ledger: `Mobikwik - ${b}`, dr: rupees(d.upi + d.card), cr: 0 },
    { ledger: `Swiggy - ${b}`, dr: rupees(d.swiggy ?? 0), cr: 0 }, // the same ledgers the Imprest Book posts to
    { ledger: `Zomato - ${b}`, dr: rupees(d.zomato ?? 0), cr: 0 },
    { ledger: 'Rapido', dr: rupees(d.rapido ?? 0), cr: 0 },
    { ledger: 'Discount Allowed', dr: rupees(d.discount ?? 0), cr: 0 },
    { ledger: `Sales - ${b}`, dr: 0, cr: rupees(d.taxable - (d.container ?? 0) + (d.discount ?? 0)) },
    { ledger: 'Container Charges', dr: 0, cr: rupees(d.container ?? 0) }, // parcel containers on takeaway bills, before GST
    { ledger: `Output CGST @ ${pct}%`, dr: 0, cr: rupees(half) },
    { ledger: `Output SGST @ ${pct}%`, dr: 0, cr: rupees(d.tax - half) },
    d.roundOff >= 0 ? { ledger: 'Round Off', dr: 0, cr: rupees(d.roundOff) } : { ledger: 'Round Off', dr: rupees(-d.roundOff), cr: 0 },
  ].filter((l) => l.dr || l.cr)
  // Payments taken must equal the bill totals; anything else is a bill paid short or over, shown for a check.
  const paid = d.cash + d.upi + d.card + (d.swiggy ?? 0) + (d.zomato ?? 0) + (d.rapido ?? 0), billed = d.taxable + d.tax + d.roundOff
  return { lines, balanced: paid === billed }
}

export type PosSyncResult = { posted: number; updated: number; removed: number; unbalanced: string[] }

/** Make the books follow the POS: post, re-post or take out each outlet-day's POS Journal. */
export function syncPosBooks(days: PosDay[], config: PosConfig | null, by: string, from: string, to: string): PosSyncResult {
  const out: PosSyncResult = { posted: 0, updated: 0, removed: 0, unbalanced: [] }
  const rate = config?.gstRate ?? DEFAULT_GST_RATE
  const now = new Date().toISOString()
  const seen = new Set<string>()
  for (const d of days) {
    if (d.source !== 'own' || !d.bills) continue
    const id = posVoucherId(d.branch, d.date)
    seen.add(id)
    const { lines, balanced } = posDayLines(d, rate)
    if (!balanced) { out.unbalanced.push(`${branchName(d.branch)} ${d.date}`); continue }
    const rule = posRuleOf(config, d.branch)
    const had = manualVouchersNow().find((v) => v.id === id)
    const v: ManualVoucher = {
      id, type: 'Journal', date: d.date, branch: d.branch, amount: rupees(d.total), lines,
      drLedger: imprestLedger(d.branch), crLedger: `Sales - ${branchName(d.branch)}`,
      narration: `POS sales, ${branchName(d.branch)}, ${d.date}: ${d.bills} bill(s)${d.cancelled ? `, ${d.cancelled} cancelled (left out)` : ''}. Cash ₹${rupees(d.cash)}, UPI ₹${rupees(d.upi)}, card ₹${rupees(d.card)}${(['swiggy', 'zomato', 'rapido'] as const).map((a) => d[a] ? `, ${a[0].toUpperCase() + a.slice(1)} ₹${rupees(d[a]!)}` : '').join('')}${d.discount ? `; discounts ₹${rupees(d.discount)} (excl. GST)` : ''}.`,
      pos: { bills: d.bills, cancelled: d.cancelled, total: rupees(d.total), posOnly: rule === 'pos-only' },
      addedBy: had?.addedBy ?? by, addedAt: had?.addedAt ?? now, ...(had ? { updatedBy: by, updatedAt: now } : {}),
    }
    if (had && JSON.stringify(had.lines) === JSON.stringify(v.lines) && JSON.stringify(had.pos) === JSON.stringify(v.pos)) continue
    if (had) { updateManualVoucher(v); out.updated++ } else { addManualVoucher(v); out.posted++ }
  }
  // A day whose bills were all cancelled (or moved) no longer has sales: its Journal comes out.
  for (const v of manualVouchersNow()) {
    if (v.pos && v.date >= from && v.date <= to && !seen.has(v.id)) { deleteManualVoucher(v.id); out.removed++ }
  }
  return out
}

/** Read the POS totals for a period and bring the books up to date. */
export async function postPosPeriod(from: string, to: string, config: PosConfig | null, by: string) {
  const days = await salesTotals(from, to, null)
  return { days, result: syncPosBooks(days, config, by, from, to) }
}

const addDaysIso = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)

/** Keeps the books following the POS while an accounts login has the dashboard open: now, then every 5 minutes. */
export function usePosBooksSync(on: boolean, config: PosConfig | null, by: string | null) {
  useEffect(() => {
    if (!on || !by) return
    let stop = false
    const run = async () => {
      const to = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
      try { if (!stop) await postPosPeriod(addDaysIso(to, -45), to, config, by) } catch { /* the server can't be reached: tried again later */ }
    }
    void run()
    const t = setInterval(run, 5 * 60_000)
    return () => { stop = true; clearInterval(t) }
  }, [on, config, by])
}

// Phase 3 (match the money) lives in posMoney.ts, with no store imports, so it can be tested on its own.
export { moneyCheck, MONEY_TOL, type MoneyCheck } from './posMoney'
