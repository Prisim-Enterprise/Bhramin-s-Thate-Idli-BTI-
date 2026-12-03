import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { Badge, Card, PageHeader, Table } from '@bti/components/ui'
import { Tile } from '@bti/components/report'
import { monthName } from '@bti/data/analytics'
import { BRANCHES, inr } from '@bti/data/mock'
import { posRuleOf } from '@bti/data/posBooks'
import { usePos } from '@bti/data/posStore'
import { useBooks } from '@bti/pages/admin/tally/useBooks'
import { gstByMonth } from '@bti/pages/admin/reports/SalesEntry'

// Sales across the whole company, from the books (Imprest Book, POS days and ODC catering), and the POS rules
// that decide how bills are made. The rules are changed on POS Setup; this page shows what is in force.

const r2 = (n: number) => Math.round(n * 100) / 100
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const RULE_NAME = { 'pos-only': 'POS only', 'pos-and-petpooja': 'POS + Petpooja', petpooja: 'Petpooja (Imprest Book)' } as const

export default function Sales() {
  const books = useBooks()
  const { config } = usePos()
  const outlets = BRANCHES.filter((b) => b.id !== 'CK')
  const months = useMemo(() => [...new Set([today().slice(0, 7), ...gstByMonth(books.vouchers, books.manual, '').map((g) => g.m)])].sort().reverse(), [books])
  const [month, setMonth] = useState(months[0])
  const rows = useMemo(() => [...outlets, BRANCHES.find((b) => b.id === 'CK')!].filter(Boolean).map((b) => {
    const g = gstByMonth(books.vouchers, books.manual, b.id).find((x) => x.m === month)
    return { b, g, gst: g ? r2(g.cgst + g.sgst + g.igst) : 0 }
  }), [books, month]) // eslint-disable-line react-hooks/exhaustive-deps
  const sum = (f: (r: (typeof rows)[number]) => number) => r2(rows.reduce((s, r) => s + f(r), 0))
  const taxable = sum((r) => r.g?.taxable ?? 0), gst = sum((r) => r.gst), noGst = sum((r) => r.g?.noGst ?? 0)
  const sel = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700'
  const rate = config?.gstRate != null ? config.gstRate / 100 : null

  return (
    <>
      <PageHeader title="Sales" subtitle={`Every outlet's sales and GST for ${monthName(month)}, from the books, and the POS rules in force`}
        actions={<select aria-label="Month" className={sel} value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>} />

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Taxable sales" value={inr(taxable)} note="all outlets, excluding GST" />
        <Tile label="Output GST" value={inr(gst)} note={`CGST ${inr(sum((r) => r.g?.cgst ?? 0))} · SGST ${inr(sum((r) => r.g?.sgst ?? 0))}`} />
        <Tile label="Sales with GST" value={inr(r2(taxable + gst))} />
        <Tile label="Sales without GST" value={inr(noGst)} note="e.g. ODC entered without GST" />
      </div>

      <Card title="By outlet" pad={false} className="mb-4" actions={<Link to="/admin/accounting/sales-entry" className="inline-flex items-center gap-1 text-xs font-medium text-[#7a2228]">Sales Entry <ExternalLink size={12} /></Link>}>
        <Table head={['Outlet', 'Billing', 'Taxable', 'CGST 2.5%', 'SGST 2.5%', 'With GST', 'GST from Imprest Book', 'from POS', 'from ODC', 'Without GST']}>
          {rows.map(({ b, g, gst: og }) => (
            <tr key={b.id} data-testid="ctl-sales-row">
              <td className="font-medium text-slate-900">{b.name}</td>
              <td>{b.id === 'CK' ? <span className="text-slate-400">—</span> : <Badge tone="slate">{RULE_NAME[posRuleOf(config, b.id)]}</Badge>}</td>
              <td className="tabular-nums">{g ? inr(g.taxable) : '—'}</td>
              <td className="tabular-nums">{g ? inr(g.cgst) : '—'}</td>
              <td className="tabular-nums">{g ? inr(g.sgst) : '—'}</td>
              <td className="font-semibold tabular-nums">{g ? inr(r2(g.taxable + og)) : '—'}</td>
              <td className="tabular-nums">{g?.imprest ? inr(g.imprest) : '—'}</td>
              <td className="tabular-nums">{g?.pos ? inr(g.pos) : '—'}</td>
              <td className="tabular-nums">{g?.odc ? inr(g.odc) : '—'}</td>
              <td className="tabular-nums">{g?.noGst ? inr(g.noGst) : '—'}</td>
            </tr>
          ))}
          <tr className="bg-slate-50 font-semibold"><td>Total</td><td /><td>{inr(taxable)}</td><td>{inr(sum((r) => r.g?.cgst ?? 0))}</td><td>{inr(sum((r) => r.g?.sgst ?? 0))}</td><td>{inr(r2(taxable + gst))}</td>
            <td>{inr(sum((r) => r.g?.imprest ?? 0))}</td><td>{inr(sum((r) => r.g?.pos ?? 0))}</td><td>{inr(sum((r) => r.g?.odc ?? 0))}</td><td>{inr(noGst)}</td></tr>
        </Table>
      </Card>

      <Card title="POS rules in force" actions={<Link to="/admin/pos/setup" className="inline-flex items-center gap-1 text-xs font-medium text-[#7a2228]">Change on POS Setup <ExternalLink size={12} /></Link>}>
        {config ? (
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs text-slate-500">GST on bills</dt><dd className="font-medium">{config.gstMode === 'included' ? 'Included in prices' : config.gstMode === 'added' ? 'Added on top' : 'Not chosen yet (no bills)'}</dd></div>
            <div><dt className="text-xs text-slate-500">GST rate</dt><dd className="font-medium">{rate != null ? `${rate}% (CGST ${rate / 2}% + SGST ${rate / 2}%)` : '—'}</dd></div>
            <div><dt className="text-xs text-slate-500">Round off</dt><dd className="font-medium">{config.roundOff ? 'Whole rupees: 50p or less down, above 50p up' : 'Off'}</dd></div>
            <div><dt className="text-xs text-slate-500">Menu</dt><dd className="font-medium">{config.menu.length} items</dd></div>
          </dl>
        ) : <p className="text-sm text-slate-500">The POS has not been set up yet. Open POS Setup to choose GST, round off and the menu.</p>}
        <p className="mt-3 text-xs text-slate-500">Parcel container charges carry 5% GST (2.5% + 2.5%); aggregator discounts go to the debit side; payment modes are cash, UPI and card (UPI and card settle through Mobikwik).</p>
      </Card>
    </>
  )
}
