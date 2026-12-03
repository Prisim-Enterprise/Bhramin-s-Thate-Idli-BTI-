import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { PosDay } from '../lib/api'
import { useEntries, type DayEntry } from './entries'
import { posRuleOf, posVoucherId } from './posBooks'
import { salesTotals, usePos } from './posStore'
import type { PosConfig } from './posRules'

// POS sales for the reports: each outlet's POS day (this app's bills, cancelled ones left out), read straight from the
// POS, so every login sees its sales whether or not the day has been posted to the books yet.
// The reports take them as sales lines beside the Imprest Book (see withPos), so P&L, Sales, Food Cost, Expenses,
// MIS and the dashboards all count POS bills the same way.

const BACK_DAYS = 400 // about 13 months, enough for this year's and last year's reports
const REFRESH = 60_000

let days: PosDay[] = []
let loading: Promise<void> | null = null
let lastAt = 0
const listeners = new Set<() => void>()

const isoDay = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10) // India time

/** Read the POS day totals again (now, or when the last read is older than a minute). */
export function refreshPosDays(force = false): Promise<void> {
  if (loading) return loading
  if (!force && Date.now() - lastAt < REFRESH) return Promise.resolve()
  loading = salesTotals(isoDay(Date.now() - BACK_DAYS * 86_400_000), isoDay(Date.now()), null)
    .then((r) => { days = r.filter((x) => x.source === 'own' && x.bills > 0) })
    .catch(() => { /* no access to sales, or offline: keep what we had */ })
    .finally(() => { lastAt = Date.now(); loading = null; listeners.forEach((l) => l()) })
  return loading
}

/** POS days for the reports; refreshed every minute while a report is open. */
export function usePosDays(): PosDay[] {
  const v = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => days)
  useEffect(() => {
    void refreshPosDays(true)
    const t = setInterval(() => void refreshPosDays(), REFRESH)
    return () => clearInterval(t)
  }, [])
  return v
}

const r2 = (n: number) => Math.round(n) / 100 // paise -> rupees

/** One POS outlet-day as a sales line, in the Imprest Book's shape (food before discounts, without GST). */
export function posEntry(x: PosDay): DayEntry {
  const half = Math.round(x.tax / 2)
  return {
    id: 'pos:' + x.branch + ':' + x.date, branch: x.branch, date: x.date, source: 'pos', opening: 0,
    sales: r2(x.taxable - (x.container ?? 0) + (x.discount ?? 0)),
    cgst: r2(half), sgst: r2(x.tax - half), container: r2(x.container ?? 0), discount: r2(x.discount ?? 0), roundOff: r2(x.roundOff),
    mobikwik: r2(x.upi + x.card), swiggy: r2(x.swiggy ?? 0), zomato: r2(x.zomato ?? 0), rapido: r2(x.rapido ?? 0), // Mobikwik takes UPI and card
    payouts: [], savedAt: '',
  }
}

const SALE_FIELDS = ['sales', 'cgst', 'sgst', 'container', 'discount', 'roundOff', 'mobikwik', 'swiggy', 'zomato', 'rapido'] as const

/**
 * Day entries plus the POS days, counted once, one line per outlet-day:
 *  - "POS only" outlet: on a day with POS bills the POS gives the sales; that day's Imprest Book keeps its payments
 *    (expenses) but its sale figures are replaced by the POS's (as the books do).
 *  - "POS + Petpooja": the POS bills are added to the Imprest Book's (the POS has the counter bills, Petpooja the rest).
 *  - No Imprest Book that day: the POS day is its own line.
 * posBills on a line says how many POS bills are in it. Also returns the ids of the POS Journals these days stand for,
 * so the reports skip those vouchers.
 */
export function withPos(entries: DayEntry[], pos: PosDay[], config: PosConfig | null): { entries: DayEntry[]; posIds: Set<string> } {
  if (!pos.length) return { entries, posIds: new Set() }
  const byDay = new Map(pos.map((x) => [x.branch + '|' + x.date, x]))
  const used = new Set<string>()
  const out = entries.map((e) => {
    const key = e.branch + '|' + e.date
    const x = byDay.get(key)
    if (!x || used.has(key)) return e
    used.add(key)
    const p = posEntry(x)
    const only = posRuleOf(config, e.branch) === 'pos-only'
    const merged: DayEntry = { ...e, posBills: x.bills }
    for (const f of SALE_FIELDS) merged[f] = only ? p[f] : Math.round((e[f] + p[f]) * 100) / 100
    return merged
  })
  for (const [key, x] of byDay) if (!used.has(key)) out.push({ ...posEntry(x), posBills: x.bills })
  return { entries: out, posIds: new Set(pos.map((x) => posVoucherId(x.branch, x.date))) }
}

/** Saved day entries with this app's POS sales folded in: what every sales figure on screen should count. */
export function useSalesEntries(): { entries: DayEntry[]; posIds: Set<string> } {
  const saved = useEntries()
  const pos = usePosDays()
  const config = usePos().config
  return useMemo(() => withPos(saved, pos, config), [saved, pos, config])
}
