import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, AlertTriangle, Download, Loader2, Percent, RefreshCw, X } from 'lucide-react'
import { ReportHeader, Tile, downloadCsv, money } from '../../../components/report'
import { Badge, Button, Card } from '../../../components/ui'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { usePaySplits } from '../../../data/settlements'
import { salesTotals, usePos } from '../../../data/posStore'
import { postPosPeriod, posRuleOf } from '../../../data/posBooks'
import { moneyCheck, type MoneyCheck } from '../../../data/posMoney'
import type { PosDay } from '../../../lib/api'
import { billTotal, cashIn, niceDate, type DayEntry } from '../../../data/entries'
import { BRANCHES, branchName, inr } from '../../../data/mock'
import { monthName } from '../../../data/analytics'
import { useBooks } from '../tally/useBooks'
import type { Voucher } from '../../../data/books'
import type { ManualVoucher } from '../../../data/ledgerStore'

// Sales Entry: the day's sale entry for an outlet, with every calculation shown.
//   1. What the customers paid for: food + container + CGST + SGST − discount + round off = bills
//   2. Who is holding that money: Mobikwik, Swiggy, Zomato, Rapido, and the cash left at the counter
//   3. The journal exactly as posted in the books, debits equal to credits
//   4. The checks: Dr = Cr, GST 5%, POS cash vs the Imprest Book (short / excess), UPI and card vs the Mobikwik report,
//      and days missing their Imprest Book or their POS bills. POS days are posted to the books by themselves.
// The figures come from three places: the outlet's Imprest Book, its POS days, and ODC catering it sold
// (outsourced food is a purchase, not a sale, so it is not here). "One-click GST" shows GST month by month.
//   POS only outlets: the POS day is the sale entry (the Imprest Book's sale entry is not posted).
//   POS + Petpooja outlets: both are shown, each marked with where it came from.

const r2 = (n: number) => Math.round(n * 100) / 100
const GST = 0.05
const TOL = 1

// The figures of one sale entry, whichever source it came from.
type Fig = Pick<DayEntry, 'sales' | 'container' | 'cgst' | 'sgst' | 'discount' | 'roundOff' | 'mobikwik' | 'swiggy' | 'zomato' | 'rapido'>
type Source = 'Imprest Book' | 'POS' | 'ODC'
type Row = { id: string; date: string; branch: string; source: Source; held?: { label: string; v: number }[]; odc?: { party: string; withGst: boolean; items: string }; e: Fig; bill: number; cash: number; post: Voucher | null; dr: number; cr: number; bills?: number; mc?: MoneyCheck; mk?: { report: number; diff: number }; problems: string[] }
const monthEnd = (mo: string) => { const [y, mm] = mo.split('-').map(Number); return new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10) }
const indiaToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)

const amt = (v: Voucher, re: RegExp, side: 'dr' | 'cr') => r2(v.postings.filter((p) => re.test(p.ledger)).reduce((t, p) => t + p[side] - p[side === 'dr' ? 'cr' : 'dr'], 0))
/** A POS day's figures, read back from its journal. */
function posFig(v: Voucher): { f: Fig; cash: number } {
  const f: Fig = {
    sales: amt(v, /^Sales - /, 'cr'), container: amt(v, /^Container Charges$/, 'cr'), cgst: amt(v, /^Output CGST/, 'cr'), sgst: amt(v, /^Output SGST/, 'cr'),
    discount: amt(v, /^Discount Allowed$/, 'dr'), roundOff: amt(v, /^Round Off$/, 'cr'), mobikwik: amt(v, /^Mobikwik - /, 'dr'),
    swiggy: amt(v, /^Swiggy - /, 'dr'), zomato: amt(v, /^Zomato - /, 'dr'), rapido: amt(v, /^Rapido$/, 'dr'),
  }
  return { f, cash: amt(v, / - Imprest$/, 'dr') }
}

