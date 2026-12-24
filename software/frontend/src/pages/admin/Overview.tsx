import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  ArrowDown, ArrowRight, ArrowUp, BarChart3, BellRing, CalendarDays, CheckCircle2, ChefHat, ClipboardList, Download, FileText, FileWarning, Layers,
  PackageOpen, PackageX, ReceiptText, ScanLine, ShoppingBag, ShoppingCart, Store, Target, UtensilsCrossed, Wallet, Zap, type LucideIcon,
} from 'lucide-react'
import { downloadCsv } from '../../components/report'
import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'
import { BRANCHES, branchName, inr } from '../../data/mock'
import { billTotal, niceDate, type DayEntry } from '../../data/entries'
import { FOOD_COST_TARGET, daily, profitLoss, purchases, useReportData, type Data } from '../../data/analytics'
import { billSums } from '../../data/billStore'
import { useCentreKitchen } from '../../data/kitchen'
import { itemSales } from '../../data/posStore'
import { hotelOpens } from '../../data/hotel'
import { seesTakings } from '../../data/access'

// The Centre Kitchen Dashboard's home: sales, costs and profit for a period (today, this week, month, quarter or any
// dates), each against the period before; how the money built up and where it went; each outlet; best-selling items
// (POS); food cost week by week; what needs doing; orders, indents and vendor bills; the latest bills; shortcuts.
// Every figure comes from the books (Imprest Books, POS, vouchers and posted bills).
// An outlet login sees its own outlet only. Each section shows only when the login may open what it is about.

/* ---------- Periods ---------- */

type Period = 'today' | 'week' | 'month' | 'quarter' | 'custom'
const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: 'Today' }, { id: 'week', label: 'This Week' }, { id: 'month', label: 'This Month' }, { id: 'quarter', label: 'This Quarter' }, { id: 'custom', label: 'Custom' },
]
type Range = { from: string; to: string }

const DAY = 86_400_000
const toDate = (s: string) => new Date(s + 'T00:00:00Z')
const iso = (d: Date) => d.toISOString().slice(0, 10)
const addDays = (s: string, n: number) => iso(new Date(toDate(s).getTime() + n * DAY))
const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY)
const mondayOf = (s: string) => addDays(s, -((toDate(s).getUTCDay() + 6) % 7))
/** Today in India. */
const todayIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const istDay = (at?: string) => (at ? new Date(new Date(at).getTime() + 330 * 60_000).toISOString().slice(0, 10) : '')
const monthStart = (s: string, back = 0) => { const d = toDate(s.slice(0, 7) + '-01'); d.setUTCMonth(d.getUTCMonth() - back); return iso(d) }
const monthEnd = (s: string) => { const d = toDate(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return iso(d) }
const dayLabel = (s: string) => toDate(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthShort = (s: string) => toDate(s.slice(0, 7) + '-01').toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })

/** The period picked, and the one just before it of the same length (to compare with). */
function rangesFor(p: Period, today: string, custom: Range): { cur: Range; prev: Range; vs: string } {
  if (p === 'today') return { cur: { from: today, to: today }, prev: { from: addDays(today, -1), to: addDays(today, -1) }, vs: 'vs yesterday' }
  if (p === 'week') {
    const from = mondayOf(today) // weeks start on Monday
    return { cur: { from, to: today }, prev: { from: addDays(from, -7), to: addDays(today, -7) }, vs: 'vs last week' }
  }
  if (p === 'month' || p === 'quarter') {
    const back = p === 'month' ? 1 : 3
    const from = p === 'month' ? monthStart(today) : monthStart(today, toDate(today).getUTCMonth() % 3)
    const prevFrom = monthStart(from, back)
    const prevTo = addDays(prevFrom, daysBetween(from, today))
    return { cur: { from, to: today }, prev: { from: prevFrom, to: prevTo < from ? prevTo : addDays(from, -1) }, vs: p === 'month' ? 'vs last month' : 'vs last quarter' }
  }
  const [from, to] = custom.from <= custom.to ? [custom.from, custom.to] : [custom.to, custom.from]
  const n = daysBetween(from, to) + 1
  return { cur: { from, to }, prev: { from: addDays(from, -n), to: addDays(from, -1) }, vs: 'vs the period before' }
}
const rangeLabel = (r: Range) => (r.from === r.to ? niceDate(r.from) : `${niceDate(r.from)} – ${niceDate(r.to)}`)

