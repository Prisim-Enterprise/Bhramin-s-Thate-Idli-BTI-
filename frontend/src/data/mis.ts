import { useEffect, useSyncExternalStore } from 'react'
import { API_ON, getMisLayout, putMisLayout } from '../lib/api'
import { billTotal, inMonth, type DayEntry } from './entries'
import { ledgerKey } from './ledgerStore'
import { moneyLines, voucherIncome, type Data, type MoneyLine, type Scope } from './analytics'

// MIS-format Profit & Loss, the way management reads it:
//   Sales (Dine-in: cash + UPI · Online: Swiggy, Zomato, others)
//   − Food cost (ingredients + transport inward)            = Gross margin
//   − Monthly fixed expenses: salary · bonus · rent · remuneration (each on its own line) · other fixed
//   − Monthly variable expenses: electricity (current bill) · water bill · other variable (conveyance, gas, repairs …)
//   = Net profit

export type Head = 'food' | 'salary' | 'bonus' | 'rent' | 'remuneration' | 'fixed' | 'electricity' | 'water' | 'variable'
export const HEADS: Record<Head, { label: string; section: 'food' | 'fixed' | 'variable' }> = {
  food: { label: 'Food cost', section: 'food' },
  salary: { label: 'Salary', section: 'fixed' },
  bonus: { label: 'Bonus', section: 'fixed' },
  rent: { label: 'Rent', section: 'fixed' },
  remuneration: { label: 'Remuneration', section: 'fixed' },
  fixed: { label: 'Other fixed', section: 'fixed' },
  electricity: { label: 'Electricity (current bill)', section: 'variable' },
  water: { label: 'Water bill', section: 'variable' },
  variable: { label: 'Other variable', section: 'variable' },
}
/** The heads shown on their own line every month, even when nothing was spent. */
export const FIXED_HEADS: Head[] = ['salary', 'bonus', 'rent', 'remuneration', 'fixed']
export const VARIABLE_HEADS: Head[] = ['electricity', 'water', 'variable']

/** Where a ledger goes when no one has chosen: by its name and the kind of payment. */
export function defaultHead(l: Pick<MoneyLine, 'ledger' | 'type'>): Head {
  const n = l.ledger.toLowerCase()
  if (/freight|hamali|transport inward|cartage|loading|unloading/.test(n)) return 'food'
  if (l.type === 'purchase') return 'food'
  if (/\brent\b/.test(n)) return 'rent'
  if (/bonus|incentive|ex.?gratia/.test(n)) return 'bonus'
  if (/remunerat|honorar|partner.?s? (salary|drawings)|director.?s? (salary|fee)/.test(n)) return 'remuneration'
  // Staff food and welfare are running costs, not pay.
  if (/lunch|meal|food|tea|snack|welfare/.test(n)) return 'variable'
  if (l.type === 'salary' || /salar|wages|staff|\bpf\b|\besi\b/.test(n)) return 'salary'
  if (/electric|power|bescom|current bill|\beb\b/.test(n)) return 'electricity'
  if (/\bwater\b|tanker|bwssb/.test(n)) return 'water'
  return 'variable'
}

/* ---------- The admin's choices, saved on the server (shared by every login) ---------- */

let layout: Record<string, Head> = (() => { try { return JSON.parse(localStorage.getItem('prisim.misLayout') ?? '{}') } catch { return {} } })()
const listeners = new Set<() => void>()
const emit = () => { try { localStorage.setItem('prisim.misLayout', JSON.stringify(layout)) } catch { /* ignore */ } listeners.forEach((l) => l()) }

export function useMisLayout() {
  useEffect(() => {
    if (!API_ON) return
    getMisLayout().then((r) => { layout = r.map as Record<string, Head>; emit() }).catch(() => { /* keep the copy in this browser */ })
  }, [])
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => layout)
}

export async function saveMisLayout(next: Record<string, Head>) {
  if (API_ON) next = (await putMisLayout(next)).map as Record<string, Head>
  layout = next
  emit()
}

