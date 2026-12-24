import { useEffect, useMemo, useRef, useState } from 'react'
import UploadHint from '../../../components/UploadHint'
import { Banknote, CreditCard, FileUp, Loader2, Smartphone, Wallet } from 'lucide-react'
import { EmptyReport, ReportHeader, ScopePicker, Tile, downloadCsv, money } from '../../../components/report'
import { Badge, inputCls } from '../../../components/ui'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { monthName, useReportData } from '../../../data/analytics'
import { inMonth, niceDate } from '../../../data/entries'
import { BRANCHES, OWN_OUTLET, branchName, inr } from '../../../data/mock'
import { payDays, saveSplit, saveSplits, usePaySplits, type PayDay } from '../../../data/settlements'
import { readMobikwikFile } from '../../../lib/readMobikwik'
import { recordUpload } from '../../../data/uploads'
import { matchPayouts, savePayouts, useMkPayouts, type MkPayout } from '../../../data/mobikwikPayouts'
import { bankLinesNow, useBankLines } from '../../../data/banking'
import { usePosDays } from '../../../data/posDays'

const r2 = (n: number) => Math.round(n * 100) / 100

/** UPI and card typed for one day; card fills in as Mobikwik − UPI. */
function SplitCells({ d, editable, by }: { d: PayDay; editable: boolean; by: string }) {
  const [upi, setUpi] = useState(d.upi != null ? String(d.upi) : '')
  const [card, setCard] = useState(d.card != null ? String(d.card) : '')
  const save = (u: string, c: string) => {
    if (u === '' && c === '') return
    if (!d.split && d.pos && Math.abs(+u - d.pos.upi) <= 0.005 && Math.abs(+c - d.pos.card) <= 0.005) return // the POS figures, untouched
    saveSplit({ branch: d.branch, date: d.date, upi: r2(+u || 0), card: r2(+c || 0), report: d.split?.report, payments: d.split?.payments, file: d.split?.file, addedBy: by, addedAt: new Date().toISOString() })
  }
  if (!editable) return <><td className="tabular-nums">{d.upi != null ? inr(d.upi) : <span className="text-amber-600">N/A</span>}</td><td className="tabular-nums">{d.card != null ? inr(d.card) : <span className="text-amber-600">N/A</span>}</td></>
  const box = inputCls + ' !w-28 !py-1 text-right placeholder:text-amber-600'
  return (
    <>
      <td><input type="number" step="0.01" aria-label={`UPI ${d.branch} ${d.date}`} className={box} placeholder="N/A" value={upi}
        onChange={(e) => { setUpi(e.target.value); const c = e.target.value === '' ? '' : String(r2(d.mobikwik - +e.target.value)); setCard(c) }}
        onBlur={() => save(upi, card)} /></td>
      <td><input type="number" step="0.01" aria-label={`Card ${d.branch} ${d.date}`} className={box} placeholder="N/A" value={card}
        onChange={(e) => setCard(e.target.value)} onBlur={() => save(upi, card)} /></td>
    </>
  )
}