/** The books for these dates only (bills are posted through vouchers, which are filtered by their own date). */
const within = (d: Data, r: Range): Data => {
  const ok = (x: string) => x >= r.from && x <= r.to
  return { ...d, entries: d.entries.filter((e) => ok(e.date)), manual: d.manual.filter((m) => ok(m.date)), bills: d.bills.filter((b) => ok(b.date)) }
}

/* ---------- Formatting ---------- */

const money = (n: number) => inr(Math.round(n))
const short = (n: number) => {
  const a = Math.abs(n), sign = n < 0 ? '-' : ''
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(1).replace(/\.0$/, '')}L`
  if (a >= 1e3) return `${sign}₹${Math.round(a / 1e3)}K`
  return `${sign}₹${Math.round(a)}`
}
/** Running totals: how a figure builds up over the period (smoother than day by day, when salaries land on one day). */
const running = (xs: number[]) => { let t = 0; return xs.map((x) => (t += x)) }
const pct = (cur: number, prev: number) => (prev ? ((cur - prev) / Math.abs(prev)) * 100 : null)

// The theme's browns (index.css), for the charts, which need colour codes.
const C = { dark: '#452d1b', main: '#7a5232', mid: '#b88d65', soft: '#cfae8a', light: '#e2cdb2', faint: '#efe2d1' }
const SLICES = [C.dark, C.main, C.mid, C.soft, C.light, C.faint]
const axis = { fontSize: 11, fill: '#7d6f62' }

/* ---------- Pieces ---------- */

const card = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'

function Tile({ icon: Icon, small }: { icon: LucideIcon; small?: boolean }) {
  return <span className={`grid shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ${small ? 'h-9 w-9' : 'h-11 w-11'}`}><Icon size={small ? 18 : 21} /></span>
}

/** "▲ +14.2%" in a green or red pill, then "vs last month". good: whether going up is good news (sales) or bad (costs). */
function Change({ v, vs, good = 'up', unit = '%' }: { v: number | null; vs?: string; good?: 'up' | 'down'; unit?: '%' | ' pts' }) {
  if (v == null || !isFinite(v)) return <p className="whitespace-nowrap text-xs text-slate-400">{vs ? `No figures ${vs.replace(/^vs /, 'for ')}` : 'No figures before'}</p>
  const up = v > 0.05, down = v < -0.05
  const nice = up ? good === 'up' : down ? good === 'down' : true
  const Arrow = up ? ArrowUp : down ? ArrowDown : null
  const tone = !up && !down ? 'bg-slate-100 text-slate-600' : nice ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'
  return (
    <p className="flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-500">
      <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold ${tone}`}>
        {Arrow && <Arrow size={12} strokeWidth={2.75} />}{up ? '+' : ''}{v.toFixed(1)}{unit}
      </span>
      {vs}
    </p>
  )
}

function Spark({ data }: { data: number[] }) {
  if (data.filter((x) => x).length < 2) return null
  return (
    <div className="h-10 min-w-0 max-w-24 flex-1" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data.map((v, i) => ({ i, v }))} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <defs><linearGradient id="spark" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.main} stopOpacity={0.25} /><stop offset="100%" stopColor={C.main} stopOpacity={0} /></linearGradient></defs>
          <Area type="monotone" dataKey="v" stroke={C.main} strokeWidth={2} fill="url(#spark)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

function Kpi({ icon, title, value, spark, change, to }: { icon: LucideIcon; title: string; value: string; spark: number[]; change: ReactNode; to: string }) {
  return (
    <Link to={to} className={`${card} transition hover:border-brand-300`}>
      <div className="flex items-center gap-3">
        <Tile icon={icon} />
        <p className="text-sm font-medium text-slate-600">{title}</p>
      </div>
      <p className="mt-3 whitespace-nowrap text-2xl font-bold tabular-nums text-slate-900 sm:text-[26px]">{value}</p>
      <div className="mt-1 flex items-end justify-between gap-2">
        {change}
        <Spark data={spark} />
      </div>
    </Link>
  )
}