export default function SalesEntry() {
  const books = useBooks()
  const entries = books.entries
  const { can, outlet } = useApp()
  const auth = useAuth()
  const pos = usePos()
  const splits = usePaySplits()
  const months = useMemo(() => [...new Set([...entries.map((e) => e.date.slice(0, 7)), ...books.vouchers.filter((v) => v.id.startsWith('m:pos-') || v.id.startsWith('m:odc-')).map((v) => v.date.slice(0, 7))])].sort().reverse(), [entries, books.vouchers])
  const [month, setMonth] = useState<string | null>(null)
  const m = month ?? months[0] ?? ''
  const [branch, setBranch] = useState('')
  const [pick, setPick] = useState<string | null>(null)
  // The POS days of the month (cash, UPI and card apart), for the money checks.
  const [posDays, setPosDays] = useState<PosDay[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [gstOpen, setGstOpen] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const from = m ? m + '-01' : '', to = m ? (monthEnd(m) < indiaToday() ? monthEnd(m) : indiaToday()) : ''
  const loadPos = useCallback(async (post: boolean) => {
    if (!from) return
    try {
      if (post) {
        setBusy(true); setMsg(null)
        const { days, result: r } = await postPosPeriod(from, to, pos.config, auth.email ?? 'Demo user')
        setPosDays(days)
        const parts = [r.posted && `${r.posted} posted`, r.updated && `${r.updated} updated`, r.removed && `${r.removed} taken out`].filter(Boolean)
        setMsg({ ok: !r.unbalanced.length, text: (parts.length ? `POS sales: ${parts.join(', ')}.` : 'POS sales: the books were already up to date.') + (r.unbalanced.length ? ` Not posted (payments don’t equal the bills): ${r.unbalanced.join(', ')}.` : '') })
      } else setPosDays(await salesTotals(from, to, null))
    } catch (e) { setMsg({ ok: false, text: `Could not read the POS bills: ${e instanceof Error ? e.message : String(e)}` }) }
    setBusy(false)
  }, [from, to, pos.config, auth.email])
  useEffect(() => { void loadPos(false) }, [loadPos])

  const rows: Row[] = useMemo(() => {
    const inScope = (date: string, b: string) => date.startsWith(m) && (!branch || b === branch)
    const tot = (v: Voucher | null) => [r2((v?.postings ?? []).reduce((t, p) => t + p.dr, 0)), r2((v?.postings ?? []).reduce((t, p) => t + p.cr, 0))]
    const out: Row[] = []
    // Imprest Book days whose sale entry is posted (at POS-only outlets the POS day takes its place).
    for (const e of entries) {
      if (!inScope(e.date, e.branch)) continue
      const v = books.vouchers.find((x) => x.id === e.id + ':s') ?? null
      if (!v && books.vouchers.some((x) => x.id === `m:pos-${e.branch}-${e.date}`)) continue
      const [dr, cr] = tot(v)
      out.push({ id: e.id, date: e.date, branch: e.branch, source: 'Imprest Book', e, bill: r2(billTotal(e)), cash: r2(cashIn(e)), post: v, dr, cr, problems: [] })
    }
    // Every POS day (bills from the POS counter).
    for (const v of books.vouchers) {
      if (!v.id.startsWith('m:pos-') || !inScope(v.date, v.branch)) continue
      const { f, cash } = posFig(v)
      const [dr, cr] = tot(v)
      const bills = books.manual.find((x) => 'm:' + x.id === v.id)?.pos?.bills
      out.push({ id: v.id, date: v.date, branch: v.branch, source: 'POS', e: f, bill: r2(f.sales + f.container + f.cgst + f.sgst - f.discount + f.roundOff), cash, post: v, dr, cr, bills, problems: [] })
    }
    // ODC catering sold (outsourced food is a purchase: left out).
    for (const v of books.vouchers) {
      if (!v.id.startsWith('m:odc-') || !inScope(v.date, v.branch)) continue
      const mv = books.manual.find((x) => 'm:' + x.id === v.id)
      if (mv?.odc?.kind !== 'catering') continue
      const f: Fig = { sales: amt(v, /^ODC Catering Sales$/, 'cr'), container: 0, cgst: amt(v, /^Output CGST/, 'cr'), sgst: amt(v, /^Output SGST/, 'cr'), discount: 0, roundOff: amt(v, /^Round Off$/, 'cr'), mobikwik: 0, swiggy: 0, zomato: 0, rapido: 0 }
      const party = v.postings.filter((x) => x.dr)
      const cash = r2(party.filter((x) => / - Imprest$/.test(x.ledger)).reduce((t, x) => t + x.dr, 0))
      const held = party.filter((x) => !/ - Imprest$/.test(x.ledger)).map((x) => ({ label: mv.odc!.via === 'bank' ? `${x.ledger} (bank)` : `${x.ledger} (customer owes)`, v: x.dr }))
      const [dr, cr] = tot(v)
      out.push({ id: v.id, date: v.date, branch: v.branch, source: 'ODC', e: f, bill: dr, cash, held, odc: { party: mv.odc.party, withGst: mv.odc.withGst, items: mv.odc.items }, post: v, dr, cr, problems: [] })
    }
    // The checks of each row.
    for (const r of out) {
      const rule = posRuleOf(pos.config, r.branch)
      const e = entries.find((x) => x.branch === r.branch && x.date === r.date) ?? null
      const split = splits.find((x) => x.branch === r.branch && x.date === r.date && x.report != null) ?? null
      if (Math.abs(r.dr - r.cr) > 0.01) r.problems.push(`debits ${inr(r.dr)} and credits ${inr(r.cr)} differ`)
      if (!(r.odc && !r.odc.withGst) && !gstOk(r.e)) r.problems.push(`GST ${inr(Math.abs(gstDiff(r.e)))} ${gstDiff(r.e) > 0 ? 'more' : 'less'} than 5%`)
      if (r.source === 'POS' && posDays) {
        const d = posDays.find((x) => x.source === 'own' && x.branch === r.branch && x.date === r.date) ?? null
        if (d) r.mc = moneyCheck(d, e, split, rule)
      } else if (r.source === 'Imprest Book' && posDays && rule === 'pos-only') {
        r.mc = moneyCheck(null, e, split, rule)
      } else if (r.source === 'Imprest Book' && rule === 'petpooja' && split) {
        r.mk = { report: r2(split.upi + split.card), diff: r2(split.upi + split.card - r.e.mobikwik) }
        if (Math.abs(r.mk.diff) > TOL) r.problems.push(`Mobikwik report ${inr(r.mk.report)} vs ${inr(r.e.mobikwik)} in the Imprest Book`)
      }
      const c = r.mc
      if (c) {
        if (c.cash.status === 'short') r.problems.push(`cash short ${inr(-(c.cash.diff ?? 0))}`)
        if (c.cash.status === 'excess') r.problems.push(`cash excess ${inr(c.cash.diff ?? 0)}`)
        if (Math.abs(c.upi.diff ?? 0) > TOL) r.problems.push(`Mobikwik shows ${inr(Math.abs(c.upi.diff ?? 0))} ${(c.upi.diff ?? 0) < 0 ? 'less' : 'more'} UPI than the POS`)
        if (Math.abs(c.card.diff ?? 0) > TOL) r.problems.push(`Mobikwik shows ${inr(Math.abs(c.card.diff ?? 0))} ${(c.card.diff ?? 0) < 0 ? 'less' : 'more'} card than the POS`)
        if (c.missing === 'imprest') r.problems.push('Imprest Book not uploaded')
        if (c.missing === 'pos') r.problems.push('no POS bills received (check the billing device is online)')
      }
    }
    return out.sort((a, b) => b.date.localeCompare(a.date) || branchName(a.branch).localeCompare(branchName(b.branch)) || a.source.localeCompare(b.source))
  }, [entries, books.vouchers, books.manual, m, branch, posDays, splits, pos.config])
  const sel = rows.find((r) => r.id === pick) ?? rows[0] ?? null

  const sum = (f: (r: Row) => number) => r2(rows.reduce((t, r) => t + f(r), 0))
  const off = rows.filter((r) => r.problems.length)
  const short = sum((r) => (r.mc?.cash.diff != null && r.mc.cash.diff < -TOL ? r.mc.cash.diff : 0))
  const excess = sum((r) => (r.mc?.cash.diff != null && r.mc.cash.diff > TOL ? r.mc.cash.diff : 0))
  const canPost = !outlet && can('accounts', 'edit')
  const csv = () => downloadCsv(`PRISIM-Sales-Entry-${m}${branch ? '-' + branchName(branch) : ''}.csv`, [
    ['Date', 'Outlet', 'From', 'Food (excl)', 'Container', 'CGST', 'SGST', 'Discount', 'Round off', 'Bill total', 'Mobikwik', 'Swiggy', 'Zomato', 'Rapido', 'Cash', 'Debits', 'Credits', 'Checks'],
    ...rows.map((r) => [r.date, branchName(r.branch), r.source, r.e.sales, r.e.container, r.e.cgst, r.e.sgst, r.e.discount, r.e.roundOff, r.bill, r.e.mobikwik, r.e.swiggy, r.e.zomato, r.e.rapido, r.cash, r.dr, r.cr, r.problems.join('; ') || 'ok']),
  ])
  const s = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700'

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader title="Sales Entry" period={`${m ? monthName(m) : 'No entries yet'}${branch ? ` · ${branchName(branch)}` : ''} · every calculation of the daily sale entry`} onCsv={rows.length ? csv : undefined} actions={<>
        <select aria-label="Month" className={s} value={m} onChange={(e) => { setMonth(e.target.value); setPick(null) }}>{months.map((x) => <option key={x} value={x}>{monthName(x)}</option>)}</select>
        <select aria-label="Outlet" className={s} value={branch} onChange={(e) => { setBranch(e.target.value); setPick(null) }}><option value="">All outlets</option>{BRANCHES.filter((b) => b.id !== 'CK').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        {canPost && <Button variant="secondary" icon={busy ? Loader2 : RefreshCw} disabled={busy} onClick={() => void loadPos(true)}>Post POS sales now</Button>}
        <Button icon={Percent} onClick={() => setGstOpen(true)}>One-click GST</Button>
      </>} />
      {gstOpen && <GstMonthly vouchers={books.vouchers} manual={books.manual} branch={branch} onClose={() => setGstOpen(false)} />}
      {msg && <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>}

      {!rows.length ? (
        <Card><p className="py-8 text-center text-sm text-slate-500">No sale entries yet. They come from the Imprest Books uploaded on <Link to="/admin/accounting" className="font-medium text-[#7a2228] underline">Accounting</Link>, or from POS days.</p></Card>
      ) : (<>
        <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
          <Tile label="Billed to customers" value={money(sum((r) => r.bill))} note={`${rows.length} outlet-day(s)`} />
          <Tile label="Output CGST + SGST" value={money(sum((r) => r.e.cgst + r.e.sgst))} note={`CGST ${money(sum((r) => r.e.cgst))} · SGST ${money(sum((r) => r.e.sgst))}`} />
          <Tile label="Held by Mobikwik and the apps" value={money(sum((r) => r.e.mobikwik + r.e.swiggy + r.e.zomato + r.e.rapido))} note={`cash at the counter ${money(sum((r) => r.cash))}`} />
          <Tile label="Cash short / excess" value={short || excess ? `${short ? money(short) : ''}${short && excess ? ' / ' : ''}${excess ? '+' + money(excess) : ''}` : money(0)} note="POS cash vs the Imprest Book (POS-only outlets)" tone={short ? 'red' : excess ? 'amber' : 'green'} />
          <Tile label="Days with every check passed" value={`${rows.length - off.length} of ${rows.length}`} note={off.length ? 'see the list below' : 'Dr = Cr, GST 5%, cash and Mobikwik agree'} tone={off.length ? 'red' : 'green'} />
        </div>

        {off.length > 0 && (
          <div data-testid="sales-entry-issues" className="mb-5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
            <p><b>{off.length} day(s) need a look:</b></p>
            <ul className="mt-1 list-disc pl-5">
              {off.slice(0, 8).map((r) => <li key={r.id}><button className="text-left hover:underline" onClick={() => setPick(r.id)}>{branchName(r.branch)}, {niceDate(r.date)} ({r.source}): {r.problems.join('; ')}</button></li>)}
            </ul>
          </div>
        )}

        {sel && <Day r={sel} />}

        <Card title={`Every day · ${monthName(m)}`} className="mt-5" pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-sm" data-testid="sales-entry-days">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>{['Date', 'Outlet', 'From', 'Food (excl)', 'Container', 'CGST', 'SGST', 'Discount', 'Round off', 'Bill total', 'Mobikwik', 'Swiggy', 'Zomato', 'Rapido', 'Cash', 'Checks'].map((h, i) => <th key={h} className={`px-3 py-2.5 font-semibold ${i > 2 ? 'text-right' : ''}`}>{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:tabular-nums">
                {rows.map((r) => {
                  const ok = !r.problems.length
                  return (
                    <tr key={r.id} data-testid="sales-entry-day" onClick={() => setPick(r.id)} className={`cursor-pointer ${sel?.id === r.id ? 'bg-[#fbf3e4]' : ok ? 'hover:bg-slate-50' : 'bg-rose-50/50 hover:bg-rose-50'}`}>
                      <td className="whitespace-nowrap">{niceDate(r.date)}</td>
                      <td className="whitespace-nowrap">{branchName(r.branch)}</td>
                      <td><span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${r.source === 'POS' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : r.source === 'ODC' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-slate-50 text-slate-600 ring-slate-200'}`}>{sourceLabel(r)}</span></td>
                      {[r.e.sales, r.e.container, r.e.cgst, r.e.sgst].map((v, i) => <td key={i} className="text-right">{inr(v)}</td>)}
                      <td className="text-right text-rose-700">{r.e.discount ? '−' + inr(r.e.discount) : '—'}</td>
                      <td className="text-right">{inr(r.e.roundOff)}</td>
                      <td className="text-right font-semibold">{inr(r.bill)}</td>
                      {[r.e.mobikwik, r.e.swiggy, r.e.zomato, r.e.rapido, r.cash].map((v, i) => <td key={i} className="text-right">{inr(v)}</td>)}
                      <td className="text-right">{ok ? <span className="text-emerald-700">✓</span> : <span title={r.problems.join('; ')}><Badge tone="red">{r.problems.length === 1 ? '1 to check' : `${r.problems.length} to check`}</Badge></span>}</td>
                    </tr>
                  )
                })}
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={3}>Total</td>
                  {[sum((r) => r.e.sales), sum((r) => r.e.container), sum((r) => r.e.cgst), sum((r) => r.e.sgst)].map((v, i) => <td key={i} className="text-right">{inr(v)}</td>)}
                  <td className="whitespace-nowrap text-right text-rose-700">−{inr(sum((r) => r.e.discount))}</td><td className="text-right">{inr(sum((r) => r.e.roundOff))}</td><td className="text-right">{inr(sum((r) => r.bill))}</td>
                  {[sum((r) => r.e.mobikwik), sum((r) => r.e.swiggy), sum((r) => r.e.zomato), sum((r) => r.e.rapido), sum((r) => r.cash)].map((v, i) => <td key={i} className="text-right">{inr(v)}</td>)}
                  <td className="text-right">{inr(sum((r) => r.dr))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Click a day to see its calculation and checks above. A red row needs a look: the entry doesn’t balance, GST is more than a few rupees from 5% (small gaps are rounding on each bill), cash or Mobikwik don’t agree, or the day is missing its Imprest Book or POS bills.</p>
        </Card>
      </>)}
    </div>
  )
}

/** GST on the bill less 5% of what it is charged on (food + container − discount). Should be about ₹0. */
const sourceLabel = (r: Row) => r.source === 'POS' ? `POS${r.bills ? ' · ' + r.bills + ' bills' : ''}` : r.source === 'ODC' ? `ODC catering · ${r.odc?.party ?? ''}` : 'Imprest Book'
function gstDiff(e: Fig) { return r2(e.cgst + e.sgst - (e.sales + e.container - e.discount) * GST) }
/** GST is rounded on every bill, so a day's total can be off by a few rupees: up to 0.2% of the GST (at least ₹1) is normal. */
const gstOk = (e: Fig) => Math.abs(gstDiff(e)) <= Math.max(TOL, (e.cgst + e.sgst) * 0.002)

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
  const who = r.held ? [...r.held.map((h) => ({ ...h, tone: '#a86f00' })), { label: 'Cash at the counter', v: r.cash, tone: '#2f9e6f' }].filter((x) => x.v) : [
    { label: 'Mobikwik (UPI, card)', v: e.mobikwik, tone: '#ffb400' }, { label: 'Swiggy', v: e.swiggy, tone: '#fc8019' }, { label: 'Zomato', v: e.zomato, tone: '#e23744' },
    { label: 'Rapido', v: e.rapido, tone: '#f9c700' }, { label: 'Cash at the counter', v: r.cash, tone: '#2f9e6f' },
  ].filter((x) => x.v)
  const postings = r.post?.postings ?? []
  const dr = postings.filter((p) => p.dr), cr = postings.filter((p) => p.cr)
  const balanced = Math.abs(r.dr - r.cr) <= 0.01
  return (
    <section data-testid="sales-entry-detail" className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Card title={`${branchName(r.branch)} · ${niceDate(r.date)} · ${sourceLabel(r)}`}>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">1 · What the customers paid for</p>
        <div className="space-y-1.5">
          {parts.map((p) => <Bar key={p.label} {...p} max={e.sales} />)}
          <div className="grid grid-cols-[9.5rem_minmax(0,1fr)_7.5rem] border-t-2 border-slate-800 pt-1.5 text-sm font-semibold"><span>Bill total</span><span /><span className="text-right tabular-nums">{inr(r.bill)}</span></div>
        </div>
        {r.odc && !r.odc.withGst ? <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">Sold without GST{r.odc.items ? ` · ${r.odc.items}` : ''}.</p> : <div className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${gstOk(e) ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
          {gstOk(e) ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
          <span>GST check: 5% of (food {inr(e.sales)} + container {inr(e.container)} − discount {inr(e.discount)} = {inr(base)}) is {inr(r2(base * GST))}; the bill has {inr(r2(e.cgst + e.sgst))} (CGST {inr(e.cgst)} + SGST {inr(e.sgst)}){Math.abs(diff) <= 0.01 ? ' ✓' : gstOk(e) ? ` ✓ (${inr(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}: GST is rounded on every bill)` : `, ${inr(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}: check the Imprest Book`}. Of it, {inr(containerGst)} is GST on the containers.</span>
        </div>}

        <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">2 · Who is holding that money</p>
        <div className="space-y-1.5">
          {who.map((p) => <Bar key={p.label} {...p} max={Math.max(...who.map((x) => x.v))} />)}
          <div className="grid grid-cols-[9.5rem_minmax(0,1fr)_7.5rem] border-t-2 border-slate-800 pt-1.5 text-sm font-semibold"><span>Bill total</span><span /><span className="text-right tabular-nums">{inr(r.bill)}</span></div>
        </div>
        {r.source !== 'ODC' && <p className="mt-2 text-xs text-slate-500">Cash is what is left: bill total {inr(r.bill)} − Mobikwik − Swiggy − Zomato − Rapido = {inr(r.cash)}.</p>}
      </Card>

      <Card title="3 · The entry in the books">
        {r.source === 'POS' && <p className="mb-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">From the POS counter: cash goes to the outlet’s Imprest, UPI and card to Mobikwik. At a POS-only outlet the Imprest Book’s sale entry is not posted, so the sales are not counted twice; at a POS + Petpooja outlet both are posted.</p>}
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
        <p className="mt-3 text-xs"><Link className="font-medium text-[#7a2228] underline" to={`/admin/accounting/books?book=ledger&ledger=${encodeURIComponent('Sales - ' + branchName(r.branch))}`}>Open the Sales ledger</Link></p>

        <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">4 · Checks</p>
        <ul className="space-y-1.5 text-sm" data-testid="sales-entry-checks">
          {checkLines(r).map(([ok, t], i) => <li key={i} className={`flex items-start gap-2 ${ok == null ? 'text-slate-500' : ok ? 'text-emerald-800' : 'text-rose-700'}`}>{ok == null ? <span className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" /> : ok ? <CheckCircle2 size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />}<span>{t}</span></li>)}
        </ul>
      </Card>
    </section>
  )
}

/** Each check of a day, as [passed (null = not checked), what it says]. */
function checkLines(r: Row): [boolean | null, string][] {
  const out: [boolean | null, string][] = [[Math.abs(r.dr - r.cr) <= 0.01, `Debits ${inr(r.dr)} = credits ${inr(r.cr)}`], r.odc && !r.odc.withGst ? [null, 'Sold without GST'] : [gstOk(r.e), 'GST is 5% of food + container − discount']]
  const c = r.mc
  if (c) {
    if (c.cash.status === 'not compared') out.push([null, 'Cash not compared: this outlet also bills on Petpooja, whose cash the Imprest Book holds'])
    else if (c.cash.pos != null && c.cash.imprest != null) out.push([c.cash.status === 'agrees', `Cash: POS ${inr(c.cash.pos)}, Imprest Book ${inr(c.cash.imprest)}${c.cash.status === 'agrees' ? ': agree' : c.cash.status === 'short' ? `: short ${inr(-(c.cash.diff ?? 0))}` : `: excess ${inr(c.cash.diff ?? 0)}`}`])
    if (c.inHand.imprest != null) out.push([null, `Cash in hand at the close: ${inr(c.inHand.imprest)} by the Imprest Book${c.inHand.pos != null && Math.abs(c.inHand.pos - c.inHand.imprest) > TOL ? `, ${inr(c.inHand.pos)} by the POS` : ''}`])
    for (const [k, p] of [['UPI', c.upi], ['Card', c.card]] as const) {
      if (p.pos == null) continue
      out.push(p.report == null ? [null, `${k} ${inr(p.pos)}: no Mobikwik report for the day yet`] : [Math.abs(p.diff ?? 0) <= TOL, `${k}: POS ${inr(p.pos)}, Mobikwik report ${inr(p.report)}`])
    }
    if (c.missing === 'imprest') out.push([false, 'Imprest Book for this day not uploaded'])
    if (c.missing === 'pos') out.push([false, 'No POS bills received for this day: check the billing device is online'])
  } else if (r.mk) out.push([Math.abs(r.mk.diff) <= TOL, `Mobikwik: Imprest Book ${inr(r.e.mobikwik)}, Mobikwik report ${inr(r.mk.report)}`])
  else if (r.source === 'Imprest Book') out.push([null, 'Mobikwik: no report for the day yet'])
  if (r.source === 'ODC') out.push([null, 'ODC catering: entered on ODC Entries, not in the Imprest Book or the POS'])
  return out
}

/* ---------- One-click GST: month by month, for the auditor ---------- */

type GstMonth = { m: string; taxable: number; cgst: number; sgst: number; igst: number; imprest: number; pos: number; odc: number; other: number; noGst: number; input: number; by95: number }

/** GST month by month from the books: output GST (by where it came from), sales without GST, GST paid by Swiggy / Zomato (sec 9(5)) and input GST. */
export function gstByMonth(vouchers: Voucher[], manual: ManualVoucher[], branch: string): GstMonth[] {
  const months = new Map<string, GstMonth>()
  const odcKind = new Map(manual.filter((x) => x.odc).map((x) => ['m:' + x.id, x.odc!]))
  for (const v of vouchers) {
    if (v.cancelled || (branch && v.branch !== branch)) continue
    const key = v.date.slice(0, 7)
    const g = months.get(key) ?? { m: key, taxable: 0, cgst: 0, sgst: 0, igst: 0, imprest: 0, pos: 0, odc: 0, other: 0, noGst: 0, input: 0, by95: 0 }
    let cg = 0, sg = 0, ig = 0, taxable = 0, input = 0, by95 = 0
    for (const p of v.postings) {
      const net = p.cr - p.dr
      if (/^Output CGST/i.test(p.ledger)) cg += net
      else if (/^Output SGST/i.test(p.ledger)) sg += net
      else if (/^Output IGST/i.test(p.ledger)) ig += net
      else if (/^Output GST/i.test(p.ledger)) { cg += net / 2; sg += net / 2 } // an older single GST ledger: half each
      else if (/^Input GST/i.test(p.ledger)) input += p.dr - p.cr
      else if (/9\s*\(\s*5\s*\)/.test(p.ledger)) by95 += p.dr - p.cr
      else if (p.group === 'sales' || /^Container Charges$/i.test(p.ledger)) taxable += net
      else if (/^Discount \(Settlement\)$/i.test(p.ledger)) taxable += net
    }
    const outGst = cg + sg + ig
    if (Math.abs(outGst) > 0.004) {
      g.taxable += taxable; g.cgst += cg; g.sgst += sg; g.igst += ig
      if (v.id.endsWith(':s')) g.imprest += outGst
      else if (v.id.startsWith('m:pos-')) g.pos += outGst
      else if (odcKind.get(v.id)?.kind === 'catering') g.odc += outGst
      else g.other += outGst
    } else if (taxable > 0.004) g.noGst += taxable
    g.input += input; g.by95 += by95
    if (outGst || taxable || input || by95) months.set(key, g)
  }
  const r = (n: number) => Math.round(n * 100) / 100
  return [...months.values()].map((g) => ({ ...g, taxable: r(g.taxable), cgst: r(g.cgst), sgst: r(g.sgst), igst: r(g.igst), imprest: r(g.imprest), pos: r(g.pos), odc: r(g.odc), other: r(g.other), noGst: r(g.noGst), input: r(g.input), by95: r(g.by95) }))
    .sort((a, b) => b.m.localeCompare(a.m))
}

function GstMonthly({ vouchers, manual, branch, onClose }: { vouchers: Voucher[]; manual: ManualVoucher[]; branch: string; onClose: () => void }) {
  const rows = useMemo(() => gstByMonth(vouchers, manual, branch), [vouchers, manual, branch])
  const t = (k: keyof GstMonth) => r2(rows.reduce((s, x) => s + (x[k] as number), 0))
  const total = (x: Pick<GstMonth, 'cgst' | 'sgst' | 'igst'>) => r2(x.cgst + x.sgst + x.igst)
  const head = ['Month', 'Taxable value', 'CGST 2.5%', 'SGST 2.5%', 'Total output GST', 'from Imprest Book', 'from POS', 'from ODC catering', 'from other vouchers', 'Sales without GST', 'GST paid by Swiggy / Zomato (9(5))', 'Input GST (purchases)']
  const line = (x: GstMonth) => [x.taxable, x.cgst, x.sgst, total(x), x.imprest, x.pos, x.odc, x.other, x.noGst, x.by95, x.input]
  const csv = () => downloadCsv(`PRISIM-GST-month-wise${branch ? '-' + branchName(branch) : ''}.csv`, [
    head, ...rows.map((x) => [monthName(x.m), ...line(x)]),
    ['Total', t('taxable'), t('cgst'), t('sgst'), r2(t('cgst') + t('sgst') + t('igst')), t('imprest'), t('pos'), t('odc'), t('other'), t('noGst'), t('by95'), t('input')],
  ])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-label="GST month by month" onClick={onClose}>
      <div className="w-full max-w-6xl rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()} data-testid="gst-monthly">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-lg font-semibold text-slate-900">GST, month by month{branch ? ` · ${branchName(branch)}` : ' · all outlets'}</p>
            <p className="text-xs text-slate-500">From the books: every sale entry (Imprest Book, POS, ODC catering) and every other voucher with GST.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" icon={Download} onClick={csv} disabled={!rows.length}>Download for the auditor</Button>
            <button aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={18} /></button>
          </div>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3 px-5 pt-4">
          <Tile label="Output GST to pay" value={money(r2(t('cgst') + t('sgst') + t('igst')))} note={`CGST ${money(t('cgst'))} · SGST ${money(t('sgst'))}`} tone="red" />
          <Tile label="On taxable value" value={money(t('taxable'))} note={`${rows.length} month(s)`} />
          <Tile label="GST paid by Swiggy / Zomato" value={money(t('by95'))} note="sec 9(5): not yours to pay" />
          <Tile label="Input GST (purchases)" value={money(t('input'))} note="restaurants on 5% usually cannot claim it" />
        </div>
        <div className="overflow-x-auto px-5 py-4">
          <table className="w-full min-w-[1150px] text-left text-sm" data-testid="gst-months">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{head.map((h, i) => <th key={h} className={`px-3 py-2.5 font-semibold ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:tabular-nums">
              {rows.map((x) => (
                <tr key={x.m} data-testid="gst-month">
                  <td className="whitespace-nowrap font-medium text-slate-900">{monthName(x.m)}</td>
                  {line(x).map((v, i) => <td key={i} className={`whitespace-nowrap text-right ${i === 3 ? 'font-semibold' : ''}`}>{v ? inr(v) : '—'}</td>)}
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={head.length} className="!py-8 text-center text-slate-500">No GST in the books yet.</td></tr>}
              {rows.length > 0 && (
                <tr className="border-t-2 border-slate-800 bg-slate-50 font-semibold">
                  <td>Total</td>
                  {[t('taxable'), t('cgst'), t('sgst'), r2(t('cgst') + t('sgst') + t('igst')), t('imprest'), t('pos'), t('odc'), t('other'), t('noGst'), t('by95'), t('input')].map((v, i) => <td key={i} className="whitespace-nowrap text-right">{v ? inr(v) : '—'}</td>)}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          <b>Total output GST</b> is the GST collected on sales (CGST 2.5% + SGST 2.5% on food + containers − discounts), split by where the sale came from. <b>GST paid by Swiggy / Zomato</b> is the GST on their orders that they pay to the government under section 9(5), from approved statements. <b>Input GST</b> is GST on purchase bills, shown for information. A credit note reduces its month.
        </p>
      </div>
    </div>
  )
}
