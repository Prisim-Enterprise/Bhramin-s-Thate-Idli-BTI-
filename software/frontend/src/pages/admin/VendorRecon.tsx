import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Scale } from 'lucide-react'
import { Badge, Card } from '../../components/ui'
import { downloadCsv } from '../../components/report'
import { niceDate } from '../../data/entries'
import { branchName, inr } from '../../data/mock'
import { vendorStatements, type VendorStatement } from '../../data/vendorRecon'
import { useBooks } from './tally/useBooks'

// Vendor ledger reconciliation: what each vendor billed, what we paid, what is still open and for how long,
// and a check against the balance on the vendor's own statement.

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const r2 = (n: number) => Math.round(n * 100) / 100
const amt = (n: number) => (Math.abs(n) < 0.005 ? '—' : inr(n))

export default function VendorRecon() {
  const books = useBooks()
  const [asOn, setAsOn] = useState(today())
  const rows = useMemo(() => vendorStatements(books.vouchers, books.custom, asOn), [books, asOn])
  const [open, setOpen] = useState<string | null>(null)
  const [theirs, setTheirs] = useState<Record<string, string>>({})
  const sum = (f: (s: VendorStatement) => number) => r2(rows.reduce((t, s) => t + f(s), 0))
  const csv = () => downloadCsv(`PRISIM-Vendor-Reconciliation-${asOn}.csv`, [
    ['Vendor', 'Billed', 'Paid', 'Balance owed', '0-30 days', '31-60 days', '61-90 days', 'Over 90 days', 'Vendor statement balance', 'Difference'],
    ...rows.map((s) => { const t = Number(theirs[s.ledger]); const has = theirs[s.ledger] !== undefined && theirs[s.ledger] !== ''; return [s.ledger, s.billed, s.paid, s.balance, s.ageing.d30, s.ageing.d60, s.ageing.d90, s.ageing.over90, has ? t : '', has ? r2(s.balance - t) : ''] }),
  ])

  return (
    <Card className="mt-6" pad={false} title={<span className="flex items-center gap-2"><Scale size={16} className="text-[#7a5232]" />Vendor ledger reconciliation</span>}
      actions={<div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-slate-500">As on <input aria-label="As on" type="date" className="ml-1 rounded-md border border-slate-300 px-2 py-1 text-xs" value={asOn} onChange={(e) => e.target.value && setAsOn(e.target.value)} /></label>
        <button className="text-xs font-medium text-[#7a5232] hover:underline" onClick={csv}>Download</button>
      </div>}>
      <p className="px-4 pt-3 text-sm text-slate-500">Every vendor ledger, from the books: bills (purchase vouchers, posted bills) and payments (bank, cash, Cash Book). Payments clear the oldest bills first. Type the balance on the vendor’s own statement to see the difference.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm" data-testid="vendor-recon">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>{['', 'Vendor', 'Billed', 'Paid', 'We owe', '0–30 days', '31–60', '61–90', 'Over 90', 'Vendor’s statement says', 'Difference'].map((h, i) => <th key={i} className={`px-3 py-2.5 font-medium ${i >= 2 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const raw = theirs[s.ledger] ?? ''
              const diff = raw === '' ? null : r2(s.balance - Number(raw))
              const isOpen = open === s.ledger
              return (
                <Fragment key={s.ledger}>
                  <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setOpen(isOpen ? null : s.ledger)} data-testid="vendor-recon-row">
                    <td className="pl-3 text-slate-400">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                    <td className="py-2 font-medium text-slate-900">{s.ledger}{s.advance > 0 && <span className="ml-2"><Badge tone="violet">{`advance ${inr(s.advance)}`}</Badge></span>}</td>
                    <td className="px-3 text-right tabular-nums">{amt(s.billed)}</td>
                    <td className="px-3 text-right tabular-nums">{amt(s.paid)}</td>
                    <td className={`px-3 text-right font-semibold tabular-nums ${s.balance > 0.5 ? 'text-amber-700' : 'text-emerald-700'}`}>{s.balance > 0.5 ? inr(s.balance) : s.balance < -0.5 ? `${inr(-s.balance)} paid ahead` : 'Nothing due'}</td>
                    <td className="px-3 text-right tabular-nums">{amt(s.ageing.d30)}</td>
                    <td className="px-3 text-right tabular-nums">{amt(s.ageing.d60)}</td>
                    <td className="px-3 text-right tabular-nums">{amt(s.ageing.d90)}</td>
                    <td className={`px-3 text-right tabular-nums ${s.ageing.over90 ? 'font-medium text-rose-700' : ''}`}>{amt(s.ageing.over90)}</td>
                    <td className="px-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <input aria-label={`Vendor statement balance for ${s.ledger}`} type="number" step="0.01" placeholder="balance" className="w-28 rounded-md border border-slate-300 px-2 py-1 text-right text-xs tabular-nums" value={raw} onChange={(e) => setTheirs({ ...theirs, [s.ledger]: e.target.value })} />
                    </td>
                    <td className="px-3 text-right tabular-nums">{diff == null ? <span className="text-slate-400">—</span> : Math.abs(diff) < 0.5 ? <Badge tone="green">Matches</Badge> : <span className="font-semibold text-rose-700">{inr(Math.abs(diff))}<span className="block text-[11px] font-normal">{diff > 0 ? 'more in our books' : 'less in our books'}</span></span>}</td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-slate-50/60"><td /><td colSpan={10} className="py-3 pr-3">
                      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                        <div>
                          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Ledger</p>
                          <table className="w-full text-xs">
                            <thead className="text-slate-500"><tr><th className="py-1 text-left font-medium">Date</th><th className="text-left font-medium">Type</th><th className="text-left font-medium">Ref</th><th className="text-left font-medium">Outlet</th><th className="text-right font-medium">Bill</th><th className="text-right font-medium">Paid</th><th className="text-right font-medium">Balance</th></tr></thead>
                            <tbody>
                              {s.opening ? <tr><td className="py-1" colSpan={6}>Opening balance</td><td className="text-right tabular-nums">{inr(s.opening)}</td></tr> : null}
                              {s.lines.map((l, i) => (
                                <tr key={i} className="border-t border-slate-100" title={l.narration}>
                                  <td className="py-1">{niceDate(l.date)}</td><td>{l.type}</td><td>{l.ref || '—'}</td><td>{branchName(l.branch)}</td>
                                  <td className="text-right tabular-nums">{l.bill ? inr(l.bill) : ''}</td><td className="text-right tabular-nums">{l.paid ? inr(l.paid) : ''}</td>
                                  <td className="text-right font-medium tabular-nums">{inr(l.balance)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div>
                          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Bills still open</p>
                          {s.open.length ? (
                            <ul className="divide-y divide-slate-100 text-xs">
                              {s.open.map((b, i) => (
                                <li key={i} className="flex items-center justify-between gap-2 py-1">
                                  <span>{b.date ? niceDate(b.date) : ''} {b.ref}{b.open < b.amount ? <span className="text-slate-400"> (part paid of {inr(b.amount)})</span> : null}</span>
                                  <span className="tabular-nums"><b>{inr(b.open)}</b> <span className={b.days > 90 ? 'text-rose-700' : b.days > 30 ? 'text-amber-700' : 'text-slate-400'}>{b.date ? `${b.days} d` : ''}</span></span>
                                </li>
                              ))}
                            </ul>
                          ) : <p className="text-xs text-emerald-700">Every bill is paid.</p>}
                        </div>
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              )
            })}
            {!rows.length && <tr><td colSpan={11} className="py-6 text-center text-slate-500">No vendor ledgers yet. Vendors appear here once a bill is posted or a payment is made to a ledger under Sundry Creditors.</td></tr>}
            {rows.length > 0 && (
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                <td /><td className="py-2">Total</td><td className="px-3 text-right">{inr(sum((s) => s.billed))}</td><td className="px-3 text-right">{inr(sum((s) => s.paid))}</td><td className="px-3 text-right">{inr(sum((s) => s.balance))}</td>
                <td className="px-3 text-right">{inr(sum((s) => s.ageing.d30))}</td><td className="px-3 text-right">{inr(sum((s) => s.ageing.d60))}</td><td className="px-3 text-right">{inr(sum((s) => s.ageing.d90))}</td><td className="px-3 text-right">{inr(sum((s) => s.ageing.over90))}</td><td /><td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