function Panel({ title, icon, action, children, className = '' }: { title: string; icon?: LucideIcon; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`${card} ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2.5 whitespace-nowrap text-base font-bold text-slate-900">{icon && <Tile icon={icon} small />}{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="grid h-40 place-items-center text-center text-sm text-slate-400">{children}</p>
const ViewAll = ({ to, children = 'View all' }: { to: string; children?: ReactNode }) => (
  <Link to={to} className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium text-brand-700 hover:underline">{children}<ArrowRight size={14} /></Link>
)
/** A row of panels, as many columns as there are panels shown (up to three). */
function Row({ children }: { children: ReactNode[] }) {
  const shown = children.filter(Boolean)
  if (!shown.length) return null
  const cols = ['', '', 'md:grid-cols-2', 'md:grid-cols-2 xl:grid-cols-3'][Math.min(shown.length, 3)]
  return <div className={`grid gap-4 ${cols}`}>{shown}</div>
}

type TopItem = { name: string; qty: number; value: number }
type Alert = { icon: LucideIcon; title: string; detail: string; to: string; action: string; tone: 'amber' | 'rose' | 'brand' }

/* ---------- The page ---------- */

export default function Overview() {
  const { can, outlet: own } = useApp()
  const auth = useAuth()
  const ck = useCentreKitchen()
  const R = useReportData()
  const today = todayIst()

  const [period, setPeriod] = useState<Period>('month')
  const [custom, setCustom] = useState<Range>({ from: monthStart(today), to: today })
  const [picked, setOutlet] = useState('')
  const outlet = own ?? picked
  const branch = outlet || undefined
  const { cur, prev, vs } = rangesFor(period, today, custom)

  const showMoney = can('accounts')
  const showSales = seesTakings(can)

  const f = useMemo(() => {
    const d = R.d
    const at = (r: Range) => profitLoss(within(d, r), { branch })
    const pl = at(cur)
    const before = at(prev)
    const costs = (p: typeof pl) => p.food + p.running + p.staff
    // Trend lines: the days of the period (at least the last 7).
    const trendFrom = cur.from < addDays(cur.to, -6) ? cur.from : addDays(cur.to, -6)
    const days = daily(within(d, { from: trendFrom, to: cur.to }), { branch })
    const sold = running(days.map((x) => x.food))
    const foodSpark = running(days.map((x) => x.bought)).map((b, i) => (sold[i] ? (b / sold[i]) * 100 : 0))
    // Revenue vs expenses: day by day as running totals for up to two months; month by month for longer.
    const span = daysBetween(trendFrom, cur.to) + 1
    const byDay = span <= 62
    const trend: { label: string; revenue: number; expenses: number }[] = []
    if (byDay) {
      const each = Array.from({ length: span }, (_, i) => { const day = addDays(trendFrom, i); const p = at({ from: day, to: day }); return { day, rev: p.income, exp: costs(p) } })
      const rev = running(each.map((x) => x.rev)), exp = running(each.map((x) => x.exp))
      each.forEach((x, i) => trend.push({ label: dayLabel(x.day), revenue: Math.round(rev[i]), expenses: Math.round(exp[i]) }))
    } else {
      for (let m = monthStart(cur.from); m <= cur.to; m = addDays(monthEnd(m), 1)) {
        const p = at({ from: m < cur.from ? cur.from : m, to: monthEnd(m) > cur.to ? cur.to : monthEnd(m) })
        trend.push({ label: monthShort(m), revenue: Math.round(p.income), expenses: Math.round(costs(p)) })
      }
    }
    // Food cost week by week (Monday to Sunday): the weeks of the period, at least the last four, at most thirteen.
    const lastWeek = mondayOf(cur.to)
    let firstWeek = mondayOf(cur.from)
    if (daysBetween(firstWeek, lastWeek) < 21) firstWeek = addDays(lastWeek, -21)
    if (daysBetween(firstWeek, lastWeek) > 7 * 12) firstWeek = addDays(lastWeek, -7 * 12)
    const weeks: { label: string; food: number | null }[] = []
    for (let w = firstWeek; w <= lastWeek; w = addDays(w, 7)) {
      const p = at({ from: w, to: addDays(w, 6) > cur.to ? cur.to : addDays(w, 6) })
      weeks.push({ label: dayLabel(w), food: p.foodPct != null ? Math.round(p.foodPct * 10) / 10 : null })
    }
    // Where the money went: ingredients, staff, the three biggest running costs, the rest.
    const ledgers = pl.expensesByLedger
    const slices = [
      { name: 'Raw materials', v: pl.food }, { name: 'Staff & payroll', v: pl.staff },
      ...ledgers.slice(0, 3).map((x) => ({ name: x.k, v: x.v })),
      { name: 'Other', v: ledgers.slice(3).reduce((s, x) => s + x.v, 0) },
    ].filter((x) => x.v > 0.5)
    // Each outlet's sales in the period, against the period before.
    const curBooks = within(d, cur), prevBooks = within(d, prev)
    const perOutlet = BRANCHES.filter((b) => b.id !== 'CK' && (!outlet || b.id === outlet))
      .map((b) => ({ b, v: profitLoss(curBooks, { branch: b.id }).income, was: profitLoss(prevBooks, { branch: b.id }).income }))
      .sort((a, b) => b.v - a.v)
    // Orders: POS bills counted, and how sales split between the apps and the counter.
    const scoped = (r: Range) => d.entries.filter((e) => e.date >= r.from && e.date <= r.to && (!outlet || e.branch === outlet))
    const orderStats = (list: DayEntry[]) => {
      const gross = list.reduce((s, e) => s + billTotal(e), 0)
      const online = list.reduce((s, e) => s + e.swiggy + e.zomato + e.rapido, 0)
      return { bills: list.reduce((s, e) => s + (e.posBills ?? 0), 0), gross, online }
    }
    const ordersNow = orderStats(scoped(cur)), ordersBefore = orderStats(scoped(prev))
    const ordersByDay = days.map((x) => scoped({ from: x.day, to: x.day }).reduce((s, e) => s + (e.posBills ?? 0), 0))
    return { pl, before, costs, days, foodSpark, trend, trendFrom, byDay, weeks, slices, perOutlet, ordersNow, ordersBefore, ordersByDay }
  }, [R.d, cur.from, cur.to, prev.from, prev.to, branch, outlet]) // eslint-disable-line react-hooks/exhaustive-deps

  // Best-selling items: from the bills made on PRISIM's POS (sales typed in from Imprest Books have no items).
  const posOn = showSales && hotelOpens('/admin/pos')
  const [top, setTop] = useState<TopItem[] | null>(null)
  useEffect(() => {
    if (!posOn) { setTop(null); return }
    let live = true
    itemSales(cur.from, cur.to, outlet || null).then((rows) => {
      if (!live) return
      const m = new Map<string, TopItem>()
      for (const r of rows) {
        if (outlet && r.branch !== outlet) continue
        const t = m.get(r.name) ?? { name: r.name, qty: 0, value: 0 }
        t.qty += r.qty; t.value += r.value
        m.set(r.name, t)
      }
      setTop([...m.values()].filter((t) => t.value > 0).sort((a, b) => b.value - a.value).slice(0, 5))
    }, () => { if (live) setTop(null) })
    return () => { live = false }
  }, [posOn, cur.from, cur.to, outlet])

  const { pl, before, costs } = f
  const inCur = (x: string) => x >= cur.from && x <= cur.to
  const inPrev = (x: string) => x >= prev.from && x <= prev.to
  const mine = (b: string) => !outlet || outlet === 'CK' || b === outlet

  // Indents raised and fulfilled in the period.
  const raised = (ok: (x: string) => boolean) => ck.indents.filter((i) => ok(istDay(i.addedAt)) && mine(i.branch)).length
  const fulfilled = (ok: (x: string) => boolean) => ck.indents.filter((i) => i.status === 'done' && ok(istDay(i.updatedAt ?? i.addedAt)) && mine(i.branch)).length

  // Vendor bills: posted while their voucher is still in the books.
  const vouchers = new Set(R.d.manual.map((m) => m.id))
  const posted = (b: (typeof R.d.bills)[number]) => !!b.voucherId && vouchers.has(b.voucherId)
  const billsHere = R.d.bills.filter((b) => !outlet || b.branch === outlet)
  const billsNow = billsHere.filter((b) => inCur(b.date))
  const latest = [...billsHere].sort((a, b) => (b.uploadedAt || b.date || '').localeCompare(a.uploadedAt || a.date || '')).slice(0, 5)

  // What needs doing, whatever the period.
  const waiting = billsHere.filter((b) => !posted(b))
  const allPur = purchases(R.d, { branch })
  const yesterday = addDays(today, -1)
  const missing = !own && can('sales') && can('accounts') && hotelOpens('/admin/accounting/sales')
    ? BRANCHES.filter((b) => b.id !== 'CK' && !R.d.entries.some((e) => e.date === yesterday && e.branch === b.id)) : []
  const lowStock = can('indent') && hotelOpens('/admin/inventory/items') && (!outlet || outlet === 'CK') ? ck.low : []
  const names = (xs: string[]) => xs.slice(0, 3).join(', ') + (xs.length > 3 ? ` and ${xs.length - 3} more` : '')
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
  const alerts = ([
    can('ocr') && hotelOpens('/admin/accounting/bills') && waiting.length > 0 && { icon: ScanLine, tone: 'amber', title: `${plural(waiting.length, 'vendor bill')} waiting`, detail: `Total ${money(waiting.reduce((s, b) => s + billSums(b).total, 0))}: check and post them so they count`, to: '/admin/accounting/bills', action: 'Review' },
    lowStock.length > 0 && { icon: PackageX, tone: 'rose', title: `${plural(lowStock.length, 'item')} running low`, detail: names(lowStock.map((s) => s.item)), to: '/admin/inventory/items?tab=low', action: 'Restock' },
    showMoney && pl.foodPct != null && pl.foodPct > FOOD_COST_TARGET && { icon: UtensilsCrossed, tone: 'rose', title: `Food cost ${pl.foodPct.toFixed(1)}%`, detail: `Above the ${FOOD_COST_TARGET}% target for ${rangeLabel(cur)}`, to: '/admin/accounting/costing', action: 'Analyse' },
    missing.length > 0 && { icon: FileWarning, tone: 'amber', title: `${plural(missing.length, 'outlet')} without sales for ${niceDate(yesterday)}`, detail: names(missing.map((m) => m.name)), to: '/admin/accounting/sales', action: 'Enter' },
    can('purchase') && allPur.owedTotal > 0 && { icon: Wallet, tone: 'brand', title: `${money(allPur.owedTotal)} owed to vendors`, detail: `${plural(allPur.owedList.length, 'vendor')} to pay`, to: '/admin/accounting/purchases', action: 'Pay' },
  ].filter(Boolean) as Alert[])

  const csv = () => downloadCsv(`PRISIM-Outlets-${cur.from}-to-${cur.to}.csv`, [
    ['Outlet', `Sales ${cur.from} to ${cur.to}`, `Sales ${prev.from} to ${prev.to}`], ...f.perOutlet.map((x) => [x.b.name, Math.round(x.v), Math.round(x.was)]),
  ])

  const actions = [
    { icon: ClipboardList, label: 'Create Indent', to: '/admin/kitchen/indents', ok: can('indent', 'create') },
    { icon: ScanLine, label: 'Add Vendor Bill', to: '/admin/accounting/bills', ok: can('ocr', 'create') },
    { icon: BarChart3, label: 'View Reports', to: '/admin/reports', ok: can('dashboard') },
    { icon: PackageOpen, label: 'Manage Inventory', to: '/admin/inventory/items', ok: can('indent') || can('purchase') },
  ].filter((a) => a.ok && hotelOpens(a.to))
  const tab = (on: boolean) => `rounded-full px-3.5 py-1.5 text-sm font-medium transition ${on ? 'bg-brand-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}`
  const who = (auth.session?.user?.user_metadata?.full_name as string | undefined) || (auth.session?.user?.user_metadata?.name as string | undefined) || ''
  const first = who.trim().split(/\s+/)[0]
  const tones = { amber: 'bg-amber-50 text-amber-700', rose: 'bg-rose-50 text-rose-600', brand: 'bg-brand-50 text-brand-700' }
  const legend = (color: string, label: string) => <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{label}</span>
  const maxItem = Math.max(1, ...(top ?? []).map((t) => t.value))

  /* ----- Panels ----- */

  const revenuePanel = showMoney && (
    <Panel key="rev" title="Revenue vs Expenses" className={own ? 'lg:col-span-7' : 'lg:col-span-5'}
      action={<span className="flex gap-3 text-xs text-slate-600">{legend(C.main, 'Revenue')}{legend(C.soft, 'Expenses')}</span>}>
      <p className="-mt-2 mb-2 text-xs text-slate-500">{f.byDay ? `Running totals, ${dayLabel(f.trendFrom)} to ${dayLabel(cur.to)}` : 'Month by month'}</p>
      {f.trend.some((m) => m.revenue || m.expenses) ? (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={f.trend} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.main} stopOpacity={0.28} /><stop offset="100%" stopColor={C.main} stopOpacity={0} /></linearGradient>
                <linearGradient id="exp" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.soft} stopOpacity={0.22} /><stop offset="100%" stopColor={C.soft} stopOpacity={0} /></linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={C.faint} vertical={false} />
              <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} minTickGap={18} />
              <YAxis tickFormatter={short} tick={axis} axisLine={false} tickLine={false} width={52} />
              <Tooltip formatter={(v: number) => money(v)} />
              <Area type="monotone" dataKey="revenue" name="Revenue" stroke={C.main} strokeWidth={2.5} fill="url(#rev)" dot={false} activeDot={{ r: 4 }} />
              <Area type="monotone" dataKey="expenses" name="Expenses" stroke={C.soft} strokeWidth={2} fill="url(#exp)" dot={false} activeDot={{ r: 4 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : <Empty>No sales or expenses in {rangeLabel(cur)}.</Empty>}
    </Panel>
  )

  const breakdownPanel = showMoney && (
    <Panel key="exp" title="Expense Breakdown" className={own ? 'lg:col-span-5' : 'lg:col-span-4'}>
      {costs(pl) > 0 ? (
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative h-40 w-40 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={f.slices} dataKey="v" nameKey="name" innerRadius="62%" outerRadius="100%" stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                  {f.slices.map((_, i) => <Cell key={i} fill={SLICES[i % SLICES.length]} />)}
                </Pie>
                <Tooltip formatter={(v: number) => money(v)} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div><p className="text-base font-bold tabular-nums text-slate-900">{short(costs(pl))}</p><p className="text-[11px] text-slate-500">Total expenses</p></div>
            </div>
          </div>
          <ul className="min-w-[10rem] flex-1 space-y-2 text-sm">
            {f.slices.map((s, i) => (
              <li key={s.name} className="flex items-center gap-2">
                <i className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: SLICES[i % SLICES.length] }} />
                <span className="min-w-0 flex-1 truncate text-slate-700" title={s.name}>{s.name}</span>
                <span className="font-semibold tabular-nums text-slate-900">{Math.round((s.v / costs(pl)) * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      ) : <Empty>No expenses in {rangeLabel(cur)}.</Empty>}
    </Panel>
  )

  const branchPanel = showSales && !own && (
    <Panel key="br" title="Branch Performance" className={showMoney ? 'lg:col-span-3' : 'lg:col-span-12'}
      action={f.perOutlet.length > 0 && <button onClick={csv} aria-label="Download outlet sales" title="Download as a spreadsheet" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><Download size={16} /></button>}>
      {f.perOutlet.some((x) => x.v) ? (
        <ul className="space-y-2.5">
          {f.perOutlet.slice(0, 5).map(({ b, v, was }) => (
            <li key={b.id} className="flex items-center gap-2.5 text-sm">
              <Tile icon={Store} small />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-800" title={b.name}>{b.name}</span>
                <span className="block tabular-nums text-slate-900">{money(v)}</span>
              </span>
              <Change v={pct(v, was)} />
            </li>
          ))}
          <li className="pt-1"><ViewAll to="/admin/branches">{f.perOutlet.length > 5 ? `All ${f.perOutlet.length} outlets` : 'Branch dashboards'}</ViewAll></li>
        </ul>
      ) : <Empty>No sales in {rangeLabel(cur)}.</Empty>}
    </Panel>
  )

  const topPanel = posOn && top && top.length > 0 && (
    <Panel key="top" title="Top Selling Items" icon={ChefHat} action={!own && <ViewAll to="/admin/pos/food-cost">Food cost</ViewAll>}>
      <ul className="space-y-3">
        {top.map((t) => (
          <li key={t.name} className="text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate font-medium text-slate-800" title={t.name}>{t.name}</span>
              <span className="font-semibold tabular-nums text-slate-900">{money(t.value)}</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className="h-1.5 flex-1 rounded-full bg-brand-50"><span className="block h-full rounded-full bg-brand-400" style={{ width: `${Math.max(3, (t.value / maxItem) * 100)}%` }} /></span>
              <span className="w-20 text-right text-xs text-slate-500">{t.qty.toLocaleString('en-IN')} sold</span>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-400">From bills made on PRISIM POS.</p>
    </Panel>
  )

  const foodPanel = showMoney && (
    <Panel key="food" title="Food Cost Trend" icon={UtensilsCrossed}
      action={<span className="text-2xl font-bold tabular-nums text-slate-900">{pl.foodPct != null ? pl.foodPct.toFixed(1) + '%' : '—'}</span>}>
      {f.weeks.filter((w) => w.food != null).length >= 2 ? (
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={f.weeks} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.faint} vertical={false} />
              <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} minTickGap={12} />
              <YAxis tickFormatter={(v: number) => v + '%'} tick={axis} axisLine={false} tickLine={false} width={40}
                domain={[(m: number) => Math.floor(Math.min(m, FOOD_COST_TARGET) - 2), (m: number) => Math.ceil(Math.max(m, FOOD_COST_TARGET) + 2)]} />
              <Tooltip formatter={(v: number) => v + '%'} labelFormatter={(l: string) => `Week of ${l}`} />
              <ReferenceLine y={FOOD_COST_TARGET} stroke="#059669" strokeDasharray="4 4" />
              <Line type="monotone" dataKey="food" name="Food cost" stroke={C.main} strokeWidth={2.5} dot={{ r: 3.5, fill: '#fff', strokeWidth: 2 }} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : <Empty>Needs two weeks of food sales and purchases.</Empty>}
      <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800"><Target size={14} />Target food cost: {FOOD_COST_TARGET}% (dashed line), week by week</p>
    </Panel>
  )

  const alertsPanel = (
    <Panel key="alerts" title="Alerts & Actions" icon={BellRing}>
      {alerts.length ? (
        <ul className="space-y-2.5">
          {alerts.map((a) => (
            <li key={a.title} className="flex items-center gap-3 rounded-xl border border-slate-100 p-2.5">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${tones[a.tone]}`}><a.icon size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-slate-900">{a.title}</span>
                <span className="block truncate text-xs text-slate-500" title={a.detail}>{a.detail}</span>
              </span>
              <Link to={a.to} className="shrink-0 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100">{a.action}</Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex h-32 flex-col items-center justify-center gap-2 text-sm text-slate-500"><CheckCircle2 size={28} className="text-emerald-600" />All clear: nothing waiting.</p>
      )}
    </Panel>
  )

  const ordersPanel = showSales && (
    <Panel key="orders" title="Order Summary" icon={ShoppingBag}>
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-3xl font-bold tabular-nums text-slate-900">{f.ordersNow.bills.toLocaleString('en-IN')}</p>
          <p className="text-sm text-slate-500">POS bills</p>
        </div>
        <Change v={pct(f.ordersNow.bills, f.ordersBefore.bills)} vs={vs} />
      </div>
      <Spark data={f.ordersByDay} />
      <p className="mt-2 text-xs text-slate-500">
        {f.ordersNow.gross ? <>Online (Swiggy, Zomato, Rapido) {Math.round((f.ordersNow.online / f.ordersNow.gross) * 100)}% · counter {100 - Math.round((f.ordersNow.online / f.ordersNow.gross) * 100)}% of sales</> : 'No sales in this period.'}
      </p>
    </Panel>
  )

  const indentsPanel = can('indent') && hotelOpens('/admin/kitchen/indents') && (
    <Panel key="ind" title="Indents & Procurement" icon={ClipboardList}>
      <Link to="/admin/kitchen/indents" className="grid grid-cols-2 divide-x divide-slate-200 text-center">
        {([['Indents Raised', raised(inCur), raised(inPrev)], ['Fulfilled', fulfilled(inCur), fulfilled(inPrev)]] as const).map(([label, now, then]) => (
          <div key={label} className="px-2">
            <p className="text-3xl font-bold tabular-nums text-slate-900">{now}</p>
            <p className="text-sm text-slate-500">{label}</p>
            <div className="mt-1 flex justify-center"><Change v={pct(now, then)} /></div>
          </div>
        ))}
      </Link>
    </Panel>
  )

  const billsPanel = can('ocr') && hotelOpens('/admin/accounting/bills') && (
    <Panel key="bills" title="Vendor Bills" icon={FileText}>
      <Link to="/admin/accounting/bills" className="grid grid-cols-2 divide-x divide-slate-200 text-center">
        <div className="px-2"><p className="text-3xl font-bold tabular-nums text-slate-900">{billsNow.filter(posted).length}</p><p className="text-sm text-slate-500">Bills Posted</p></div>
        <div className="px-2"><p className={`text-3xl font-bold tabular-nums ${billsNow.some((b) => !posted(b)) ? 'text-amber-600' : 'text-slate-900'}`}>{billsNow.filter((b) => !posted(b)).length}</p><p className="text-sm text-slate-500">Waiting</p></div>
      </Link>
      <p className="mt-3 text-center text-xs text-slate-500">Bills dated {rangeLabel(cur)}</p>
    </Panel>
  )

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      {/* Greeting, title, outlet and period */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Tile icon={own ? Store : ChefHat} />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">Welcome back{first ? `, ${first}` : ''}</p>
            <h1 className="text-2xl font-bold text-slate-900">{own ? `${branchName(own)} Overview` : 'Centre Kitchen Overview'}</h1>
            <p className="text-sm text-slate-500">Sales, cost and profit {own ? 'for this outlet' : 'across all outlets'}, from the books</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"><CalendarDays size={15} className="text-brand-600" />{rangeLabel(cur)}</span>
          {!own && (
            <select aria-label="Outlet" value={picked} onChange={(e) => setOutlet(e.target.value)}
              className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-800">
              <option value="">All Outlets</option>
              {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          <div role="tablist" aria-label="Period" className="flex flex-wrap gap-0.5 rounded-full border border-slate-200 bg-white p-1">
            {PERIODS.map((p) => <button key={p.id} role="tab" aria-selected={period === p.id} className={tab(period === p.id)} onClick={() => setPeriod(p.id)}>{p.label}</button>)}
          </div>
          {period === 'custom' && (
            <span className="flex items-center gap-1.5 text-sm text-slate-600">
              <input type="date" aria-label="From" value={custom.from} max={today} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1" />
              to
              <input type="date" aria-label="To" value={custom.to} max={today} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1" />
            </span>
          )}
        </div>
      </div>

      {/* Headline figures */}
      {showSales && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi icon={ShoppingCart} title="Total Sales" value={money(pl.income)} to="/admin/accounting/sales" spark={running(f.days.map((x) => x.food))} change={<Change v={pct(pl.income, before.income)} vs={vs} />} />
          {showMoney && <>
            <Kpi icon={Layers} title="Total Expenses" value={money(costs(pl))} to="/admin/accounting/expenses" spark={running(f.days.map((x) => x.bought + x.spent))} change={<Change v={pct(costs(pl), costs(before))} vs={vs} good="down" />} />
            <Kpi icon={UtensilsCrossed} title="Food Cost" value={pl.foodPct != null ? pl.foodPct.toFixed(1) + '%' : '—'} to="/admin/accounting/costing"
              spark={f.foodSpark} change={<Change v={pl.foodPct != null && before.foodPct != null ? pl.foodPct - before.foodPct : null} vs={vs} good="down" unit=" pts" />} />
            <Kpi icon={BarChart3} title="Net Profit" value={money(pl.net)} to="/admin/accounting/pnl" spark={running(f.days.map((x) => x.food - x.bought - x.spent))} change={<Change v={pct(pl.net, before.net)} vs={vs} />} />
          </>}
        </div>
      )}

      {/* How the money built up, where it went, each outlet */}
      {(revenuePanel || branchPanel) && <div className="grid gap-4 lg:grid-cols-12">{revenuePanel}{breakdownPanel}{branchPanel}</div>}

      {/* Best sellers, food cost by week, what needs doing */}
      <Row>{[topPanel, foodPanel, alertsPanel]}</Row>

      {/* Orders, indents, bills */}
      <Row>{[ordersPanel, indentsPanel, billsPanel]}</Row>

      {/* Latest bills and shortcuts */}
      <div className="grid gap-4 lg:grid-cols-12">
        {can('ocr') && hotelOpens('/admin/accounting/bills') && (
          <Panel title="Recent Bills" icon={ReceiptText} className="lg:col-span-7" action={<ViewAll to="/admin/accounting/bills">All bills</ViewAll>}>
            {latest.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-slate-500">
                    <tr><th className="py-2 pr-3 font-medium">Bill No.</th><th className="py-2 pr-3 font-medium">Vendor</th><th className="py-2 pr-3 text-right font-medium">Amount</th><th className="py-2 pr-3 font-medium">Date</th><th className="py-2 font-medium">Status</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {latest.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 pr-3 font-medium text-slate-900">{b.invoiceNo || b.id}</td>
                        <td className="max-w-[14rem] truncate py-2.5 pr-3 text-slate-700">{b.vendor.trim() || 'Vendor not read yet'}{!outlet && <span className="block text-xs text-slate-400">{branchName(b.branch)}</span>}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-slate-900">{money(billSums(b).total)}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-slate-600">{b.date ? niceDate(b.date) : '—'}</td>
                        <td className="py-2.5">{posted(b)
                          ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Posted</span>
                          : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">Waiting</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty>No bills yet. Upload or scan one in Vendor Bills and it shows here.</Empty>}
          </Panel>
        )}

        {actions.length > 0 && (
          <Panel title="Quick Actions" icon={Zap} className="lg:col-span-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
              {actions.map((a) => (
                <Link key={a.to} to={a.to} className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 p-3 text-center text-sm font-medium text-slate-800 transition hover:border-brand-300 hover:bg-brand-50">
                  <Tile icon={a.icon} />{a.label}
                </Link>
              ))}
            </div>
          </Panel>
        )}
      </div>
    </div>
  )
}
