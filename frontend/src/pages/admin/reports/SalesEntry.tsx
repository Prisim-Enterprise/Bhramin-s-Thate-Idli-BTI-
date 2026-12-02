import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import { ReportHeader, Tile, downloadCsv, money } from '../../../components/report'
import { Badge, Card } from '../../../components/ui'
import { billTotal, cashIn, niceDate, type DayEntry } from '../../../data/entries'
import { BRANCHES, branchName, inr } from '../../../data/mock'
import { monthName } from '../../../data/analytics'
import { useBooks } from '../tally/useBooks'
import type { Voucher } from '../../../data/books'

// Sales Entry: the day's sale entry for an outlet, with every calculation shown.
//   1. What the customers paid for: food + container + CGST + SGST − discount + round off = bills
//   2. Who is holding that money: Mobikwik, Swiggy, Zomato, Rapido, and the cash left at the counter
//   3. The journal exactly as posted in the books, debits equal to credits
// The figures come from the outlet's Imprest Book (or its POS day, at outlets billing on the POS).

const r2 = (n: number) => Math.round(n * 100) / 100
const GST = 0.05
const TOL = 1

type Row = { e: DayEntry; bill: number; cash: number; v: Voucher | null; pos: Voucher | null; dr: number; cr: number }

export default function SalesEntry() {
  const books = useBooks()
  const entries = books.entries
  const months = useMemo(() => [...new Set(entries.map((e) => e.date.slice(0, 7)))].sort().reverse(), [entries])
  const [month, setMonth] = useState<string | null>(null)
  const m = month ?? months[0] ?? ''
  const [branch, setBranch] = useState('')
  const [pick, setPick] = useState<string | null>(null)

  const rows: Row[] = useMemo(() => entries.filter((e) => e.date.startsWith(m) && (!branch || e.branch === branch)).map((e) => {
    const v = books.vouchers.find((x) => x.id === e.id + ':s') ?? null
    const pos = books.vouchers.find((x) => x.id === `m:pos-${e.branch}-${e.date}`) ?? null
    const post = v ?? pos
    const dr = r2((post?.postings ?? []).reduce((t, p) => t + p.dr, 0)), cr = r2((post?.postings ?? []).reduce((t, p) => t + p.cr, 0))
    return { e, bill: r2(billTotal(e)), cash: r2(cashIn(e)), v, pos, dr, cr }
  }).sort((a, b) => b.e.date.localeCompare(a.e.date) || branchName(a.e.branch).localeCompare(branchName(b.e.branch))), [entries, books.vouchers, m, branch])
  const sel = rows.find((r) => r.e.id === pick) ?? rows[0] ?? null

  const sum = (f: (r: Row) => number) => r2(rows.reduce((t, r) => t + f(r), 0))
  const off = rows.filter((r) => Math.abs(r.dr - r.cr) > 0.01 || !gstOk(r.e))
  const csv = () => downloadCsv(`BTI-Sales-Entry-${m}${branch ? '-' + branchName(branch) : ''}.csv`, [
    ['Date', 'Outlet', 'Food (excl)', 'Container', 'CGST', 'SGST', 'Discount', 'Round off', 'Bill total', 'Mobikwik', 'Swiggy', 'Zomato', 'Rapido', 'Cash', 'Debits', 'Credits', 'Balanced'],
    ...rows.map((r) => [r.e.date, branchName(r.e.branch), r.e.sales, r.e.container, r.e.cgst, r.e.sgst, r.e.discount, r.e.roundOff, r.bill, r.e.mobikwik, r.e.swiggy, r.e.zomato, r.e.rapido, r.cash, r.dr, r.cr, Math.abs(r.dr - r.cr) <= 0.01 ? 'yes' : 'no']),
  ])
  const s = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700'

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader title="Sales Entry" period={`${m ? monthName(m) : 'No entries yet'}${branch ? ` · ${branchName(branch)}` : ''} · every calculation of the daily sale entry`} onCsv={rows.length ? csv : undefined} actions={<>
        <select aria-label="Month" className={s} value={m} onChange={(e) => { setMonth(e.target.value); setPick(null) }}>{months.map((x) => <option key={x} value={x}>{monthName(x)}</option>)}</select>
        <select aria-label="Outlet" className={s} value={branch} onChange={(e) => { setBranch(e.target.value); setPick(null) }}><option value="">All outlets</option>{BRANCHES.filter((b) => b.id !== 'CK').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      </>} />

      {!rows.length ? (
        <Card><p className="py-8 text-center text-sm text-slate-500">No sale entries yet. They come from the Imprest Books uploaded on <Link to="/admin/accounting" className="font-medium text-[#7a2228] underline">Accounting</Link>, or from POS days.</p></Card>
      ) : (<>
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Billed to customers" value={money(sum((r) => r.bill))} note={`${rows.length} outlet-day(s)`} />
          <Tile label="Output CGST + SGST" value={money(sum((r) => r.e.cgst + r.e.sgst))} note={`CGST ${money(sum((r) => r.e.cgst))} · SGST ${money(sum((r) => r.e.sgst))}`} />
          <Tile label="Held by Mobikwik and the apps" value={money(sum((r) => r.e.mobikwik + r.e.swiggy + r.e.zomato + r.e.rapido))} note={`cash at the counter ${money(sum((r) => r.cash))}`} />
          <Tile label="Entries that balance" value={`${rows.length - off.length} of ${rows.length}`} note={off.length ? 'see the red rows below' : 'debits = credits, GST is 5% on every day'} tone={off.length ? 'red' : 'green'} />
        </div>

        {sel && <Day r={sel} />}

        <Card title={`Every day · ${monthName(m)}`} className="mt-5" pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-sm" data-testid="sales-entry-days">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>{['Date', 'Outlet', 'Food (excl)', 'Container', 'CGST', 'SGST', 'Discount', 'Round off', 'Bill total', 'Mobikwik', 'Swiggy', 'Zomato', 'Rapido', 'Cash', 'Dr = Cr'].map((h, i) => <th key={h} className={`px-3 py-2.5 font-semibold ${i > 1 ? 'text-right' : ''}`}>{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:tabular-nums">
                {rows.map((r) => {
                  const ok = Math.abs(r.dr - r.cr) <= 0.01 && gstOk(r.e)
                  return (
                    <tr key={r.e.id} data-testid="sales-entry-day" onClick={() => setPick(r.e.id)} className={`cursor-pointer ${sel?.e.id === r.e.id ? 'bg-[#fbf3e4]' : ok ? 'hover:bg-slate-50' : 'bg-rose-50/50 hover:bg-rose-50'}`}>
                      <td className="whitespace-nowrap">{niceDate(r.e.date)}</td>
                      <td className="whitespace-nowrap">{branchName(r.e.branch)}</td>
                      {[r.e.sales, r.e.container, r.e.cgst, r.e.sgst].map((v, i) => <td key={i} className="text-right">{inr(v)}</td>)}
                      <td className="text-right text-rose-700">{r.e.discount ? '−' + inr(r.e.discount) : '—'}</td>
                      <td className="text-right">{inr(r.e.roundOff)}</td>
                      <td className="text-right font-semibold">{inr(r.bill)}</td>
                      {[r.e.mobikwik, r.e.swiggy, r.e.zomato, r.e.rapido, r.cash].map((v, i) => <td key={i} className="text-right">{inr(v)}</td>)}
                      <td className="text-right">{ok ? <span className="text-emerald-700">✓ {inr(r.dr)}</span> : <Badge tone="red">check</Badge>}</td>
                    </tr>
                  )
                })}
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={2}>Total</td>
                  {[sum((r) => r.e.sales), sum((r) => r.e.container), sum((r) => r.e.cgst), sum((r) => r.e.sgst)].map((v, i) => <td key={i} className="text-right">{inr(v)}</td>)}
                  <td className="text-right text-rose-700">−{inr(sum((r) => r.e.discount))}</td><td className="text-right">{inr(sum((r) => r.e.roundOff))}</td><td className="text-right">{inr(sum((r) => r.bill))}</td>
                  {[sum((r) => r.e.mobikwik), sum((r) => r.e.swiggy), sum((r) => r.e.zomato), sum((r) => r.e.rapido), sum((r) => r.cash)].map((v, i) => <td key={i} className="text-right">{inr(v)}</td>)}
                  <td className="text-right">{inr(sum((r) => r.dr))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Click a day to see its calculation above. A red row means the entry doesn’t balance, or its GST is more than a few rupees away from 5% of food + container − discount (small gaps are rounding on each bill).</p>
        </Card>
      </>)}
    </div>
  )
}

/** GST on the bill less 5% of what it is charged on (food + container − discount). Should be about ₹0. */
function gstDiff(e: DayEntry) { return r2(e.cgst + e.sgst - (e.sales + e.container - e.discount) * GST) }
/** GST is rounded on every bill, so a day's total can be off by a few rupees: up to 0.2% of the GST (at least ₹1) is normal. */
const gstOk = (e: DayEntry) => Math.abs(gstDiff(e)) <= Math.max(TOL, (e.cgst + e.sgst) * 0.002)

function Bar({ label, v, max, tone, minus }: { label: string; v: number; max: number; tone: string; minus?: boolean }) {
  return (
    <div className="grid grid-cols-[9.5rem_minmax(0,1fr)_7.5rem] items-center gap-3 text-sm">
      <span className="text-slate-700">{label}</span>
      <span className="h-5 rounded" style={{ width: `${Math.max(1.5, (Math.abs(v) / (max || 1)) * 100)}%`, background: minus ? 'repeating-linear-gradient(135deg,#e85a45 0 5px,transparent 5px 9px)' : tone, border: minus ? '1px solid #e85a45' : undefined }} />
      <span className={`text-right tabular-nums ${minus ? 'text-rose-700' : ''}`}>{minus ? '−' : ''}{inr(Math.abs(v))}</span>
    </div>
  )
}

function Day({ r }: { r: Row }) {
  const e = r.e
  const base = r2(e.sales + e.container - e.discount)
  const diff = gstDiff(e)
  const containerGst = r2(e.container * GST)
  const parts = [
    { label: 'Food (excl)', v: e.sales, tone: '#2457c5' }, { label: 'Container charges', v: e.container, tone: '#5b84dc' },
    { label: 'CGST 2.5%', v: e.cgst, tone: '#8fb2ff' }, { label: 'SGST 2.5%', v: e.sgst, tone: '#a9c3fb' },
    { label: 'Discount', v: e.discount, tone: '', minus: true }, { label: 'Round off', v: e.roundOff, tone: '#b9cdf5', minus: e.roundOff < 0 },
  ].filter((x) => x.v)
  const who = [
    { label: 'Mobikwik (UPI, card)', v: e.mobikwik, tone: '#ffb400' }, { label: 'Swiggy', v: e.swiggy, tone: '#fc8019' }, { label: 'Zomato', v: e.zomato, tone: '#e23744' },
    { label: 'Rapido', v: e.rapido, tone: '#f9c700' }, { label: 'Cash at the counter', v: r.cash, tone: '#2f9e6f' },
  ].filter((x) => x.v)
  const postings = (r.v ?? r.pos)?.postings ?? []
  const dr = postings.filter((p) => p.dr), cr = postings.filter((p) => p.cr)
  const balanced = Math.abs(r.dr - r.cr) <= 0.01
  return (
    <section data-testid="sales-entry-detail" className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Card title={`${branchName(e.branch)} · ${niceDate(e.date)}`}>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">1 · What the customers paid for</p>
        <div className="space-y-1.5">
          {parts.map((p) => <Bar key={p.label} {...p} max={e.sales} />)}
          <div className="grid grid-cols-[9.5rem_minmax(0,1fr)_7.5rem] border-t-2 border-slate-800 pt-1.5 text-sm font-semibold"><span>Bill total</span><span /><span className="text-right tabular-nums">{inr(r.bill)}</span></div>
        </div>
        <div className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${gstOk(e) ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
          {gstOk(e) ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
          <span>GST check: 5% of (food {inr(e.sales)} + container {inr(e.container)} − discount {inr(e.discount)} = {inr(base)}) is {inr(r2(base * GST))}; the bill has {inr(r2(e.cgst + e.sgst))} (CGST {inr(e.cgst)} + SGST {inr(e.sgst)}){Math.abs(diff) <= 0.01 ? ' ✓' : gstOk(e) ? ` ✓ (${inr(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}: GST is rounded on every bill)` : `, ${inr(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}: check the Imprest Book`}. Of it, {inr(containerGst)} is GST on the containers.</span>
        </div>

        <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">2 · Who is holding that money</p>
        <div className="space-y-1.5">
          {who.map((p) => <Bar key={p.label} {...p} max={Math.max(...who.map((x) => x.v))} />)}
          <div className="grid grid-cols-[9.5rem_minmax(0,1fr)_7.5rem] border-t-2 border-slate-800 pt-1.5 text-sm font-semibold"><span>Bill total</span><span /><span className="text-right tabular-nums">{inr(r.bill)}</span></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Cash is what is left: bill total {inr(r.bill)} − Mobikwik − Swiggy − Zomato − Rapido = {inr(r.cash)}.</p>
      </Card>

      <Card title="3 · The entry in the books">
        {r.pos && !r.v && <p className="mb-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">This outlet bills on the POS: the sale entry comes from its POS day. The Imprest Book’s sale entry is not posted, so the sales are not counted twice.</p>}
        {postings.length ? (<>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="sales-entry-journal">
              <thead className="text-xs uppercase text-slate-500"><tr><th className="w-10 py-1.5 text-left font-semibold" /><th className="py-1.5 text-left font-semibold">Ledger</th><th className="py-1.5 text-right font-semibold">Debit</th><th className="py-1.5 text-right font-semibold">Credit</th></tr></thead>
              <tbody className="divide-y divide-slate-100 [&_td]:py-1.5 [&_td]:tabular-nums">
                {[...dr, ...cr].map((p, i) => (
                  <tr key={i}><td><span className={`rounded px-1.5 py-0.5 text-[11px] font-bold text-white ${p.dr ? 'bg-[#00634f]' : 'bg-[#2457c5]'}`}>{p.dr ? 'Dr' : 'Cr'}</span></td>
                    <td className={p.cr ? 'pl-4' : ''}>{p.ledger}</td><td className="text-right">{p.dr ? inr(p.dr) : ''}</td><td className="text-right">{p.cr ? inr(p.cr) : ''}</td></tr>
                ))}
                <tr className="border-t-2 border-slate-800 font-semibold"><td /><td>Total</td><td className="text-right">{inr(r.dr)}</td><td className="text-right">{inr(r.cr)}</td></tr>
              </tbody>
            </table>
          </div>
          <p className={`mt-3 flex items-center gap-2 text-sm font-medium ${balanced ? 'text-emerald-700' : 'text-rose-700'}`}>{balanced ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}{balanced ? `Debits ${inr(r.dr)} = Credits ${inr(r.cr)}: the entry is complete.` : `Debits ${inr(r.dr)} and credits ${inr(r.cr)} differ by ${inr(Math.abs(r.dr - r.cr))}.`}</p>
          <ul className="mt-3 space-y-1 text-xs text-slate-500">
            <li><b className="text-slate-700">Dr</b> Mobikwik, Swiggy, Zomato, Rapido: they collected the money and owe it to us until it reaches the bank.</li>
            <li><b className="text-slate-700">Dr</b> Discount (Settlement): money given up on bills, a cost. <b className="text-slate-700">Dr</b> Imprest: the cash kept at the counter.</li>
            <li><b className="text-slate-700">Cr</b> Sales (food without GST), Container Charges, Output CGST @ 2.5% and Output SGST @ 2.5% (paid to the government), Round Off.</li>
          </ul>
        </>) : <p className="text-sm text-slate-500">No sale entry posted for this day.</p>}
        <p className="mt-3 text-xs"><Link className="font-medium text-[#7a2228] underline" to={`/admin/accounting/books?book=ledger&ledger=${encodeURIComponent('Sales - ' + branchName(e.branch))}`}>Open the Sales ledger</Link></p>
      </Card>
    </section>
  )
}
