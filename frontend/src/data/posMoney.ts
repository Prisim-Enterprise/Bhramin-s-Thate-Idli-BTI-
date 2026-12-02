import type { PosDay } from '../lib/api'

// Phase 3 of the POS → accounting plan, kept free of stores so it can be tested on its own.
export type PosRule = 'pos-only' | 'pos-and-petpooja' | 'petpooja' // where an outlet's sales come from (POS Setup)
const rupees = (paise: number) => Math.round(paise) / 100

// For each outlet-day: the POS cash against the cash the Imprest Book shows as received (bill total less Mobikwik,
// Swiggy, Zomato and Rapido), the cash in hand each gives at the close, and POS UPI and card against the Mobikwik report.
// Cash is compared only at POS-only outlets: where Petpooja also bills, its Imprest cash is for Petpooja's bills alone.
export const MONEY_TOL = 1 // rupees

export type MoneyCheck = {
  cash: { pos: number | null; imprest: number | null; diff: number | null; status: 'agrees' | 'short' | 'excess' | 'not compared' | 'no imprest' | 'no pos' }
  inHand: { pos: number | null; imprest: number | null } // cash in hand at the close, by the POS and by the Imprest Book
  upi: { pos: number | null; report: number | null; diff: number | null }
  card: { pos: number | null; report: number | null; diff: number | null }
  missing: 'imprest' | 'pos' | null // a POS-only outlet-day with POS bills but no Imprest Book, or the other way round
  problems: number
}

const r2m = (n: number) => Math.round(n * 100) / 100
type EntryLike = { opening: number; sales: number; cgst: number; sgst: number; container: number; roundOff: number; discount: number; mobikwik: number; swiggy: number; zomato: number; rapido: number; payouts: { amount: number }[] }
type SplitLike = { upi: number; card: number; report?: number }

export function moneyCheck(d: PosDay | null, e: EntryLike | null, split: SplitLike | null, rule: PosRule): MoneyCheck {
  const posCash = d ? rupees(d.cash) : null
  const received = e ? r2m(e.sales + e.cgst + e.sgst + e.container + e.roundOff - e.discount - (e.mobikwik + e.swiggy + e.zomato + e.rapido)) : null
  const out = e ? r2m(e.payouts.reduce((t, p) => t + p.amount, 0)) : 0
  const compare = rule === 'pos-only'
  let status: MoneyCheck['cash']['status'], diff: number | null = null
  if (!compare) status = 'not compared'
  else if (posCash == null) status = 'no pos'
  else if (received == null) status = 'no imprest'
  else {
    diff = r2m(received - posCash) // less cash in the Imprest Book than the POS took = short
    status = Math.abs(diff) <= MONEY_TOL ? 'agrees' : diff < 0 ? 'short' : 'excess'
  }
  const inHand = {
    pos: compare && e && posCash != null ? r2m(e.opening + posCash - out) : null,
    imprest: e && received != null ? r2m(e.opening + received - out) : null,
  }
  const rep = split && split.report != null ? split : null
  const pair = (pos: number | null, report: number | null) => ({ pos, report, diff: pos == null || report == null ? null : r2m(report - pos) })
  const upi = pair(d ? rupees(d.upi) : null, rep ? rep.upi : null)
  const card = pair(d ? rupees(d.card) : null, rep ? rep.card : null)
  const missing = !compare ? null : d && d.bills && !e ? 'imprest' : e && (!d || !d.bills) ? 'pos' : null
  const off = (x: number | null) => (x != null && Math.abs(x) > MONEY_TOL ? 1 : 0)
  return { cash: { pos: posCash, imprest: received, diff, status }, inHand, upi, card, missing, problems: off(diff) + off(upi.diff) + off(card.diff) + (missing ? 1 : 0) }
}
