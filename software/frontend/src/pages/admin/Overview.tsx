import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  ArrowDown, ArrowRight, ArrowUp, BarChart3, ChefHat, ClipboardList, Download, FileText, FileWarning, Layers, PackageOpen,
  ReceiptText, ScanLine, ShoppingBag, ShoppingCart, UtensilsCrossed, Wallet, Zap, type LucideIcon,
} from 'lucide-react'
import { downloadCsv } from '../../components/report'
import { useApp } from '../../context/AppContext'
import { BRANCHES, branchName, inr } from '../../data/mock'
import { billTotal, niceDate, type DayEntry } from '../../data/entries'
import { FOOD_COST_TARGET, daily, profitLoss, purchases, useReportData, type Data } from '../../data/analytics'
import { billSums } from '../../data/billStore'
import { useCentreKitchen } from '../../data/kitchen'
import { hotelOpens } from '../../data/hotel'

// The Centre Kitchen Dashboard's home: sales, costs and profit for a period (today, this week, month, quarter or any
// dates), each against the period before; where the money went; each outlet; orders, indents and vendor bills;
// the latest bills; and shortcuts. Every figure comes from the books (Imprest Books, POS, vouchers and posted bills).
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
/** Today in India. */
const todayIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const istDay = (at?: string) => (at ? new Date(new Date(at).getTime() + 330 * 60_000).toISOString().slice(0, 10) : '')
const monthStart = (s: string, back = 0) => { const d = toDate(s.slice(0, 7) + '-01'); d.setUTCMonth(d.getUTCMonth() - back); return iso(d) }

/** The period picked, and the one just before it of the same length (to compare with). */
function rangesFor(p: Period, today: string, custom: Range): { cur: Range; prev: Range; vs: string } {
  if (p === 'today') return { cur: { from: today, to: today }, prev: { from: addDays(today, -1), to: addDays(today, -1) }, vs: 'vs yesterday' }
  if (p === 'week') {
    const from = addDays(today, -((toDate(today).getUTCDay() + 6) % 7)) // weeks start on Monday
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
const monthShort = (m: string) => toDate(m + '-01').toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })
const GREYS = ['#09090b', '#3f3f46', '#71717a', '#a1a1aa', '#d4d4d8', '#e4e4e7']

/* ---------- Pieces ---------- */

const card = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'

