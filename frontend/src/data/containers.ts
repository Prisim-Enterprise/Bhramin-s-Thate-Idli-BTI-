import type { DayEntry } from './entries'
import { addDays, type Settlement } from './settlements'

// Container (parcel packaging) charges, split by where the order came from.
//  - The Imprest Book's "Container Charges" is the outlet's total for the day, across every parcel order:
//    counter takeaway AND Swiggy / Zomato / Rapido orders (Petpooja adds them all into one "Container Charge").
//  - Swiggy's and Zomato's weekly statements show the packaging charges on their own orders.
//  - So: outlet parcel (counter, Rapido, others) = Imprest container − Swiggy packaging − Zomato packaging.
// GST on containers is 5% (CGST 2.5% + SGST 2.5%), the same as the food it is sold with.
//  - Outlet parcel: the outlet collects it and pays it: it is a CREDIT to Output CGST @ 2.5% + Output SGST @ 2.5%. The Imprest Book's
//    CGST/SGST already include it (they are worked out on food + container), so nothing is added twice.
//  - Swiggy / Zomato orders: the partner collects and pays it for you under GST section 9(5).

export const CONTAINER_GST = 0.05
const r2 = (n: number) => Math.round(n * 100) / 100
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1

export type ContainerRow = {
  branch: string
  total: number // Imprest Books: all parcel orders, before GST
  swiggy: number // Swiggy statements: packaging on Swiggy orders (share of each statement inside the period)
  zomato: number
  outlet: number // total − swiggy − zomato: counter takeaway, Rapido and other orders
  outletGst: number // 5% on the outlet part: credit to Output CGST + SGST (2.5% each)
  partnerGst: number // 5% on Swiggy + Zomato packaging: paid by them under sec 9(5)
  bookedGst: number // 5% on the whole container total: what the Imprest Book's CGST + SGST already hold for containers
  missing: ('swiggy' | 'zomato')[] // the outlet sold through them in the period but a statement (with packaging) is missing
  noImprest: number // statement packaging for days in the period with no Imprest Book uploaded (not taken off: nothing to take it from)
}

/** The statement's packaging on days between from and to, split by days: [on days with an Imprest Book, on days without]. */
function share(s: Settlement, from: string, to: string, booked: Set<string>): [number, number] {
  if (s.packaging == null) return [0, 0]
  const a = s.periodFrom ?? s.date, b = s.periodTo ?? addDays(s.date, 6)
  const lo = a > from ? a : from, hi = b < to ? b : to
  if (lo > hi) return [0, 0]
  let inBooks = 0, all = 0
  for (let d = lo; d <= hi; d = addDays(d, 1)) { all++; if (booked.has(d)) inBooks++ }
  const perDay = s.packaging / days(a, b)
  return [perDay * inBooks, perDay * (all - inBooks)]
}

/** True when a day of sales through the partner is covered by one of its statements that shows packaging. */
const covered = (list: Settlement[], date: string) => list.some((s) => s.packaging != null && date >= (s.periodFrom ?? s.date) && date <= (s.periodTo ?? addDays(s.date, 6)))

export function containerRows(entries: DayEntry[], settlements: Settlement[], from: string, to: string, branch = ''): ContainerRow[] {
  const inRange = entries.filter((e) => e.date >= from && e.date <= to && (!branch || e.branch === branch))
  const branches = new Set(inRange.filter((e) => e.container).map((e) => e.branch))
  const none = new Set<string>()
  for (const s of settlements) if ((s.partner === 'swiggy' || s.partner === 'zomato') && (!branch || s.branch === branch) && share(s, from, to, none)[1]) branches.add(s.branch)
  return [...branches].map((b) => {
    const mine = inRange.filter((e) => e.branch === b)
    const booked = new Set(mine.map((e) => e.date))
    const st = (p: 'swiggy' | 'zomato') => settlements.filter((s) => s.partner === p && s.branch === b)
    const total = r2(mine.reduce((t, e) => t + e.container, 0))
    const part = (p: 'swiggy' | 'zomato', i: 0 | 1) => st(p).reduce((t, s) => t + share(s, from, to, booked)[i], 0)
    const swiggy = r2(part('swiggy', 0)), zomato = r2(part('zomato', 0))
    const noImprest = r2(part('swiggy', 1) + part('zomato', 1))
    const outlet = r2(total - swiggy - zomato)
    const missing = (['swiggy', 'zomato'] as const).filter((p) => mine.some((e) => e[p] > 0 && !covered(st(p), e.date)))
    return {
      branch: b, total, swiggy, zomato, outlet, missing, noImprest,
      outletGst: r2(outlet * CONTAINER_GST), partnerGst: r2((swiggy + zomato) * CONTAINER_GST), bookedGst: r2(total * CONTAINER_GST),
    }
  }).sort((a, z) => z.total - a.total)
}
