import { Fragment, useMemo, useState } from 'react'
import { CheckCircle2, Building, ListTree, Save } from 'lucide-react'
import { Button, Card, inputCls } from './ui'
import { Big, Summary, Tile, downloadCsv, money } from './report'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { OWN_OUTLET, BRANCHES, branchName } from '../data/mock'
import { BANK_LEDGER, imprestLedger } from '../data/books'
import { addManualVoucher, deleteManualVoucher, ledgerKey, type ManualVoucher } from '../data/ledgerStore'
import { moneyLines, monthName, type Data, type Scope } from '../data/analytics'
import { FIXED_HEADS, HEADS, VARIABLE_HEADS, byNature, defaultHead, misPnl, saveMisLayout, useMisLayout, type Head, type Mis } from '../data/mis'

const pct = (v: number, of: number) => (of ? ((v / of) * 100).toFixed(1) + '%' : '—')

/* ---------- Monthly expenses paid from the bank (fixed: salary, bonus, rent, remuneration · variable: current, water) ---------- */

const FIXED_FIELDS = [
  { key: 'salary', ledger: 'Salary', label: 'Salary (paid from bank)', kind: 'fixed' },
  { key: 'bonus', ledger: 'Bonus', label: 'Bonus', kind: 'fixed' },
  { key: 'rentOutlet', ledger: 'Rent - Outlet', label: 'Rent – outlet', kind: 'fixed' },
  { key: 'rentKitchen', ledger: 'Rent - Kitchen', label: 'Rent – kitchen', kind: 'fixed' },
  { key: 'rentStaff', ledger: 'Rent - Staff Room', label: 'Rent – staff room', kind: 'fixed' },
  { key: 'remuneration', ledger: 'Remuneration', label: 'Remuneration', kind: 'fixed' },
  { key: 'electricity', ledger: 'Electricity', label: 'Current bill (electricity)', kind: 'variable' },
  { key: 'water', ledger: 'Water Charges', label: 'Water bill', kind: 'variable' },
  { key: 'interest', ledger: 'Interest on Unsecured Loans', label: 'Interest on loans', kind: 'finance' },
  { key: 'bankCharges', ledger: 'Bank Charges', label: 'Bank charges', kind: 'finance' },
] as const
const monthEnd = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).toLocaleDateString('en-CA')
const fixedId = (branch: string, month: string, key: string) => `fixed-${branch}-${month}-${key}`

