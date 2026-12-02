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
import { moneyCheck, postPosPeriod, posRuleOf, posVoucherId, type MoneyCheck, type PosRule, type PosSyncResult } from '../../../data/posBooks'
import type { PosDay } from '../../../lib/api'

// POS in Books: each outlet-day of POS sales, the Journal it posted, and the checks that the money is right:
// POS total and cash against the Imprest Book for the same day (cash short or excess, cash in hand),
// POS UPI and card against the Mobikwik report, and days missing their Imprest Book or their POS bills.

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

  // Every POS outlet-day, plus Imprest Book days at POS-only outlets that have no POS bills (a device that hasn't sent them).
  const posDays = (days ?? []).filter((d) => d.source === 'own' && (!branch || d.branch === branch))
  const keys = new Map<string, { branch: string; date: string }>()
  for (const d of posDays) keys.set(d.branch + d.date, { branch: d.branch, date: d.date })
  if (days) for (const e of entries) if (e.date >= from && e.date <= to && (!branch || e.branch === branch) && posRuleOf(pos.config, e.branch) === 'pos-only') keys.set(e.branch + e.date, { branch: e.branch, date: e.date })
  const rows = [...keys.values()].map(({ branch: b, date }) => {
    const d = posDays.find((x) => x.branch === b && x.date === date) ?? null
    const rule = posRuleOf(pos.config, b)
    const v = vouchers.find((x) => x.id === posVoucherId(b, date))
    const e = entries.find((x) => x.branch === b && x.date === date) ?? null
    const s = splits.find((x) => x.branch === b && x.date === date && x.report != null) ?? null
    const imprest = e ? r2(billTotal(e)) : null
    const imprestDiff = imprest == null || rule !== 'pos-only' || !d ? null : r2(imprest - rs(d.total))
    const m = moneyCheck(d, e, s, rule)
    return { key: b + date, branch: b, date, d, rule, v, imprest, imprestDiff, m, problems: m.problems + (Math.abs(imprestDiff ?? 0) > TOL ? 1 : 0) }
  }).sort((a, b) => b.date.localeCompare(a.date) || branchName(a.branch).localeCompare(branchName(b.branch)))

  const sum = (f: (r: (typeof rows)[number]) => number) => r2(rows.reduce((t, r) => t + f(r), 0))
  const unposted = rows.filter((r) => r.d?.bills && !r.v)
  const issues = rows.filter((r) => r.problems)
  const short = sum((r) => (r.m.cash.diff != null && r.m.cash.diff < -TOL ? r.m.cash.diff : 0))
  const excess = sum((r) => (r.m.cash.diff != null && r.m.cash.diff > TOL ? r.m.cash.diff : 0))
  const csv = () => downloadCsv(`BTI-POS-in-books-${month}.csv`, [
    ['Date', 'Outlet', 'Sales from', 'Bills', 'Cancelled', 'Food (excl)', 'Containers (excl)', 'GST', 'Round off', 'Total', 'Posted', 'Imprest Book total', 'Imprest − POS',
      'POS cash', 'Imprest cash received', 'Cash difference', 'Cash check', 'Cash in hand (POS)', 'Cash in hand (Imprest)', 'POS UPI', 'Mobikwik UPI', 'UPI difference', 'POS card', 'Mobikwik card', 'Card difference', 'Missing'],
    ...rows.map((r) => {
      const d = r.d, m = r.m
      return [r.date, branchName(r.branch), RULE[r.rule].text, d?.bills ?? 0, d?.cancelled ?? 0, d ? rs(d.taxable - (d.container ?? 0)) : '', d ? rs(d.container ?? 0) : '', d ? rs(d.tax) : '', d ? rs(d.roundOff) : '', d ? rs(d.total) : '', r.v ? 'yes' : 'no', r.imprest ?? '', r.imprestDiff ?? '',
        m.cash.pos ?? '', m.cash.imprest ?? '', m.cash.diff ?? '', m.cash.status, m.inHand.pos ?? '', m.inHand.imprest ?? '', m.upi.pos ?? '', m.upi.report ?? '', m.upi.diff ?? '', m.card.pos ?? '', m.card.report ?? '', m.card.diff ?? '',
        m.missing === 'imprest' ? 'Imprest Book' : m.missing === 'pos' ? 'POS bills' : '']
    }),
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
        <Tile label="POS sales (with GST)" value={money(sum((r) => (r.d ? rs(r.d.total) : 0)))} note={`${sum((r) => r.d?.bills ?? 0)} bills · ${sum((r) => r.d?.cancelled ?? 0)} cancelled, left out · ${rows.filter((r) => r.d?.bills && r.v).length} of ${rows.filter((r) => r.d?.bills).length} days posted`} tone={unposted.length ? 'amber' : 'slate'} />
        <Tile label="Cash taken by the POS" value={money(sum((r) => r.m.cash.pos ?? 0))} note="Dr outlet Imprest" />
        <Tile label="Cash short / excess" value={short || excess ? `${short ? money(short) : ''}${short && excess ? ' / ' : ''}${excess ? '+' + money(excess) : ''}` : money(0)} note="Imprest Book cash received vs the POS (POS-only outlets)" tone={short ? 'red' : excess ? 'amber' : 'green'} />
        <Tile label="UPI + card" value={money(sum((r) => (r.m.upi.pos ?? 0) + (r.m.card.pos ?? 0)))} note={`Mobikwik report: ${rows.some((r) => r.m.upi.report != null) ? money(sum((r) => (r.m.upi.report ?? 0) + (r.m.card.report ?? 0))) : 'not uploaded'}`} />
      </div>

      {issues.length > 0 && (
        <div data-testid="pos-issues" className="mb-5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <p><b>{issues.length} day(s) need a look:</b></p>
          <ul className="mt-1 list-disc pl-5">
            {issues.slice(0, 8).map((r) => {
              const m = r.m, what = [
                m.cash.status === 'short' && `cash short ${inr(-(m.cash.diff ?? 0))}`,
                m.cash.status === 'excess' && `cash excess ${inr(m.cash.diff ?? 0)}`,
                Math.abs(m.upi.diff ?? 0) > TOL && `Mobikwik shows ${inr(Math.abs(m.upi.diff ?? 0))} ${(m.upi.diff ?? 0) < 0 ? 'less' : 'more'} UPI than the POS`,
                Math.abs(m.card.diff ?? 0) > TOL && `Mobikwik shows ${inr(Math.abs(m.card.diff ?? 0))} ${(m.card.diff ?? 0) < 0 ? 'less' : 'more'} card than the POS`,
                m.missing === 'imprest' && 'Imprest Book not uploaded',
                m.missing === 'pos' && 'no POS bills received (check the billing device is online)',
                Math.abs(r.imprestDiff ?? 0) > TOL && `Imprest Book total ${inr(Math.abs(r.imprestDiff ?? 0))} ${(r.imprestDiff ?? 0) < 0 ? 'less' : 'more'} than the POS`,
              ].filter(Boolean)
              return <li key={r.key}>{branchName(r.branch)}, {niceDate(r.date)}: {what.join('; ')}</li>
            })}
          </ul>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-sm" data-testid="pos-days">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>{['Date', 'Outlet', 'Sales from', 'Bills', 'Food (excl)', 'Containers', 'CGST + SGST', 'Total', 'In books', 'Imprest Book', 'Cash check', 'Cash in hand', 'UPI vs Mobikwik', 'Card vs Mobikwik'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:tabular-nums">
              {rows.map((r) => {
                const d = r.d, m = r.m
                const diffNote = (x: number | null, ok = 'agrees') => x == null ? null : <span className={`block text-xs ${Math.abs(x) > TOL ? 'font-semibold text-rose-600' : 'text-slate-400'}`}>{Math.abs(x) > TOL ? `${x > 0 ? '+' : '−'}${inr(Math.abs(x))}` : ok}</span>
                const payCell = (p: MoneyCheck['upi']) => p.pos == null ? <span className="text-slate-400">—</span> : <>{inr(p.pos)}{p.report == null ? <span className="block text-xs text-slate-400">no report</span> : <><span className="block text-xs text-slate-500">report {inr(p.report)}</span>{diffNote(p.diff)}</>}</>
                return (
                  <tr key={r.key} data-testid="pos-day" className={r.problems ? 'bg-rose-50/40' : ''}>
                    <td className="whitespace-nowrap">{niceDate(r.date)}</td>
                    <td className="whitespace-nowrap">{branchName(r.branch)}</td>
                    <td><Badge tone={RULE[r.rule].tone}>{RULE[r.rule].text}</Badge></td>
                    <td>{d ? <>{d.bills}{d.cancelled ? <span className="block text-xs text-slate-400">{d.cancelled} cancelled</span> : ''}</> : <Badge tone="red">No POS bills</Badge>}</td>
                    <td>{d ? inr(rs(d.taxable - (d.container ?? 0))) : '—'}</td>
                    <td>{d?.container ? inr(rs(d.container)) : '—'}</td>
                    <td>{d ? inr(rs(d.tax)) : '—'}</td>
                    <td className="font-medium">{d ? inr(rs(d.total)) : '—'}</td>
                    <td>{r.v ? <Link className="font-medium text-[#7a2228] hover:underline" to={`/admin/accounting/books?book=ledger&ledger=${encodeURIComponent('Sales - ' + branchName(r.branch))}`}>Posted ✓</Link> : d ? <Badge tone="amber">Not yet</Badge> : '—'}</td>
                    <td>{r.imprest == null ? (m.missing === 'imprest' ? <Badge tone="red">Not uploaded</Badge> : <span className="text-slate-400">—</span>) : <>{inr(r.imprest)}{diffNote(r.imprestDiff)}{r.rule !== 'pos-only' && <span className="block text-xs text-slate-400">also posted</span>}</>}</td>
                    <td data-testid="cash-check">{m.cash.status === 'not compared' ? <span className="text-xs text-slate-400">not compared<br />(Petpooja bills too)</span>
                      : m.cash.pos == null || m.cash.imprest == null ? <span className="text-slate-400">—</span>
                      : <>POS {inr(m.cash.pos)}<span className="block text-xs text-slate-500">Imprest {inr(m.cash.imprest)}</span>
                        {m.cash.status === 'agrees' ? <span className="block text-xs text-emerald-700">agrees</span> : <span className="block text-xs font-semibold text-rose-600">{m.cash.status === 'short' ? `short ${inr(-(m.cash.diff ?? 0))}` : `excess ${inr(m.cash.diff ?? 0)}`}</span>}</>}</td>
                    <td>{m.inHand.imprest == null ? '—' : <>{inr(m.inHand.imprest)}{m.inHand.pos != null && Math.abs(m.inHand.pos - m.inHand.imprest) > TOL && <span className="block text-xs text-slate-500">by POS {inr(m.inHand.pos)}</span>}</>}</td>
                    <td>{payCell(m.upi)}</td>
                    <td>{payCell(m.card)}</td>
                  </tr>
                )
              })}
              {!rows.length && <tr><td colSpan={14} className="!py-10 text-center text-slate-500">{busy || days == null ? 'Reading the POS bills…' : <><MonitorSmartphone className="mx-auto mb-2 text-slate-300" size={28} />No POS bills in {monthName(month)}. Outlets billing with this app's POS appear here; turn an outlet on in POS Setup.</>}</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
          Each outlet-day is posted as one Journal: Dr outlet Imprest (cash) and Dr Mobikwik - outlet (UPI + card); Cr Sales (food), Cr Container Charges (parcel containers), Cr Output CGST @ 2.5%, Cr Output SGST @ 2.5%, and Round Off. It is posted again by itself when late bills arrive or a bill is cancelled.
          {' '}<b>POS only</b> outlets: the Imprest Book's sale entry for that day is not posted (its payments are), and its total and cash received are checked against the POS: less cash in the Imprest Book than the POS took is a shortage. <b>POS + Petpooja</b>: both are posted. Set this per outlet in POS Setup.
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