function Tile({ icon: Icon, dark }: { icon: LucideIcon; dark?: boolean }) {
  return <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${dark ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-900'}`}><Icon size={21} /></span>
}

/** "▲ 14.2% vs last month". good: whether going up is good news (sales) or bad (expenses). unit: % change or points. */
function Change({ v, vs, good = 'up', unit = '%' }: { v: number | null; vs: string; good?: 'up' | 'down'; unit?: '%' | ' pts' }) {
  if (v == null || !isFinite(v)) return <p className="mt-1 text-xs text-slate-400">No figures {vs.replace(/^vs /, 'for ')}</p>
  const up = v > 0.05, down = v < -0.05
  const nice = up ? good === 'up' : down ? good === 'down' : true
  const Arrow = up ? ArrowUp : down ? ArrowDown : null
  return (
    <p className="mt-1 flex items-center gap-1 whitespace-nowrap text-xs text-slate-500">
      <span className={`inline-flex items-center gap-0.5 font-semibold ${up || down ? (nice ? 'text-emerald-700' : 'text-rose-600') : 'text-slate-500'}`}>
        {Arrow && <Arrow size={13} strokeWidth={2.75} />}{up ? '+' : ''}{v.toFixed(1)}{unit}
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
          <defs><linearGradient id="spark" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#18181b" stopOpacity={0.18} /><stop offset="100%" stopColor="#18181b" stopOpacity={0} /></linearGradient></defs>
          <Area type="monotone" dataKey="v" stroke="#18181b" strokeWidth={2} fill="url(#spark)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

function Kpi({ icon, title, value, spark, change, to }: { icon: LucideIcon; title: string; value: string; spark: number[]; change: ReactNode; to: string }) {
  return (
    <Link to={to} className={`${card} transition hover:border-zinc-400`}>
      <div className="flex items-center gap-3">
        <Tile icon={icon} />
        <p className="text-sm font-medium text-slate-600">{title}</p>
      </div>
      <p className="mt-3 whitespace-nowrap text-2xl font-bold tabular-nums text-slate-900 sm:text-[26px]">{value}</p>
      <div className="flex items-end justify-between gap-2">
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
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">{icon && <Tile icon={icon} />}{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="grid h-40 place-items-center text-center text-sm text-slate-400">{children}</p>

/* ---------- The page ---------- */

export default function Overview() {
  const { can, outlet: own } = useApp()
  const ck = useCentreKitchen()
  const R = useReportData()
  const today = todayIst()

  const [period, setPeriod] = useState<Period>('month')
  const [custom, setCustom] = useState<Range>({ from: monthStart(today), to: today })
  const [picked, setOutlet] = useState('')
  const outlet = own ?? picked
  const branch = outlet || undefined
  const { cur, prev, vs } = rangesFor(period, today, custom)

  const f = useMemo(() => {
    const d = R.d
    const pl = profitLoss(within(d, cur), { branch })
    const before = profitLoss(within(d, prev), { branch })
    const costs = (p: typeof pl) => p.food + p.running + p.staff
    // Trend lines: the days of the period (at least the last 7).
    const sparkFrom = cur.from < addDays(cur.to, -6) ? cur.from : addDays(cur.to, -6)
    const days = daily(within(d, { from: sparkFrom, to: cur.to }), { branch })
    // The last six months up to the period's end.
    const months = Array.from({ length: 6 }, (_, i) => monthStart(cur.to, 5 - i).slice(0, 7)).map((m) => {
      const p = profitLoss(d, { month: m, branch })
      return { m: monthShort(m), revenue: Math.round(p.income), expenses: Math.round(costs(p)), food: p.foodPct != null ? Math.round(p.foodPct * 10) / 10 : null }
    })
    // Where the money went: ingredients, staff, the three biggest running costs, the rest.
    const ledgers = pl.expensesByLedger
    const slices = [
      { name: 'Raw materials', v: pl.food }, { name: 'Staff & payroll', v: pl.staff },
      ...ledgers.slice(0, 3).map((x) => ({ name: x.k, v: x.v })),
      { name: 'Other', v: ledgers.slice(3).reduce((s, x) => s + x.v, 0) },
    ].filter((x) => x.v > 0.5)
    // Each outlet's sales in the period.
    const perOutlet = BRANCHES.filter((b) => b.id !== 'CK' && (!outlet || b.id === outlet))
      .map((b) => ({ b, v: profitLoss(within(d, cur), { branch: b.id }).income })).sort((a, b) => b.v - a.v)
    // Orders: POS bills counted, and how sales split between the apps and the counter.
    const scoped = (r: Range) => d.entries.filter((e) => e.date >= r.from && e.date <= r.to && (!outlet || e.branch === outlet))
    const orderStats = (list: DayEntry[]) => {
      const gross = list.reduce((s, e) => s + billTotal(e), 0)
      const online = list.reduce((s, e) => s + e.swiggy + e.zomato + e.rapido, 0)
      return { bills: list.reduce((s, e) => s + (e.posBills ?? 0), 0), gross, online }
    }
    const ordersNow = orderStats(scoped(cur)), ordersBefore = orderStats(scoped(prev))
    const ordersByDay = days.map((x) => scoped({ from: x.day, to: x.day }).reduce((s, e) => s + (e.posBills ?? 0), 0))
    const sold = running(days.map((x) => x.food))
    const foodSpark = running(days.map((x) => x.bought)).map((b, i) => (sold[i] ? (b / sold[i]) * 100 : 0))
    return { pl, before, costs, days, foodSpark, months, slices, perOutlet, ordersNow, ordersBefore, ordersByDay }
  }, [R.d, cur.from, cur.to, prev.from, prev.to, branch, outlet]) // eslint-disable-line react-hooks/exhaustive-deps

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

  // What needs doing (all periods).
  const allPur = purchases(R.d, {})
  const missing = period === 'today' && !own && can('sales') && can('accounts')
    ? BRANCHES.filter((b) => b.id !== 'CK' && !R.d.entries.some((e) => e.date === today && e.branch === b.id)) : []
  const todos = [
    can('ocr') && allPur.waiting > 0 && { icon: ScanLine, to: '/admin/accounting/bills', text: `${allPur.waiting} bill(s) waiting in Vendor Bills: check and post them so they count` },
    missing.length > 0 && { icon: FileWarning, to: '/admin/accounting/sales', text: `${missing.length} outlet(s) have no sales for today yet: ${missing.map((m) => m.name).join(', ')}` },
    can('accounts') && pl.foodPct != null && pl.foodPct > FOOD_COST_TARGET && { icon: ReceiptText, to: '/admin/accounting/costing', text: `Food cost is ${pl.foodPct.toFixed(1)}%, above the ${FOOD_COST_TARGET}% target` },
    can('purchase') && allPur.owedTotal > 0 && { icon: Wallet, to: '/admin/accounting/purchases', text: `${money(allPur.owedTotal)} owed to vendors` },
  ].filter(Boolean) as { icon: LucideIcon; to: string; text: string }[]

  const csv = () => downloadCsv(`PRISIM-Outlets-${cur.from}-to-${cur.to}.csv`, [
    ['Outlet', `Sales ${cur.from} to ${cur.to}`], ...f.perOutlet.map((x) => [x.b.name, Math.round(x.v)]),
  ])

  const showMoney = can('accounts')
  const showSales = can('sales') || can('accounts')
  const maxOutlet = Math.max(1, ...f.perOutlet.map((x) => x.v))
  const actions = [
    { icon: ClipboardList, label: 'Create Indent', to: '/admin/kitchen/indents', ok: can('indent', 'create') },
    { icon: ScanLine, label: 'Add Vendor Bill', to: '/admin/accounting/bills', ok: can('ocr', 'create') },
    { icon: BarChart3, label: 'View Reports', to: '/admin/reports', ok: can('dashboard') },
    { icon: PackageOpen, label: 'Manage Inventory', to: '/admin/inventory/items', ok: can('indent') || can('purchase') },
  ].filter((a) => a.ok && hotelOpens(a.to))
  const tab = (on: boolean) => `rounded-full px-3.5 py-1.5 text-sm font-medium transition ${on ? 'bg-zinc-900 text-white shadow' : 'text-slate-600 hover:text-slate-900'}`

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      {/* Title, outlet and period */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Tile icon={ChefHat} />
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{own ? `${branchName(own)} Analytics` : 'Centre Kitchen Analytics'}</h1>
            <p className="text-sm text-slate-500">Sales, costs and profit from the books · {rangeLabel(cur)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!own && (
            <select aria-label="Outlet" value={picked} onChange={(e) => setOutlet(e.target.value)}
              className="rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-800">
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

      {todos.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Needs attention">
          {todos.map((t) => (
            <li key={t.to}><Link to={t.to} className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm text-amber-900 hover:bg-amber-100">
              <t.icon size={15} className="shrink-0" />{t.text}<ArrowRight size={14} />
            </Link></li>
          ))}
        </ul>
      )}

      {/* Money over time */}
      {showMoney && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Panel title="Revenue vs Expenses" className="lg:col-span-5"
            action={<span className="flex gap-3 text-xs text-slate-600"><span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-zinc-900" />Revenue</span><span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-zinc-400" />Expenses</span></span>}>
            {f.months.some((m) => m.revenue || m.expenses) ? (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={f.months} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <defs><linearGradient id="rev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#18181b" stopOpacity={0.15} /><stop offset="100%" stopColor="#18181b" stopOpacity={0} /></linearGradient></defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                    <XAxis dataKey="m" tick={{ fontSize: 12, fill: '#52525b' }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={short} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} width={52} />
                    <Tooltip formatter={(v: number) => money(v)} />
                    <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#18181b" strokeWidth={2.5} fill="url(#rev)" dot={{ r: 3.5, fill: '#fff', strokeWidth: 2 }} />
                    <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#a1a1aa" strokeWidth={2} fill="none" dot={{ r: 3, fill: '#fff', strokeWidth: 2 }} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : <Empty>No sales or expenses in the last six months.</Empty>}
          </Panel>

          <Panel title="Expense Breakdown" className="lg:col-span-4">
            {costs(pl) > 0 ? (
              <div className="flex flex-wrap items-center gap-4">
                <div className="relative h-44 w-44 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={f.slices} dataKey="v" nameKey="name" innerRadius="62%" outerRadius="100%" stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                        {f.slices.map((_, i) => <Cell key={i} fill={GREYS[i % GREYS.length]} />)}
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
                      <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: GREYS[i % GREYS.length] }} />
                      <span className="min-w-0 flex-1 truncate text-slate-700" title={s.name}>{s.name}</span>
                      <span className="font-semibold tabular-nums text-slate-900">{Math.round((s.v / costs(pl)) * 100)}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : <Empty>No expenses in {rangeLabel(cur)}.</Empty>}
          </Panel>

          <Panel title="Food Cost Trend" className="lg:col-span-3">
            <div className="flex items-baseline gap-2">
              <p className="text-2xl font-bold tabular-nums text-slate-900">{pl.foodPct != null ? pl.foodPct.toFixed(1) + '%' : '—'}</p>
              <span className="text-xs text-slate-500">target {FOOD_COST_TARGET}%</span>
            </div>
            {f.months.filter((m) => m.food != null).length >= 2 ? (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={f.months} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                    <XAxis dataKey="m" tick={{ fontSize: 12, fill: '#52525b' }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={(v: number) => v + '%'} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} width={40} domain={['auto', 'auto']} />
                    <Tooltip formatter={(v: number) => v + '%'} />
                    <Line type="monotone" dataKey="food" name="Food cost" stroke="#18181b" strokeWidth={2.5} dot={{ r: 3.5, fill: '#fff', strokeWidth: 2 }} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : <Empty>Needs two months of food sales and purchases.</Empty>}
          </Panel>
        </div>
      )}

      {/* Outlets, orders, indents, bills */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {showSales && (
          <Panel title={own ? 'Outlet Sales' : 'Outlet Performance'} className="xl:col-span-1"
            action={!own && f.perOutlet.length > 0 && <button onClick={csv} aria-label="Download outlet sales" title="Download as a spreadsheet" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><Download size={16} /></button>}>
            {f.perOutlet.some((x) => x.v) ? (
              <ul className="space-y-2.5">
                {f.perOutlet.slice(0, 6).map(({ b, v }) => (
                  <li key={b.id} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 text-sm">
                    <span className="truncate text-slate-700" title={b.name}>{b.name}</span>
                    <span className="h-2.5 rounded-full bg-zinc-100"><span className="block h-full rounded-full bg-zinc-900" style={{ width: `${Math.max(2, (v / maxOutlet) * 100)}%` }} /></span>
                    <span className="tabular-nums text-slate-900">{short(v)}</span>
                  </li>
                ))}
                {!own && f.perOutlet.length > 6 && <li><Link to="/admin/branches" className="text-sm font-medium text-zinc-900 hover:underline">All {f.perOutlet.length} outlets →</Link></li>}
              </ul>
            ) : <Empty>No sales in {rangeLabel(cur)}.</Empty>}
          </Panel>
        )}

        {showSales && (
          <Panel title="Order Summary" icon={ShoppingBag}>
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="text-3xl font-bold tabular-nums text-slate-900">{f.ordersNow.bills.toLocaleString('en-IN')}</p>
                <p className="text-sm text-slate-500">POS bills</p>
              </div>
              <Change v={pct(f.ordersNow.bills, f.ordersBefore.bills)} vs="" />
            </div>
            <Spark data={f.ordersByDay} />
            <p className="mt-2 text-xs text-slate-500">
              {f.ordersNow.gross ? <>Online (Swiggy, Zomato, Rapido) {Math.round((f.ordersNow.online / f.ordersNow.gross) * 100)}% · counter {100 - Math.round((f.ordersNow.online / f.ordersNow.gross) * 100)}% of sales</> : 'No sales in this period.'}
            </p>
          </Panel>
        )}

        {can('indent') && hotelOpens('/admin/kitchen/indents') && (
          <Panel title="Indents & Procurement" icon={ClipboardList}>
            <Link to="/admin/kitchen/indents" className="grid grid-cols-2 divide-x divide-slate-200 text-center">
              {[['Indents Raised', raised(inCur), raised(inPrev)], ['Fulfilled', fulfilled(inCur), fulfilled(inPrev)]].map(([label, now, then]) => (
                <div key={label as string} className="px-2">
                  <p className="text-3xl font-bold tabular-nums text-slate-900">{now as number}</p>
                  <p className="text-sm text-slate-500">{label as string}</p>
                  <div className="flex justify-center"><Change v={pct(now as number, then as number)} vs="" /></div>
                </div>
              ))}
            </Link>
          </Panel>
        )}

        {can('ocr') && hotelOpens('/admin/accounting/bills') && (
          <Panel title="Vendor Bills" icon={FileText}>
            <Link to="/admin/accounting/bills" className="grid grid-cols-2 divide-x divide-slate-200 text-center">
              <div className="px-2"><p className="text-3xl font-bold tabular-nums text-slate-900">{billsNow.filter(posted).length}</p><p className="text-sm text-slate-500">Bills Posted</p></div>
              <div className="px-2"><p className={`text-3xl font-bold tabular-nums ${billsNow.some((b) => !posted(b)) ? 'text-amber-600' : 'text-slate-900'}`}>{billsNow.filter((b) => !posted(b)).length}</p><p className="text-sm text-slate-500">Waiting</p></div>
            </Link>
            <p className="mt-3 text-center text-xs text-slate-500">Bills dated {rangeLabel(cur)}</p>
          </Panel>
        )}
      </div>

      {/* Latest bills and shortcuts */}
      <div className="grid gap-4 lg:grid-cols-12">
        {can('ocr') && hotelOpens('/admin/accounting/bills') && (
          <Panel title="Recent Bills" icon={ReceiptText} className="lg:col-span-7"
            action={<Link to="/admin/accounting/bills" className="text-sm font-medium text-zinc-900 hover:underline">All bills →</Link>}>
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
                          ? <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-xs font-semibold text-white">Posted</span>
                          : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Waiting</span>}</td>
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
                <Link key={a.to} to={a.to} className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 p-3 text-center text-sm font-medium text-slate-800 transition hover:border-zinc-400 hover:shadow-sm">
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
