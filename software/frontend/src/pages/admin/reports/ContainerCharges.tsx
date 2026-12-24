import { useMemo, useState } from 'react'
import { Package } from 'lucide-react'
import { EmptyReport, ReportHeader, ScopePicker, Tile, downloadCsv, money } from '../../../components/report'
import { Badge } from '../../../components/ui'
import { monthName, useReportData } from '../../../data/analytics'
import { niceDate } from '../../../data/entries'
import { BRANCHES, branchName, inr } from '../../../data/mock'
import { useSettlements } from '../../../data/settlements'
import { CONTAINER_GST, containerRows, type ContainerRow } from '../../../data/containers'

// Container (parcel) charges by month and outlet: the outlet's own parcel orders and Swiggy / Zomato orders,
// with the 5% GST on each: the outlet's part is credited to Output CGST @ 2.5% and Output SGST @ 2.5%; the partners' part they pay for you (sec 9(5)).

const r2 = (n: number) => Math.round(n * 100) / 100
const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) }
const GST_PCT = `${CONTAINER_GST * 100}%`

export default function ContainerCharges() {
  const R = useReportData()
  const all = useSettlements()
  const entries = R.d.entries
  const months = useMemo(() => [...new Set([
    ...entries.filter((e) => e.container).map((e) => e.date.slice(0, 7)),
    ...all.filter((s) => s.packaging).map((s) => s.date.slice(0, 7)),
  ])].sort().reverse(), [entries, all])
  const [picked, setMonth] = useState<string | null>(null)
  const month = picked === '' ? '' : picked && months.includes(picked) ? picked : months[0] ?? ''
  const [branch, setBranch] = useState('')
  const from = month ? month + '-01' : '0000-01-01', to = month ? monthEnd(month) : '9999-12-31'

  const rows = useMemo(() => containerRows(entries, all, from, to, branch), [entries, all, from, to, branch])
  const sum = (f: (r: ContainerRow) => number) => r2(rows.reduce((t, r) => t + f(r), 0))
  const total = sum((r) => r.total), swiggy = sum((r) => r.swiggy), zomato = sum((r) => r.zomato), outlet = sum((r) => r.outlet)
  const outletGst = sum((r) => r.outletGst), partnerGst = sum((r) => r.partnerGst), bookedGst = sum((r) => r.bookedGst)
  const missing = rows.filter((r) => r.missing.length)
  const noBooks = rows.filter((r) => r.noImprest)
  const days = useMemo(() => entries.filter((e) => e.container && e.date >= from && e.date <= to && (!branch || e.branch === branch))
    .sort((a, b) => b.date.localeCompare(a.date) || branchName(a.branch).localeCompare(branchName(b.branch))), [entries, from, to, branch])

  const label = month ? monthName(month) : 'All months'
  const shown = rows.filter((r) => r.total || r.swiggy || r.zomato)
  const picker = <ScopePicker months={months} month={month} setMonth={setMonth} branch={branch} setBranch={setBranch} monthName={monthName} branches={BRANCHES.filter((b) => b.id !== 'CK')} />
  const csv = () => downloadCsv(`PRISIM-Container-charges-${month || 'all'}.csv`, [
    ['Outlet', 'Container charges (Imprest, all parcel orders)', 'Swiggy packaging', 'Zomato packaging', 'Outlet parcel (counter, Rapido, others)', `GST ${GST_PCT} on outlet parcel (Cr Output CGST + SGST)`, `GST ${GST_PCT} on Swiggy + Zomato packaging (paid by them, sec 9(5))`, 'Statements missing'],
    ...rows.map((r) => [branchName(r.branch), r.total, r.swiggy, r.zomato, r.outlet, r.outletGst, r.partnerGst, r.missing.join(' ')]),
    ['Total', total, swiggy, zomato, outlet, outletGst, partnerGst, ''],
  ])

  if (!months.length) return <EmptyReport title="Container Charges" period="" icon={Package} text="Nothing yet. Container charges appear once Imprest Books are uploaded on Accounting; Swiggy and Zomato packaging once their weekly statements are uploaded on Reconcile." />

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader title="Container Charges" period={label + (branch ? ` · ${branchName(branch)}` : '')} actions={picker} onCsv={rows.length ? csv : undefined} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="All parcel orders (Imprest Books)" value={money(total)} note={`GST ${GST_PCT} on it: ${money(bookedGst)}`} />
        <Tile label="Swiggy + Zomato packaging" value={money(r2(swiggy + zomato))} note={`Swiggy ${money(swiggy)} · Zomato ${money(zomato)}`} />
        <Tile label="Outlet parcel (counter, Rapido, others)" value={money(outlet)} note="all parcel orders − Swiggy − Zomato" />
        <Tile label={`GST ${GST_PCT} on outlet parcel`} value={money(outletGst)} note="Credit: CGST 2.5% + SGST 2.5%" tone="green" />
      </div>

      {missing.length > 0 && (
        <p data-testid="container-missing" className="mb-5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <b>Statements missing:</b> {missing.map((r) => `${branchName(r.branch)} (${r.missing.map((p) => (p === 'swiggy' ? 'Swiggy' : 'Zomato')).join(', ')})`).join('; ')}.
          {' '}Until they are uploaded on Reconcile, those partners' packaging is still counted in the outlet parcel figure.
        </p>
      )}
      {noBooks.length > 0 && (
        <p data-testid="container-nobooks" className="mb-5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <b>Imprest Books missing:</b> Swiggy/Zomato statements show packaging for days with no Imprest Book uploaded:{' '}
          {noBooks.map((r) => `${branchName(r.branch)} ${inr(r.noImprest)}`).join('; ')}. Upload those days' Imprest Books to split them.
        </p>
      )}

      <div className="mb-5 rounded-xl border border-slate-200 bg-white">
        <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">By outlet · {label}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm" data-testid="container-outlets">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>{['Outlet', 'All parcel orders', 'Swiggy', 'Zomato', 'Outlet parcel', `GST ${GST_PCT} · Cr CGST + SGST`, `GST ${GST_PCT} · paid by Swiggy/Zomato`, ''].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:tabular-nums">
              {shown.map((r) => (
                <tr key={r.branch} data-testid="container-row">
                  <td className="whitespace-nowrap">{branchName(r.branch)}</td>
                  <td>{inr(r.total)}</td><td>{r.swiggy ? inr(r.swiggy) : '—'}</td><td>{r.zomato ? inr(r.zomato) : '—'}</td>
                  <td className={r.outlet < 0 ? 'text-rose-600' : ''}>{inr(r.outlet)}</td>
                  <td className="font-medium text-emerald-700">{inr(r.outletGst)}</td><td>{r.partnerGst ? inr(r.partnerGst) : '—'}</td>
                  <td>{r.missing.length ? <Badge tone="amber">statement missing</Badge> : <Badge tone="green">complete</Badge>}</td>
                </tr>
              ))}
              {shown.length > 0 && (
                <tr className="bg-slate-50 font-semibold">
                  <td>Total</td><td>{inr(total)}</td><td>{inr(swiggy)}</td><td>{inr(zomato)}</td><td>{inr(outlet)}</td>
                  <td className="text-emerald-700">{inr(outletGst)}</td><td>{inr(partnerGst)}</td><td />
                </tr>
              )}
              {!shown.length && <tr><td colSpan={8} className="!py-4 text-center text-slate-500">No container charges in {label}.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4" data-testid="container-entry">
          <p className="mb-2 text-sm font-semibold text-slate-900">How it goes into the books · {label}</p>
          <table className="w-full text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr><th className="py-1 text-left font-semibold">Ledger</th><th className="py-1 text-right font-semibold">Dr</th><th className="py-1 text-right font-semibold">Cr</th></tr></thead>
            <tbody className="divide-y divide-slate-100 [&_td]:py-1.5 [&_td]:tabular-nums">
              <tr><td>Cash / Mobikwik / Swiggy / Zomato (collected)</td><td className="text-right">{inr(r2(total + bookedGst))}</td><td /></tr>
              <tr><td className="pl-4">Container Charges (income)</td><td /><td className="text-right">{inr(total)}</td></tr>
              <tr><td className="pl-4">Output CGST @ 2.5%: outlet parcel</td><td /><td className="text-right font-medium text-emerald-700">{inr(r2(outletGst / 2))}</td></tr>
              <tr><td className="pl-4">Output SGST @ 2.5%: outlet parcel</td><td /><td className="text-right font-medium text-emerald-700">{inr(r2(outletGst - r2(outletGst / 2)))}</td></tr>
              <tr><td className="pl-4">Output CGST @ 2.5%: Swiggy/Zomato packaging</td><td /><td className="text-right">{inr(r2(partnerGst / 2))}</td></tr>
              <tr><td className="pl-4">Output SGST @ 2.5%: Swiggy/Zomato packaging</td><td /><td className="text-right">{inr(r2(partnerGst - r2(partnerGst / 2)))}</td></tr>
            </tbody>
          </table>
          <p className="mt-3 text-xs text-slate-500">The Imprest Book's CGST + SGST are worked out on food + container, so this GST is already inside the Output CGST and SGST posted each day. Nothing is added a second time.</p>
        </div>
        <div className="min-w-0 rounded-xl bg-amber-50 p-4 text-sm text-amber-900" data-testid="container-95">
          <p className="mb-1 font-semibold">Check with your CA: GST on Swiggy / Zomato packaging</p>
          <p>Swiggy and Zomato collect and pay the 5% GST on their orders, packaging included (section 9(5)). It shows on their statements as "GST paid on behalf of the restaurant".
            The Imprest Book also credits it to Output GST, so {money(partnerGst)} of container GST ({label}) is in Output CGST + SGST although the partners have paid it.
            When filing GSTR-3B, only the outlet parcel GST ({money(outletGst)}) is yours to pay on containers.</p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Day by day (Imprest Books)</p>
        <div className="max-h-[480px] overflow-auto">
          <table className="w-full min-w-[520px] text-left text-sm" data-testid="container-days">
            <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Date', 'Outlet', 'Container charges', `GST ${GST_PCT}`, 'With GST'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:tabular-nums">
              {days.map((e) => (
                <tr key={e.id}><td className="whitespace-nowrap">{niceDate(e.date)}</td><td className="whitespace-nowrap">{branchName(e.branch)}</td>
                  <td>{inr(e.container)}</td><td>{inr(r2(e.container * CONTAINER_GST))}</td><td>{inr(r2(e.container * (1 + CONTAINER_GST)))}</td></tr>
              ))}
              {!days.length && <tr><td colSpan={5} className="!py-4 text-center text-slate-500">No days with container charges in {label}.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
