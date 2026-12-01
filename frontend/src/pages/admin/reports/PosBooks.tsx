import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, MonitorSmartphone, RefreshCw } from 'lucide-react'
import { ReportHeader, Tile, downloadCsv, money } from '../../../components/report'
import { Badge, Button } from '../../../components/ui'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { monthName } from '../../../data/analytics'
import { billTotal, niceDate, useEntries } from '../../../data/entries'
import { BRANCHES, branchName, inr } from '../../../data/mock'
import { useManualVouchers } from '../../../data/ledgerStore'
import { usePaySplits } from '../../../data/settlements'
import { usePos } from '../../../data/posStore'
import { postPosPeriod, posRuleOf, posVoucherId, type PosRule, type PosSyncResult } from '../../../data/posBooks'
import type { PosDay } from '../../../lib/api'

// POS in Books: each outlet-day of POS sales, the Journal it posted, and the checks that it is right:
// the POS against the Imprest Book for the same day, and POS UPI + card against the Mobikwik report.

const r2 = (n: number) => Math.round(n * 100) / 100
const rs = (p: number) => r2(p / 100)
const TOL = 1
const RULE: Record<PosRule, { text: string; tone: 'green' | 'amber' | 'slate' }> = {
  'pos-only': { text: 'POS only', tone: 'green' }, 'pos-and-petpooja': { text: 'POS + Petpooja', tone: 'amber' }, petpooja: { text: 'Petpooja only', tone: 'slate' },
}
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) }