/** Mobikwik payouts (from its Settlement Reports): what it kept and whether each payout reached the bank. */
function Payouts({ branch }: { branch: string }) {
  const all = useMkPayouts(), lines = useBankLines()
  useEffect(() => { if (all.some((p) => !p.bankLineId)) matchPayouts(lines) }, [all, lines])
  const months = useMemo(() => [...new Set(all.map((p) => p.settledOn.slice(0, 7)))].sort().reverse(), [all])
  const [picked, setPicked] = useState('')
  const month = picked && months.includes(picked) ? picked : months[0] ?? ''
  const rows = all.filter((p) => p.settledOn.startsWith(month) && (!branch || p.branch === branch))
    .sort((a, b) => b.settledOn.localeCompare(a.settledOn) || (a.branch ? branchName(a.branch) : '').localeCompare(b.branch ? branchName(b.branch) : ''))
  if (!months.length) return (
    <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-5 text-sm text-slate-600">
      <b>Payouts and bank:</b> upload Mobikwik's <b>Settlement Report</b> (not the Transactions Report) to see each day's payout per outlet, Mobikwik's fee and GST, and whether the money reached the bank (matched by UTR).
    </div>
  )
  const s = (f: (p: MkPayout) => number) => r2(rows.reduce((t, p) => t + f(p), 0))
  const collected = s((p) => p.collected), kept = s((p) => p.fee + p.gst + p.other), paid = s((p) => p.paid)
  const banked = r2(rows.filter((p) => p.bankLineId).reduce((t, p) => t + p.paid, 0)), waiting = rows.filter((p) => !p.bankLineId)
  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-white" data-testid="mk-payouts">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <p className="text-sm font-semibold text-slate-900">Payouts and bank</p>
        <select aria-label="Payout month" className={inputCls + ' !w-auto !py-1'} value={month} onChange={(e) => setPicked(e.target.value)}>
          {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
        </select>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Collected (UPI + card)" value={money(collected)} note={`${rows.length} payout(s) in ${monthName(month)}`} />
        <Tile label="Mobikwik kept" value={money(kept)} note={`fee, GST and rentals · ${collected ? r2((kept / collected) * 100) : 0}%`} />
        <Tile label="Paid out" value={money(paid)} note="after Mobikwik's charges" />
        <Tile label="Found in the bank" value={money(banked)} note={waiting.length ? `${waiting.length} payout(s) not in an uploaded bank statement yet` : 'every payout found ✓'} tone={waiting.length ? 'amber' : 'green'} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>{['Paid on', 'Outlet', 'Sales of', 'Type', 'Collected', 'Fee', 'GST', 'Rentals / other', 'Paid', 'UTR', 'In the bank'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2">
            {rows.map((p) => (
              <tr key={p.id} data-testid="mk-payout">
                <td className="whitespace-nowrap">{niceDate(p.settledOn)}</td>
                <td className="whitespace-nowrap">{p.branch ? branchName(p.branch) : <span className="text-amber-700">{p.alias ?? p.mid}</span>}</td>
                <td className="whitespace-nowrap">{p.salesDate ? niceDate(p.salesDate) : '—'}</td>
                <td>{p.kind === 'card' ? 'Card' : 'UPI'}{p.payments ? <span className="block text-xs text-slate-400">{p.payments} payments</span> : null}</td>
                <td className="tabular-nums">{inr(p.collected)}</td>
                <td className="tabular-nums">{inr(p.fee)}</td>
                <td className="tabular-nums">{inr(p.gst)}</td>
                <td className="tabular-nums">{p.other ? inr(p.other) : '—'}</td>
                <td className="font-medium tabular-nums">{inr(p.paid)}</td>
                <td className="text-xs text-slate-500">{p.utr}</td>
                <td className="whitespace-nowrap">{p.bankLineId ? <Badge tone="green">{`${niceDate(p.receivedOn!)} · ${(p.receivedFrom ?? '').replace(/ A\/c.*$/, '')}`}</Badge> : <Badge tone="amber">not in bank yet</Badge>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={11} className="!py-6 text-center text-slate-500">No payouts{branch ? ` for ${branchName(branch)}` : ''} in {monthName(month)}.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="border-t-2 border-slate-200 font-semibold [&_td]:px-3 [&_td]:py-2.5">
              <tr><td colSpan={4}>Total</td><td className="tabular-nums">{inr(collected)}</td><td className="tabular-nums">{inr(s((p) => p.fee))}</td><td className="tabular-nums">{inr(s((p) => p.gst))}</td><td className="tabular-nums">{inr(s((p) => p.other))}</td><td className="tabular-nums">{inr(paid)}</td><td colSpan={2} /></tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="px-4 py-3 text-xs text-slate-500">Mobikwik pays each outlet's UPI and card money separately, usually the next day. Its charges are posted as a Journal (Dr Mobikwik Charges and Input GST, Cr Mobikwik - outlet); the money itself is entered from Bank Reconciliation, where a matched credit's Enter Receipt is filled in with the outlet's Mobikwik ledger.</p>
    </div>
  )
}

// Mobikwik: every rupee taken at the counter, by how it was paid — cash, UPI and card.
export default function MobikwikPayments() {
  const R = useReportData()
  const { can } = useApp()
  const auth = useAuth()
  const all = usePaySplits()
  const posDays = usePosDays()
  // The UPI / card split the cashiers pressed on the POS bills (paise -> rupees).
  const posSplits = useMemo(() => posDays.map((x) => ({ branch: x.branch, date: x.date, upi: x.upi / 100, card: x.card / 100 })), [posDays])
  const editable = can('accounts', 'edit') || can('sales', 'edit')
  const [onlyOpen, setOnlyOpen] = useState(false)

  const days = useMemo(() => payDays(inMonth(R.d.entries, R.scope.month).filter((e) => !R.branch || e.branch === R.branch), all, posSplits), [R.d.entries, R.scope.month, R.branch, all, posSplits])
  const rows = days.filter((d) => !onlyOpen || (d.mobikwik > 0 && !d.split && !d.pos))
  const sum = (f: (d: PayDay) => number) => days.reduce((s, d) => s + f(d), 0)
  const cash = sum((d) => d.cash), mk = sum((d) => d.mobikwik), total = sum((d) => d.total)
  const upi = sum((d) => d.upi ?? 0), card = sum((d) => d.card ?? 0)
  const unsplit = days.filter((d) => d.mobikwik > 0 && !d.split && !d.pos)
  // The Mobikwik report (or a typed split) and the POS bills disagree on UPI vs card.
  const posOff = (d: PayDay) => !!(d.split && d.pos && Math.abs(d.split.upi - d.pos.upi) > 1)
  const fromPos = days.filter((d) => d.pos && !d.split).length
  const off = days.filter((d) => (d.split && Math.abs((d.upi ?? 0) + (d.card ?? 0) - d.mobikwik) > 1) || posOff(d))
  const pct = (v: number) => (total ? Math.round((v / total) * 100) + '%' : '—')

  const csv = () => downloadCsv(`PRISIM-Mobikwik-Payments-${R.month || 'all'}.csv`, [
    ['Date', 'Outlet', 'Cash', 'UPI', 'Card', 'Mobikwik (Imprest Book / POS)', 'Mobikwik report', 'Total collected'],
    ...days.map((d) => [d.date, branchName(d.branch), d.cash, d.upi ?? 'N/A', d.card ?? 'N/A', d.mobikwik, d.report ?? '', d.total]),
  ])
  // Mobikwik's Transactions Report: payments added up per outlet and day, UPI / card split filled in, and each day's
  // total checked against the Mobikwik figure in the Imprest Book.
  const fileInput = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const onReport = async (file: File) => {
    setReading(true); setNote(null)
    const r = await readMobikwikFile(file).finally(() => setReading(false))
    if (fileInput.current) fileInput.current.value = ''
    if (!r.ok) return setNote({ ok: false, text: r.reason })
    if (OWN_OUTLET && [...r.days, ...(r.payouts ?? [])].some((d) => d.branch !== OWN_OUTLET)) return setNote({ ok: false, text: 'This report covers other outlets too. Ask the Central Kitchen to upload it.' })
    const now = new Date().toISOString(), by = auth.email ?? 'Demo user'
    saveSplits(r.days.map((d) => ({ branch: d.branch, date: d.date, upi: d.upi, card: d.card, report: d.total, payments: d.payments, file: file.name, addedBy: by, addedAt: now })))
    const all = r2(r.days.reduce((t, d) => t + d.total, 0))
    // A Settlement Report also carries each payout: saved, matched to the bank by UTR, and its charges posted.
    const pays = r.payouts?.length ? savePayouts(r.payouts, file.name, by, bankLinesNow()) : []
    const settled = pays.length ? pays.map((p) => p.settledOn).sort() : []
    void recordUpload(file, {
      id: pays.length ? `mobikwik-settlement:${settled[0]}:${settled[settled.length - 1]}` : `mobikwik:${r.from}:${r.to}`, kind: 'mobikwik',
      date: pays.length ? settled[settled.length - 1] : r.to, from: pays.length ? (settled[0] !== settled[settled.length - 1] ? settled[0] : undefined) : r.from !== r.to ? r.from : undefined, amount: all,
      summary: pays.length
        ? `Mobikwik settlement: ${pays.length} payout(s) ₹${r2(pays.reduce((t, p) => t + p.paid, 0)).toLocaleString('en-IN')} for sales ₹${all.toLocaleString('en-IN')}, ${pays.filter((p) => p.bankLineId).length} found in the bank`
        : `Mobikwik report: ${r.days.reduce((t, d) => t + d.payments, 0).toLocaleString('en-IN')} payments, ₹${all.toLocaleString('en-IN')}, ${r.days.length} outlet-day(s)`,
      link: '/admin/accounting/mobikwik', uploadedBy: by,
    })
    const book = new Map(R.d.entries.map((e) => [e.branch + ':' + e.date, e.mobikwik]))
    const key = (d: { branch: string; date: string }) => d.branch + ':' + d.date
    const agree = r.days.filter((d) => book.has(key(d)) && Math.abs(book.get(key(d))! - d.total) <= 1).length
    const differ = r.days.filter((d) => book.has(key(d)) && Math.abs(book.get(key(d))! - d.total) > 1)
    const noBook = r.days.length - agree - differ.length
    const count = r.days.reduce((t, d) => t + d.payments, 0), total = r.days.reduce((t, d) => t + d.total, 0)
    const when = r.from === r.to ? niceDate(r.from) : `${niceDate(r.from)} – ${niceDate(r.to)}`
    const inBank = pays.filter((p) => p.bankLineId), kept = r2(pays.reduce((t, p) => t + p.fee + p.gst + p.other, 0))
    const payoutNote = pays.length
      ? ` Settlement: ${pays.length} payout(s), ${inr(r2(pays.reduce((t, p) => t + p.paid, 0)))} paid after Mobikwik's charges of ${inr(kept)} (posted to Mobikwik Charges and Input GST); ${inBank.length} found in the bank by UTR${pays.length - inBank.length ? `, ${pays.length - inBank.length} not in an uploaded bank statement yet` : ''}.`
      : ''
    setNote({ ok: true, text: `Mobikwik ${pays.length ? 'settlement report' : 'report'}, sales of ${when}: ${count.toLocaleString('en-IN')} payments, ${inr(r2(total))}, across ${r.days.length} outlet-day(s); UPI and card filled in.` + payoutNote
      + ` Against the Imprest Books: ${agree} agree${differ.length ? `, ${differ.length} differ (${differ.slice(0, 3).map((d) => `${branchName(d.branch)} ${niceDate(d.date)}: report ${inr(d.total)} vs book ${inr(book.get(key(d))!)}`).join('; ')})` : ''}${noBook ? `, ${noBook} have no Imprest Book yet (checked when it is uploaded)` : ''}.`
      + (r.unmatched.length ? ` Not an outlet, left out: ${r.unmatched.map((u) => `${u.name} ${inr(u.total)} (${u.payments} payments)`).join('; ')}.` : '')
      + (r.failed ? ` ${r.failed} failed payment(s) ignored.` : '') })
    const m = r.from.slice(0, 7)
    if (R.months.includes(m)) R.setMonth(m)
  }
  const upload = editable && (
    <>
      <button onClick={() => fileInput.current?.click()} disabled={reading}
        className="inline-flex items-center gap-2 rounded-xl bg-[#7a2228] px-4 py-2 text-sm font-semibold text-white hover:bg-[#5a1a1f] disabled:opacity-50">
        {reading ? <Loader2 size={16} className="animate-spin" /> : <FileUp size={16} />} {reading ? 'Reading…' : 'Upload Mobikwik report'}
      </button>
      <input ref={fileInput} type="file" accept=".xlsx,.xls,.csv,.pdf,application/pdf" hidden aria-label="Mobikwik report" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onReport(f) }} />
    </>
  )
  const banner = <>{editable && <UploadHint kind="mobikwik" className="mb-4" />}{note && <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-sm ${note.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{note.text}</p>}</>
  const picker = <ScopePicker months={R.months} month={R.month} setMonth={R.setMonth} branch={R.branch} setBranch={R.setBranch} monthName={monthName} branches={BRANCHES.filter((b) => b.id !== 'CK')} />

  if (!days.length) return <div><EmptyReport note={banner} title="Mobikwik Payments" period={R.label} icon={Wallet} actions={<>{picker}{upload}</>} text="Cash, UPI and card figures appear once Imprest Books are uploaded for this period. The Mobikwik report then fills in UPI and card for those days." /><Payouts branch={R.branch} /></div>

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader title="Mobikwik Payments" period={R.label} actions={<>{picker}{upload}</>} onCsv={csv} />
      {banner}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Total collected at the counter" value={money(total)} note={`${days.length} outlet-days`} />
        <Tile label="Cash" value={money(cash)} note={`${pct(cash)} of the total`} />
        <Tile label="UPI" value={unsplit.length && !upi ? 'N/A' : money(upi)} note={unsplit.length ? `${unsplit.length} day(s) not split yet` : `${pct(upi)} of the total${fromPos ? ` · ${fromPos} day(s) from the POS` : ''}`} tone={unsplit.length ? 'amber' : 'slate'} />
        <Tile label="Credit / debit card" value={unsplit.length && !card ? 'N/A' : money(card)} note={`Mobikwik total ${money(mk)}`} tone={unsplit.length ? 'amber' : 'slate'} />
      </div>

      {/* How the money came in */}
      <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4">
        <p className="mb-2 text-sm font-semibold text-slate-900">How customers paid</p>
        <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
          <span title="Cash" style={{ width: pct(cash) }} className="bg-emerald-500" />
          <span title="UPI" style={{ width: pct(upi) }} className="bg-sky-500" />
          <span title="Card" style={{ width: pct(card) }} className="bg-violet-500" />
          <span title="Mobikwik, not split" style={{ width: pct(Math.max(0, mk - upi - card)) }} className="bg-amber-300" />
        </div>
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5"><Banknote size={14} className="text-emerald-600" />Cash {pct(cash)}</span>
          <span className="inline-flex items-center gap-1.5"><Smartphone size={14} className="text-sky-600" />UPI {pct(upi)}</span>
          <span className="inline-flex items-center gap-1.5"><CreditCard size={14} className="text-violet-600" />Card {pct(card)}</span>
          {mk - upi - card > 1 && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-300" />Mobikwik not split {pct(mk - upi - card)}</span>}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <p className="text-sm text-slate-600">Cash and the Mobikwik total come from the Imprest Book or the POS. POS days take UPI and card from the bills until the Mobikwik report comes. {editable ? 'Upload the Mobikwik report to fill in UPI and card, or type the UPI figure; card fills in as the rest.' : ''}</p>
          <label className="inline-flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Only days not split ({unsplit.length})</label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>{['Date', 'Outlet', 'Cash', 'UPI', 'Card', 'Mobikwik (Imprest Book / POS)', 'Mobikwik report', 'Total', ''].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-4 [&_td]:py-2">
              {rows.map((d) => {
                const bad = d.split && Math.abs((d.upi ?? 0) + (d.card ?? 0) - d.mobikwik) > 1
                return (
                  <tr key={d.branch + d.date}>
                    <td className="whitespace-nowrap">{niceDate(d.date)}</td>
                    <td>{branchName(d.branch)}</td>
                    <td className="tabular-nums">{inr(d.cash)}</td>
                    <SplitCells key={d.split?.addedAt ?? 'none'} d={d} editable={editable && d.mobikwik > 0} by={auth.email ?? 'Demo user'} />
                    <td className="tabular-nums">{inr(d.mobikwik)}</td>
                    <td className="tabular-nums">{d.report != null ? <>{inr(d.report)}{d.split?.payments ? <span className="block text-xs text-slate-400">{d.split.payments} payments</span> : null}</> : <span className="text-slate-400">—</span>}</td>
                    <td className="font-semibold tabular-nums">{inr(d.total)}</td>
                    <td>{d.report != null && Math.abs(d.report - d.mobikwik) > 1 ? <Badge tone="red">report {d.report > d.mobikwik ? '+' : '−'}{inr(Math.abs(r2(d.report - d.mobikwik)))} vs book</Badge> : d.mobikwik <= 0 ? null : bad ? <Badge tone="red">UPI + card ≠ Mobikwik</Badge> : posOff(d) ? <span title="Check whether the cashier pressed UPI or Card on the right bills"><Badge tone="red">{`POS: UPI ${inr(d.pos!.upi)} · card ${inr(d.pos!.card)}`}</Badge></span> : d.report != null ? <Badge tone="green">matches report</Badge> : d.split ? <Badge tone="green">split</Badge> : d.pos ? <Badge tone="blue">from POS</Badge> : <Badge tone="amber">not split</Badge>}</td>
                  </tr>
                )
              })}
              {!rows.length && <tr><td colSpan={9} className="!py-8 text-center text-slate-500">Every day is split.</td></tr>}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 font-semibold [&_td]:px-4 [&_td]:py-2.5">
              <tr><td colSpan={2}>Total</td><td className="tabular-nums">{inr(r2(cash))}</td><td className="tabular-nums">{inr(r2(upi))}</td><td className="tabular-nums">{inr(r2(card))}</td><td className="tabular-nums">{inr(r2(mk))}</td><td className="tabular-nums">{days.some((d) => d.report != null) ? inr(r2(sum((d) => d.report ?? 0))) : '—'}</td><td className="tabular-nums">{inr(r2(total))}</td><td>{off.length ? <Badge tone="red">{off.length} to fix</Badge> : null}</td></tr>
            </tfoot>
          </table>
        </div>
      </div>
      <Payouts branch={R.branch} />
    </div>
  )
}