function FixedCostsForm({ d, month, branch }: { d: Data; month: string; branch: string }) {
  const auth = useAuth()
  const [b, setB] = useState(branch || OWN_OUTLET || 'B1')
  const [m, setM] = useState(month || new Date().toLocaleDateString('en-CA').slice(0, 7))
  const [paidFrom, setPaidFrom] = useState<'bank' | 'cash'>('bank')
  const existing = (key: string) => d.manual.find((v) => v.id === fixedId(b, m, key))
  const [vals, setVals] = useState<Record<string, string>>({})
  const [done, setDone] = useState<string | null>(null)
  const value = (key: string) => vals[`${b}|${m}|${key}`] ?? (existing(key)?.amount ? String(existing(key)!.amount) : '')

  const save = () => {
    const now = new Date().toISOString()
    let n = 0
    for (const f of FIXED_FIELDS) {
      const id = fixedId(b, m, f.key)
      const amount = Number(value(f.key)) || 0
      if (d.manual.some((v) => v.id === id)) deleteManualVoucher(id)
      if (!amount) continue
      const v: ManualVoucher = {
        id, type: 'Payment', date: monthEnd(m), branch: b, amount, drLedger: f.ledger,
        crLedger: paidFrom === 'bank' ? BANK_LEDGER : imprestLedger(b),
        narration: `${f.label} for ${monthName(m)}`, addedBy: auth.email ?? 'Demo user', addedAt: now,
      }
      addManualVoucher(v)
      n++
    }
    setVals({})
    setDone(`Saved ${n} monthly expense(s) for ${branchName(b)}, ${monthName(m)}. They are in Account Books as Payment vouchers dated ${monthEnd(m)}.`)
  }

  return (
    <Card title={<span className="flex items-center gap-2"><Building size={16} /> Monthly expenses</span>} className="mt-4">
      <p className="mb-3 text-sm text-slate-500">Paid from the bank once a month, so they aren't in the Imprest Book. Enter them per outlet. Salary paid from the outlet's cash is already in its Imprest Book: enter only what the bank paid.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="text-xs font-medium text-slate-600">Outlet
          <select className={inputCls + ' mt-1'} value={b} onChange={(e) => { setB(e.target.value); setDone(null) }}>{BRANCHES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label className="text-xs font-medium text-slate-600">Month
          <input type="month" className={inputCls + ' mt-1'} value={m} onChange={(e) => { if (e.target.value) { setM(e.target.value); setDone(null) } }} /></label>
        <label className="text-xs font-medium text-slate-600">Paid from
          <select className={inputCls + ' mt-1'} value={paidFrom} onChange={(e) => setPaidFrom(e.target.value as 'bank' | 'cash')}><option value="bank">Bank</option><option value="cash">Branch cash (imprest)</option></select></label>
      </div>
      {(['fixed', 'variable', 'finance'] as const).map((kind) => (
        <div key={kind} className="mt-3">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{kind === 'fixed' ? 'Monthly fixed expenses' : kind === 'variable' ? 'Monthly variable expenses' : 'Finance cost'}</p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {FIXED_FIELDS.filter((f) => f.kind === kind).map((f) => (
              <label key={f.key} className="text-xs font-medium text-slate-600">{f.label}
                <input type="number" min="0" step="0.01" aria-label={f.label} className={inputCls + ' mt-1 text-right tabular-nums'} placeholder="0"
                  value={value(f.key)} onChange={(e) => { setVals({ ...vals, [`${b}|${m}|${f.key}`]: e.target.value }); setDone(null) }} />
              </label>
            ))}
          </div>
        </div>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button icon={Save} onClick={save}>Save monthly expenses</Button>
        {done && <span className="flex items-center gap-1.5 text-sm text-emerald-700"><CheckCircle2 size={15} /> {done}</span>}
      </div>
    </Card>
  )
}

/* ---------- Where each ledger goes ---------- */

function LedgerSorting({ d }: { d: Data }) {
  const { role } = useApp()
  const map = useMisLayout()
  const [draft, setDraft] = useState<Record<string, Head> | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const current = draft ?? map
  const ledgers = useMemo(() => {
    const seen = new Map<string, { ledger: string; type: 'expense' | 'purchase' | 'salary' }>()
    for (const l of moneyLines(d, {})) if (!seen.has(ledgerKey(l.ledger))) seen.set(ledgerKey(l.ledger), { ledger: l.ledger, type: l.type })
    return [...seen.values()].sort((a, b) => a.ledger.localeCompare(b.ledger))
  }, [d])
  const admin = role === 'admin'

  return (
    <Card title={<span className="flex items-center gap-2"><ListTree size={16} /> Where each ledger goes</span>} className="mt-4" pad={false}>
      <p className="px-4 pt-3 text-sm text-slate-500">{admin ? 'Change a heading and save. It applies to everyone.' : 'Set by an admin.'} Ledgers not changed use the usual rule (shown as “usual”).</p>
      <div className="grid grid-cols-1 gap-x-6 px-4 py-3 sm:grid-cols-2 xl:grid-cols-3">
        {ledgers.map((l) => {
          const k = ledgerKey(l.ledger)
          const h = current[k] ?? defaultHead(l)
          return (
            <label key={k} className="flex items-center justify-between gap-2 border-b border-slate-100 py-1.5 text-sm">
              <span className="min-w-0 truncate" title={l.ledger}>{l.ledger}</span>
              <select aria-label={`Heading for ${l.ledger}`} disabled={!admin} className="shrink-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                value={h} onChange={(e) => { setDraft({ ...current, [k]: e.target.value as Head }); setMsg(null) }}>
                {(Object.keys(HEADS) as Head[]).map((x) => <option key={x} value={x}>{HEADS[x].label}{x === defaultHead(l) ? ' (usual)' : ''}</option>)}
              </select>
            </label>
          )
        })}
        {!ledgers.length && <p className="text-sm text-slate-500">No expense ledgers yet.</p>}
      </div>
      {admin && (
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3">
          <Button icon={Save} disabled={!draft || busy} onClick={() => { setBusy(true); saveMisLayout(draft!).then(() => { setDraft(null); setMsg('Saved for everyone.') }).catch((e: Error) => setMsg(e.message)).finally(() => setBusy(false)) }}>
            {busy ? 'Saving…' : 'Save headings'}
          </Button>
          {draft && <Button variant="ghost" onClick={() => setDraft(null)}>Undo changes</Button>}
          {msg && <span className="text-sm text-slate-600">{msg}</span>}
        </div>
      )}
    </Card>
  )
}

/* ---------- The MIS statement ---------- */

type Row = { label: string; get: (m: Mis) => number; kind: 'head' | 'line' | 'sub' | 'total' | 'grand'; minus?: boolean; indent?: 1 | 2 }

export default function MisReport({ d, scope }: { d: Data; scope: Scope }) {
  const { can } = useApp()
  const map = useMisLayout()
  const [view, setView] = useState<'mis' | 'nature'>(() => { try { return localStorage.getItem('prisim.misView') === 'nature' ? 'nature' : 'mis' } catch { return 'mis' } })
  const pickView = (v: 'mis' | 'nature') => { setView(v); try { localStorage.setItem('prisim.misView', v) } catch { /* ignore */ } }
  const all = misPnl(d, scope, map)
  // One column per outlet that has figures (when looking at all branches).
  const outlets = scope.branch ? [] : BRANCHES.map((b) => ({ b, m: misPnl(d, { ...scope, branch: b.id }, map) })).filter((x) => x.m.sales || x.m.lines.length)
  const cols = outlets.length > 1 ? outlets : []

  // Rows: every ledger that appears anywhere in the period, under its heading.
  const names = (pick: (m: Mis) => { k: string }[]) => [...new Set([all, ...outlets.map((o) => o.m)].flatMap((m) => pick(m).map((x) => x.k)))]
  const find = (list: { k: string; v: number }[], k: string) => list.find((x) => x.k === k)?.v ?? 0
  // Each head on its own line (always, so a month without rent shows ₹0 rent), with its ledgers under it.
  const headRows = (key: 'fixedHeads' | 'variableHeads', heads: Head[]): Row[] => heads.flatMap((h) => {
    const of = (m: Mis) => m[key].find((x) => x.h === h)!
    const ks = names((m) => of(m).items)
    if (!ks.length && (h === 'fixed' || h === 'variable')) return []
    const single = ks.length === 1 && ks[0].toLowerCase() === HEADS[h].label.toLowerCase()
    return [
      { label: HEADS[h].label, get: (m: Mis) => -of(m).v, kind: 'line' as const, indent: 1 as const, minus: true },
      ...(single ? [] : ks.map((k) => ({ label: k, get: (m: Mis) => -find(of(m).items, k), kind: 'line' as const, indent: 2 as const, minus: true }))),
    ]
  })
  const salesRows: Row[] = [
    { label: 'Sales', get: () => 0, kind: 'head' },
    { label: 'Dine-in (cash + UPI): Item Amount (excl)', get: (m) => m.dineIn, kind: 'line', indent: 1 },
    { label: 'Online (Swiggy, Zomato, others): Item Amount (excl)', get: (m) => m.online, kind: 'line', indent: 1 },
    { label: 'Container charges', get: (m) => m.container, kind: 'line', indent: 1 },
    ...(all.roundOff ? [{ label: 'Round off', get: (m: Mis) => m.roundOff, kind: 'line' as const, indent: 1 as const }] : []),
    { label: 'Less: settlement discounts', get: (m) => -m.discount, kind: 'line', indent: 1, minus: true },
    ...(all.voucherSales ? [{ label: 'Sales vouchers (Gateway)', get: (m: Mis) => m.voucherSales, kind: 'line' as const, indent: 1 as const, minus: all.voucherSales < 0 }] : []),
    { label: 'Revenue from operations (net sales)', get: (m) => m.sales, kind: 'total' },
  ]
  // By nature: each section's heads, each head with its ledgers under it.
  const nat = (m: Mis) => byNature(m, map)
  const natRows = (key: 'cogs' | 'indirect' | 'finance'): Row[] => {
    const heads = nat(all)[key].map((x) => x.h)
    return heads.flatMap((h) => {
      const of = (m: Mis) => nat(m)[key].find((x) => x.h === h)!
      const ks = names((m) => of(m).items)
      if (!ks.length) return []
      const label = of(all).label
      return [
        { label, get: (m: Mis) => -of(m).v, kind: 'line' as const, indent: 1 as const, minus: true },
        ...(ks.length === 1 && ks[0].toLowerCase() === label.toLowerCase() ? [] : ks.map((k) => ({ label: k, get: (m: Mis) => -find(of(m).items, k), kind: 'line' as const, indent: 2 as const, minus: true }))),
      ]
    })
  }
  const natureRows: Row[] = [
    ...salesRows,
    { label: 'Less: Direct expenses (cost of goods sold)', get: () => 0, kind: 'head' },
    ...natRows('cogs'),
    { label: 'Total cost of goods sold', get: (m) => -nat(m).cogsT, kind: 'sub', minus: true },
    { label: 'Gross profit', get: (m) => nat(m).grossProfit, kind: 'total' },
    { label: 'Less: Indirect expenses (SG&A)', get: () => 0, kind: 'head' },
    ...natRows('indirect'),
    { label: 'Total indirect expenses', get: (m) => -nat(m).indirectT, kind: 'sub', minus: true },
    ...(all.otherIncome ? [{ label: 'Add: Other income', get: (m: Mis) => m.otherIncome, kind: 'sub' as const, minus: all.otherIncome < 0 }] : []),
    { label: 'Operating profit (before finance cost)', get: (m) => nat(m).operating, kind: 'total' },
    { label: 'Less: Finance cost', get: () => 0, kind: 'head' },
    ...natRows('finance'),
    { label: 'Total finance cost', get: (m) => -nat(m).financeT, kind: 'sub', minus: true },
    { label: 'Net profit', get: (m) => nat(m).net, kind: 'grand' },
  ]
  const misRows: Row[] = [
    { label: 'Sales', get: () => 0, kind: 'head' },
    { label: 'Dine-in (cash + UPI): Item Amount (excl)', get: (m) => m.dineIn, kind: 'line', indent: 1 },
    { label: 'Online (Swiggy, Zomato, others): Item Amount (excl)', get: (m) => m.online, kind: 'line', indent: 1 },
    { label: 'Container charges', get: (m) => m.container, kind: 'line', indent: 1 },
    ...(all.roundOff ? [{ label: 'Round off', get: (m: Mis) => m.roundOff, kind: 'line' as const, indent: 1 as const }] : []),
    { label: 'Less: settlement discounts', get: (m) => -m.discount, kind: 'line', indent: 1, minus: true },
    ...(all.voucherSales ? [{ label: 'Sales vouchers (Gateway)', get: (m: Mis) => m.voucherSales, kind: 'line' as const, indent: 1 as const, minus: all.voucherSales < 0 }] : []),
    { label: 'Net sales', get: (m) => m.sales, kind: 'total' },
    { label: 'Less: Food cost', get: () => 0, kind: 'head' },
    ...names((m) => m.foodItems).map((k) => ({ label: k, get: (m: Mis) => -find(m.foodItems, k), kind: 'line' as const, indent: 1 as const, minus: true })),
    { label: 'Total food cost', get: (m) => -m.food, kind: 'sub', minus: true },
    { label: 'Gross margin', get: (m) => m.gross, kind: 'total' },
    { label: 'Less: Monthly fixed expenses', get: () => 0, kind: 'head' },
    ...headRows('fixedHeads', FIXED_HEADS),
    { label: 'Total monthly fixed expenses', get: (m) => -m.fixed, kind: 'sub', minus: true },
    { label: 'Less: Monthly variable expenses', get: () => 0, kind: 'head' },
    ...headRows('variableHeads', VARIABLE_HEADS),
    { label: 'Total monthly variable expenses', get: (m) => -m.variable, kind: 'sub', minus: true },
    ...(names((m) => m.financeItems).length ? [
      { label: 'Less: Finance cost', get: () => 0, kind: 'head' as const },
      ...names((m) => m.financeItems).map((k) => ({ label: k, get: (m: Mis) => -find(m.financeItems, k), kind: 'line' as const, indent: 1 as const, minus: true })),
      { label: 'Total finance cost', get: (m: Mis) => -m.finance, kind: 'sub' as const, minus: true },
    ] : []),
    ...(all.otherIncome ? [{ label: 'Add: Other income (from Account Books)', get: (m: Mis) => m.otherIncome, kind: 'sub' as const, minus: all.otherIncome < 0 }] : []),
    { label: 'Net profit', get: (m) => m.net, kind: 'grand' },
  ]
  const rows = view === 'nature' ? natureRows : misRows

  const csv = () => downloadCsv(`PRISIM-${view === 'nature' ? 'PnL-by-nature' : 'MIS'}-${scope.month || 'all'}${scope.branch ? '-' + branchName(scope.branch) : ''}.csv`, [
    ['Particulars', 'Total', '% of sales', ...cols.map((c) => c.b.name)],
    ...rows.map((r) => [r.label, r.kind === 'head' ? '' : r.get(all), r.kind === 'head' ? '' : pct(r.get(all), all.sales), ...cols.map((c) => (r.kind === 'head' ? '' : r.get(c.m)))]),
  ])
  const cell = (v: number, r: Row) => (r.kind === 'head' ? '' : v === 0 && r.kind === 'line' ? '–' : money(v, false))

  return (
    <>
      <Summary points={[
        <>Net sales <Big>{money(all.sales)}</Big>: dine-in {money(all.dineIn)}, online {money(all.online)}{all.sales ? ` (${pct(all.online, all.dineIn + all.online)} online)` : ''}.</>,
        <>After food cost of <Big>{money(all.food)}</Big> ({pct(all.food, all.sales)}), the gross margin is <Big>{money(all.gross)}</Big> ({pct(all.gross, all.sales)}).</>,
        <>Monthly fixed expenses <Big>{money(all.fixed)}</Big> ({pct(all.fixed, all.sales)}: salary {money(all.fixedHeads.find((x) => x.h === 'salary')!.v)}, bonus {money(all.fixedHeads.find((x) => x.h === 'bonus')!.v)}, rent {money(all.fixedHeads.find((x) => x.h === 'rent')!.v)}, remuneration {money(all.fixedHeads.find((x) => x.h === 'remuneration')!.v)}) and monthly variable expenses <Big>{money(all.variable)}</Big> ({pct(all.variable, all.sales)}: current bill {money(all.variableHeads.find((x) => x.h === 'electricity')!.v)}, water bill {money(all.variableHeads.find((x) => x.h === 'water')!.v)}) leave a net {all.net >= 0 ? 'profit' : 'loss'} of <Big>{money(Math.abs(all.net))}</Big>.</>,
        !all.fixedHeads.find((x) => x.h === 'rent')!.v ? <>No rent entered for this period yet. Add it below under <Big>Monthly expenses</Big>.</> : null,
      ].filter(Boolean)} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Net sales" value={money(all.sales)} note={`${all.days} day(s)`} />
        <Tile label="Gross margin" value={money(all.gross)} note={`${pct(all.gross, all.sales)} of sales`} tone={all.gross >= 0 ? 'green' : 'red'} />
        <Tile label="Monthly expenses" value={money(all.fixed + all.variable)} note={`fixed ${money(all.fixed)} · variable ${money(all.variable)}`} />
        <Tile label={all.net >= 0 ? 'Net profit' : 'Net loss'} value={money(all.net)} note={`${pct(all.net, all.sales)} of sales`} tone={all.net >= 0 ? 'green' : 'red'} />
      </div>

      <Card title={`${view === 'nature' ? 'Profit & Loss by nature' : 'MIS Profit & Loss'}${scope.branch ? ` · ${branchName(scope.branch)}` : ''}`} className="mt-4" pad={false}
        actions={<div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg ring-1 ring-slate-300" role="radiogroup" aria-label="P&L view">
            {([['mis', 'MIS (fixed / variable)'], ['nature', 'By nature (Direct / Indirect / Finance)']] as const).map(([v, l]) => (
              <button key={v} role="radio" aria-checked={view === v} onClick={() => pickView(v)} className={`px-2.5 py-1 text-xs font-medium first:rounded-l-lg last:rounded-r-lg ${view === v ? 'bg-[#7a2228] text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{l}</button>
            ))}
          </div>
          <button className="text-xs font-medium text-[#7a2228] hover:underline" onClick={csv}>Download</button>
        </div>}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" style={{ minWidth: 560 + cols.length * 120 }}>
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="sticky left-0 bg-slate-50 px-4 py-2 text-left font-medium">Particulars</th>
                <th className="px-4 text-right font-medium">{cols.length ? 'All outlets' : 'Amount'}</th>
                <th className="px-4 text-right font-medium">% of sales</th>
                {cols.map((c) => <th key={c.b.id} className="px-4 text-right font-medium">{c.b.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <Fragment key={i}>
                  {r.kind === 'head' ? (
                    <tr><td colSpan={3 + cols.length} className="px-4 pb-1 pt-4 text-xs font-bold uppercase tracking-wide text-[#7a2228]">{r.label}</td></tr>
                  ) : (
                    <tr className={r.kind === 'grand' ? 'bg-[#fdf8ee] text-base font-bold' : r.kind === 'total' ? 'border-t border-slate-300 bg-slate-50 font-bold' : r.kind === 'sub' ? 'border-t border-slate-200 font-semibold' : r.indent === 1 && r.minus && rows[i + 1]?.indent === 2 ? 'font-medium' : ''}>
                      <td className={`sticky left-0 bg-inherit px-4 py-1.5 ${r.indent === 2 ? 'pl-12 text-slate-500' : r.indent === 1 ? 'pl-8 text-slate-700' : ''}`}>{r.label}</td>
                      <td className={`px-4 text-right tabular-nums ${(r.kind === 'total' || r.kind === 'grand') && r.get(all) < 0 ? 'text-rose-600' : ''}`}>{cell(r.get(all), r)}</td>
                      <td className="px-4 text-right tabular-nums text-slate-500">{r.get(all) ? pct(Math.abs(r.get(all)), all.sales) : ''}</td>
                      {cols.map((c) => <td key={c.b.id} className={`px-4 text-right tabular-nums ${(r.kind === 'total' || r.kind === 'grand') && r.get(c.m) < 0 ? 'text-rose-600' : ''}`}>{cell(r.get(c.m), r)}</td>)}
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
          {view === 'nature' ? 'Direct expenses (cost of goods sold): food, salaries & bonus, rent, electricity, water. Indirect (SG&A): payment to directors and other running costs. Finance cost: interest on loans and bank charges. Change where a ledger goes under “Where each ledger goes”. ' : ''}Dine-in and online are split by how each day was paid in the Imprest Book. Food cost includes transport inward (freight / hamali).
          GST is left out (collected for and claimed from the government).
        </p>
      </Card>

      {can('accounts', 'create') && <FixedCostsForm d={d} month={scope.month ?? ''} branch={scope.branch ?? ''} />}
      <LedgerSorting d={d} />
    </>
  )
}