export default function PosBooks() {
  const { can } = useApp()
  const auth = useAuth()
  const pos = usePos()
  const entries = useEntries(), vouchers = useManualVouchers(), splits = usePaySplits()
  const months = useMemo(() => { const out: string[] = []; const d = new Date(today()); for (let i = 0; i < 6; i++) { out.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7)) } return out }, [])
  const [month, setMonth] = useState(months[0])
  const [branch, setBranch] = useState('')
  const [days, setDays] = useState<PosDay[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const from = month + '-01', to = monthEnd(month) < today() ? monthEnd(month) : today()
  const canPost = can('accounts', 'edit')

  const load = useCallback(async (post: boolean) => {
    setBusy(true); setMsg(null)
    try {
      if (post) {
        const { days: d, result } = await postPosPeriod(from, to, pos.config, auth.email ?? 'Demo user')
        setDays(d); setMsg({ ok: !result.unbalanced.length, text: summary(result) })
      } else {
        const { salesTotals } = await import('../../../data/posStore')
        setDays(await salesTotals(from, to, null))
      }
    } catch (e) { setMsg({ ok: false, text: `Could not read the POS bills: ${e instanceof Error ? e.message : String(e)}` }) }
    setBusy(false)
  }, [from, to, pos.config, auth.email])
  useEffect(() => { void load(false) }, [load])

  const rows = (days ?? []).filter((d) => d.source === 'own' && (!branch || d.branch === branch)).map((d) => {
    const rule = posRuleOf(pos.config, d.branch)
    const v = vouchers.find((x) => x.id === posVoucherId(d.branch, d.date))
    const e = entries.find((x) => x.branch === d.branch && x.date === d.date)
    const s = splits.find((x) => x.branch === d.branch && x.date === d.date && x.report != null)
    const posCard = rs(d.upi + d.card)
    const imprest = e ? r2(billTotal(e)) : null
    const mk = s ? r2(s.upi + s.card) : null
    return { d, rule, v, imprest, imprestDiff: imprest == null || rule !== 'pos-only' ? null : r2(imprest - rs(d.total)), posCard, mk, mkDiff: mk == null ? null : r2(mk - posCard) }
  }).sort((a, b) => b.d.date.localeCompare(a.d.date) || branchName(a.d.branch).localeCompare(branchName(b.d.branch)))

  const sum = (f: (r: (typeof rows)[number]) => number) => r2(rows.reduce((t, r) => t + f(r), 0))
  const unposted = rows.filter((r) => r.d.bills && !r.v)
  const issues = rows.filter((r) => Math.abs(r.imprestDiff ?? 0) > TOL || Math.abs(r.mkDiff ?? 0) > TOL)
  const csv = () => downloadCsv(`BTI-POS-in-books-${month}.csv`, [
    ['Date', 'Outlet', 'Sales from', 'Bills', 'Cancelled', 'Food (excl)', 'Containers (excl)', 'GST', 'Round off', 'Total', 'Cash', 'UPI + card', 'Posted', 'Imprest Book total', 'Imprest − POS', 'Mobikwik report', 'Mobikwik − POS'],
    ...rows.map((r) => [r.d.date, branchName(r.d.branch), RULE[r.rule].text, r.d.bills, r.d.cancelled, rs(r.d.taxable - (r.d.container ?? 0)), rs(r.d.container ?? 0), rs(r.d.tax), rs(r.d.roundOff), rs(r.d.total), rs(r.d.cash), r.posCard, r.v ? 'yes' : 'no', r.imprest ?? '', r.imprestDiff ?? '', r.mk ?? '', r.mkDiff ?? '']),
  ])
  const sel = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700'

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader title="POS in Books" period={monthName(month) + (branch ? ` · ${branchName(branch)}` : '')} onCsv={rows.length ? csv : undefined} actions={<>
        <select aria-label="Month" className={sel} value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>
        <select aria-label="Branch" className={sel} value={branch} onChange={(e) => setBranch(e.target.value)}><option value="">All branches</option>{BRANCHES.filter((b) => b.id !== 'CK').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        {canPost && <Button icon={busy ? Loader2 : RefreshCw} disabled={busy} onClick={() => void load(true)}>Post POS sales now</Button>}
      </>} />

      {msg && <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="POS sales (with GST)" value={money(sum((r) => rs(r.d.total)))} note={`${sum((r) => r.d.bills)} bills · ${sum((r) => r.d.cancelled)} cancelled, left out`} />
        <Tile label="Cash at the counter" value={money(sum((r) => rs(r.d.cash)))} note="Dr outlet Imprest" />
        <Tile label="UPI + card" value={money(sum((r) => r.posCard))} note="Dr Mobikwik - outlet" />
        <Tile label="Posted to the books" value={`${rows.length - unposted.length} of ${rows.length}`} note={unposted.length ? 'outlet-days still to post' : 'every POS day is in the books'} tone={unposted.length ? 'amber' : 'green'} />
      </div>

      {issues.length > 0 && (
        <p data-testid="pos-issues" className="mb-5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <b>{issues.length} day(s) don't agree:</b> {issues.slice(0, 5).map((r) => `${branchName(r.d.branch)} ${niceDate(r.d.date)}`).join(', ')}{issues.length > 5 ? ' …' : ''}. See the red figures below.
        </p>
      )}

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-sm" data-testid="pos-days">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>{['Date', 'Outlet', 'Sales from', 'Bills', 'Food (excl)', 'Containers (excl)', 'CGST + SGST', 'Round off', 'Total', 'Cash', 'UPI + card', 'In books', 'Imprest Book', 'Mobikwik report'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:tabular-nums">
              {rows.map((r) => (
                <tr key={r.d.branch + r.d.date} data-testid="pos-day">
                  <td className="whitespace-nowrap">{niceDate(r.d.date)}</td>
                  <td className="whitespace-nowrap">{branchName(r.d.branch)}</td>
                  <td><Badge tone={RULE[r.rule].tone}>{RULE[r.rule].text}</Badge></td>
                  <td>{r.d.bills}{r.d.cancelled ? <span className="block text-xs text-slate-400">{r.d.cancelled} cancelled</span> : ''}</td>
                  <td>{inr(rs(r.d.taxable - (r.d.container ?? 0)))}</td>
                  <td>{r.d.container ? inr(rs(r.d.container)) : '—'}</td>
                  <td>{inr(rs(r.d.tax))}</td>
                  <td>{inr(rs(r.d.roundOff))}</td>
                  <td className="font-medium">{inr(rs(r.d.total))}</td>
                  <td>{inr(rs(r.d.cash))}</td>
                  <td>{inr(r.posCard)}</td>
                  <td>{r.v ? <Link className="font-medium text-[#7a2228] hover:underline" to={`/admin/accounting/books?book=ledger&ledger=${encodeURIComponent('Sales - ' + branchName(r.d.branch))}`}>Posted ✓</Link> : <Badge tone="amber">Not yet</Badge>}</td>
                  <td>{r.imprest == null ? <span className="text-slate-400">—</span> : <>{inr(r.imprest)}{r.imprestDiff != null && <span className={`block text-xs ${Math.abs(r.imprestDiff) > TOL ? 'font-semibold text-rose-600' : 'text-slate-400'}`}>{Math.abs(r.imprestDiff) > TOL ? `${r.imprestDiff > 0 ? '+' : ''}${inr(r.imprestDiff)} vs POS` : 'agrees'}</span>}{r.rule !== 'pos-only' && <span className="block text-xs text-slate-400">also posted</span>}</>}</td>
                  <td>{r.mk == null ? <span className="text-slate-400">—</span> : <>{inr(r.mk)}<span className={`block text-xs ${Math.abs(r.mkDiff ?? 0) > TOL ? 'font-semibold text-rose-600' : 'text-slate-400'}`}>{Math.abs(r.mkDiff ?? 0) > TOL ? `${(r.mkDiff ?? 0) > 0 ? '+' : ''}${inr(r.mkDiff ?? 0)} vs POS` : 'agrees'}</span></>}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={14} className="!py-10 text-center text-slate-500">{busy || days == null ? 'Reading the POS bills…' : <><MonitorSmartphone className="mx-auto mb-2 text-slate-300" size={28} />No POS bills in {monthName(month)}. Outlets billing with this app's POS appear here; turn an outlet on in POS Setup.</>}</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
          Each outlet-day is posted as one Journal: Dr outlet Imprest (cash) and Dr Mobikwik - outlet (UPI + card); Cr Sales (food), Cr Container Charges (parcel containers), Cr Output CGST @ 2.5%, Cr Output SGST @ 2.5%, and Round Off. It is posted again by itself when late bills arrive or a bill is cancelled.
          {' '}<b>POS only</b> outlets: the Imprest Book's sale entry for that day is not posted (its payments are), and its total is checked against the POS. <b>POS + Petpooja</b>: both are posted. Set this per outlet in POS Setup.
        </p>
      </div>
    </div>
  )
}

function summary(r: PosSyncResult) {
  const parts = [r.posted && `${r.posted} posted`, r.updated && `${r.updated} updated`, r.removed && `${r.removed} taken out (no bills left)`].filter(Boolean)
  return (parts.length ? `POS sales: ${parts.join(', ')}.` : 'POS sales: the books were already up to date.')
    + (r.unbalanced.length ? ` Not posted, payments don't equal the bills: ${r.unbalanced.join(', ')}. Check those bills in the POS.` : '')
}