/** A head saved under the earlier layout ("Salaries", "Electricity / Water"): read as the matching new head. */
function current(h: string | undefined, l: Pick<MoneyLine, 'ledger' | 'type'>): Head | undefined {
  if (!h) return undefined
  if (h === 'salaries') { const d = defaultHead(l); return d === 'bonus' || d === 'remuneration' ? d : 'salary' }
  if (h === 'utilities') { const d = defaultHead(l); return d === 'water' ? 'water' : 'electricity' }
  return h in HEADS ? (h as Head) : undefined
}
export const headOf = (l: Pick<MoneyLine, 'ledger' | 'type'>, map: Record<string, Head>): Head => current(map[ledgerKey(l.ledger)], l) ?? defaultHead(l)

/* ---------- The numbers ---------- */

const r2 = (n: number) => Math.round(n * 100) / 100
const group = (lines: MoneyLine[]) => {
  const m = new Map<string, number>()
  for (const l of lines) m.set(l.ledger, r2((m.get(l.ledger) ?? 0) + l.amount))
  return [...m].map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v)
}

/** Food sales split into dine-in (cash, UPI) and online (apps), in proportion to how each day was paid. */
function salesSplit(entries: DayEntry[]) {
  let dineIn = 0
  let online = 0
  for (const e of entries) {
    const billed = billTotal(e)
    const apps = e.swiggy + e.zomato + e.rapido
    const share = billed > 0 ? Math.min(1, apps / billed) : 0
    online += e.sales * share
    dineIn += e.sales * (1 - share)
  }
  return { dineIn: r2(dineIn), online: r2(online) }
}

export function misPnl(d: Data, s: Scope, map: Record<string, Head>) {
  const entries = inMonth(d.entries, s.month).filter((e) => !s.branch || e.branch === s.branch)
  const lines = moneyLines(d, s)
  const split = salesSplit(entries)
  const sum = (f: (e: DayEntry) => number) => r2(entries.reduce((t, e) => t + f(e), 0))
  const container = sum((e) => e.container)
  const roundOff = sum((e) => e.roundOff)
  const discount = sum((e) => e.discount)
  // Sales vouchers and Credit Notes entered in the Gateway, beside the Imprest Book.
  const voucherSales = r2(voucherIncome(d, s, 'sales').reduce((t, l) => t + l.v, 0))
  const sales = r2(split.dineIn + split.online + container + roundOff - discount + voucherSales)

  const by = (h: Head) => lines.filter((l) => headOf(l, map) === h)
  const total = (ls: MoneyLine[]) => r2(ls.reduce((t, l) => t + l.amount, 0))
  const foodLines = by('food')
  const food = total(foodLines)
  const gross = r2(sales - food)
  const fixedHeads = FIXED_HEADS.map((h) => ({ h, items: group(by(h)), v: total(by(h)) }))
  const fixed = r2(fixedHeads.reduce((t, x) => t + x.v, 0))
  const variableHeads = VARIABLE_HEADS.map((h) => ({ h, items: group(by(h)), v: total(by(h)) }))
  const variable = r2(variableHeads.reduce((t, x) => t + x.v, 0))
  const variableItems = group(VARIABLE_HEADS.flatMap(by))
  // Income posted by voucher in Account Books (round off on bills, interest, scrap sales …).
  const other = voucherIncome(d, s)
  const otherIncome = r2(other.reduce((t, l) => t + l.v, 0))
  const net = r2(gross - fixed - variable + otherIncome)
  return {
    days: new Set(entries.map((e) => e.date)).size,
    dineIn: split.dineIn, online: split.online, container, roundOff, discount, voucherSales, sales,
    foodItems: group(foodLines), food, gross, fixedHeads, fixed, variableHeads, variableItems, variable, otherIncome, net,
    lines,
  }
}
export type Mis = ReturnType<typeof misPnl>
