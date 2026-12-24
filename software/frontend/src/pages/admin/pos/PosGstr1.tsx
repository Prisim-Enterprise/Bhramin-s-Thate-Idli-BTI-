import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Card, Field, Stat, inputCls } from '../../../components/ui'
import { downloadCsv } from '../../../components/report'
import { useApp } from '../../../context/AppContext'
import { BRANCHES, branchName } from '../../../data/mock'
import { CHANNEL_NAME, indiaDate, type Channel } from '../../../data/posRules'
import { gstr1Figures, usePos } from '../../../data/posStore'
import type { PosGstr1 } from '../../../lib/api'
import { OpsHeader, selCls } from '../ops/shared'

// POS phase 6: the GSTR-1 figures from this app's POS bills, for a month.
//  - Table 7, B2C (others): counter bills by GST rate, place of supply = the state of the GSTIN.
//  - Table 14: orders through Swiggy / Zomato / Rapido, shown apart (sec 9(5): the app pays the GST). Confirm with the CA.
//  - Table 12, HSN / SAC summary, and Table 13, documents issued (each bill number series, with cancelled bills).
// Petpooja bills and ODC invoices are not in here.

const STATES: Record<string, string> = { '29': 'Karnataka', '33': 'Tamil Nadu', '32': 'Kerala', '36': 'Telangana', '37': 'Andhra Pradesh', '27': 'Maharashtra' }
const rs = (paise: number) => Math.round(paise) / 100
const money = (paise: number) => rs(paise).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const monthName = (m: string) => new Date(m + '-01T00:00:00').toLocaleString('en-IN', { month: 'long', year: 'numeric' })
const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10)

export default function PosGstr1() {
  const { outlet: myOutlet } = useApp()
  const { config, version } = usePos()
  const today = indiaDate(new Date())
  const [month, setMonth] = useState(today.slice(0, 7))
  const [outlet, setOutlet] = useState(myOutlet ?? '')
  const [data, setData] = useState<PosGstr1 | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setError(null)
    gstr1Figures(month + '-01', lastDay(month), outlet || null).then((d) => {
      if (!live) return
      // The server gives every outlet the login can see; one outlet's figures come from its bill series.
      setData(outlet ? { rates: d.rates, series: d.series.filter((s) => s.branch === outlet) } : d)
    }, (e) => { if (live) { setData(null); setError('GSTR-1 figures need internet. ' + (e instanceof Error ? e.message : String(e))) } })
    return () => { live = false }
  }, [month, outlet, version])

  const gstin = config?.gstin ?? ''
  const pos = gstin ? `${gstin.slice(0, 2)}-${STATES[gstin.slice(0, 2)] ?? 'State'}` : '—'
  const sac = config?.sac || '996331'
  const rates = useMemo(() => (data?.rates ?? []).filter((r) => r.bills), [data])
  const b2c = rates.filter((r) => r.channel === 'counter')
  const apps = rates.filter((r) => r.channel !== 'counter')
  const sum = (rows: typeof rates, k: 'taxable' | 'tax' | 'total' | 'bills') => rows.reduce((s, r) => s + r[k], 0)
  const series = data?.series ?? []
  const outletOnlyRates = !!outlet && !myOutlet // rates come for every outlet the login sees; say so when one outlet is picked

  const csv = () => downloadCsv(`PRISIM-GSTR1-POS-${month}${outlet ? '-' + branchName(outlet) : ''}.csv`, [
    ['Table 7: B2C (others)'], ['Place of supply', 'Rate %', 'Taxable value', 'CGST', 'SGST', 'Cess'],
    ...b2c.map((r) => [pos, r.rate / 100, rs(r.taxable), rs(r.tax / 2), rs(r.tax / 2), 0]),
    [], ['Table 14: through e-commerce operators (sec 9(5))'], ['App', 'Rate %', 'Orders', 'Taxable value', 'GST worked out'],
    ...apps.map((r) => [CHANNEL_NAME[r.channel as Channel] ?? r.channel, r.rate / 100, r.bills, rs(r.taxable), rs(r.tax)]),
    [], ['Table 12: HSN / SAC summary'], ['SAC', 'Description', 'UQC', 'Total value', 'Taxable value', 'CGST', 'SGST'],
    ...[...new Set(rates.map((r) => r.rate))].map((rate) => { const rr = rates.filter((r) => r.rate === rate); return [sac, 'Restaurant services', 'NA', rs(sum(rr, 'total')), rs(sum(rr, 'taxable')), rs(sum(rr, 'tax') / 2), rs(sum(rr, 'tax') / 2)] }),
    [], ['Table 13: documents issued'], ['Nature of document', 'Outlet', 'Sr. no. from', 'Sr. no. to', 'Total number', 'Cancelled', 'Net issued'],
    ...series.map((s) => ['Invoices for outward supply', branchName(s.branch), s.first, s.last, s.issued, s.cancelled, s.issued - s.cancelled]),
  ])

  const th = (h: string, right = false) => <th key={h} className={`px-3 py-2.5 font-medium ${right ? 'text-right' : 'text-left'}`}>{h}</th>
  const td = 'px-3 py-2 text-right tabular-nums'

  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="GSTR-1 from POS bills" after={<span className="text-xs text-slate-500">{monthName(month)}</span>}>
        {!myOutlet && <select aria-label="Outlet" className={selCls} value={outlet} onChange={(e) => setOutlet(e.target.value)}><option value="">All outlets</option>{BRANCHES.filter((b) => b.id !== 'CK').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
        <Button variant="secondary" onClick={csv}>Download</Button>
      </OpsHeader>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Month"><input type="month" aria-label="Month" className={inputCls} value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field>
      </div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {outletOnlyRates && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">GSTR-1 is filed for the whole GSTIN. Tables 7, 12 and 14 below are for every outlet; Table 13 is for {branchName(outlet)} only.</p>}

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="B2C taxable value" value={'₹' + money(sum(b2c, 'taxable'))} hint={`${sum(b2c, 'bills')} counter bills`} />
        <Stat label="Output GST (B2C)" value={'₹' + money(sum(b2c, 'tax'))} hint={`CGST ₹${money(sum(b2c, 'tax') / 2)} + SGST ₹${money(sum(b2c, 'tax') / 2)}`} />
        <Stat label="Through Swiggy / Zomato / Rapido" value={'₹' + money(sum(apps, 'taxable'))} hint={`${sum(apps, 'bills')} orders, taxable value`} />
        <Stat label="Bills issued" value={String(series.reduce((s, x) => s + x.issued, 0))} hint={`${series.reduce((s, x) => s + x.cancelled, 0)} cancelled`} />
      </div>

      <Card title="Table 7: B2C (others), counter bills" pad={false} className="mb-4">
        <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm" data-testid="gstr1-b2c">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr>{th('Place of supply')}{th('Rate', true)}{th('Taxable value', true)}{th('CGST', true)}{th('SGST', true)}{th('Cess', true)}</tr></thead>
          <tbody>
            {b2c.map((r) => <tr key={r.rate} className="border-t border-slate-100"><td className="px-3 py-2">{pos}</td><td className={td}>{r.rate / 100}%</td><td className={td}>{money(r.taxable)}</td><td className={td}>{money(r.tax / 2)}</td><td className={td}>{money(r.tax / 2)}</td><td className={td}>0.00</td></tr>)}
            {!b2c.length && <tr><td colSpan={6} className="px-3 py-5 text-center text-slate-500">No counter bills this month.</td></tr>}
          </tbody>
        </table></div>
        <p className="px-3 py-2 text-xs text-slate-500">Taxable value is after discounts and includes parcel container charges. All POS sales are to customers without a GSTIN (B2C) within the state.</p>
      </Card>

      <Card title="Table 14: orders through Swiggy / Zomato / Rapido (sec 9(5))" pad={false} className="mb-4" actions={<Badge tone="amber">confirm with your CA</Badge>}>
        <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm" data-testid="gstr1-apps">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr>{th('App')}{th('Rate', true)}{th('Orders', true)}{th('Taxable value', true)}{th('GST worked out on the bills', true)}</tr></thead>
          <tbody>
            {apps.map((r) => <tr key={r.channel + r.rate} className="border-t border-slate-100"><td className="px-3 py-2">{CHANNEL_NAME[r.channel as Channel] ?? r.channel}</td><td className={td}>{r.rate / 100}%</td><td className={td}>{r.bills}</td><td className={td}>{money(r.taxable)}</td><td className={td}>{money(r.tax)}</td></tr>)}
            {!apps.length && <tr><td colSpan={5} className="px-3 py-5 text-center text-slate-500">No app orders billed in the POS this month.</td></tr>}
          </tbody>
        </table></div>
        <p className="px-3 py-2 text-xs text-slate-500">Under section 9(5) the app pays the GST on these orders, so they are kept out of Table 7. The books still show GST on them the way the Imprest Book does. This is one of the open questions for the CA.</p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card title="Table 12: HSN / SAC summary" pad={false}>
          <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm" data-testid="gstr1-hsn">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr>{th('SAC')}{th('Rate', true)}{th('Total value', true)}{th('Taxable', true)}{th('CGST', true)}{th('SGST', true)}</tr></thead>
            <tbody>
              {[...new Set(rates.map((r) => r.rate))].map((rate) => {
                const rr = rates.filter((r) => r.rate === rate)
                return <tr key={rate} className="border-t border-slate-100"><td className="px-3 py-2">{sac}<span className="block text-xs text-slate-500">Restaurant services · UQC NA</span></td><td className={td}>{rate / 100}%</td><td className={td}>{money(sum(rr, 'total'))}</td><td className={td}>{money(sum(rr, 'taxable'))}</td><td className={td}>{money(sum(rr, 'tax') / 2)}</td><td className={td}>{money(sum(rr, 'tax') / 2)}</td></tr>
              })}
              {!rates.length && <tr><td colSpan={6} className="px-3 py-5 text-center text-slate-500">No POS bills this month.</td></tr>}
            </tbody>
          </table></div>
          {!config?.sac && <p className="px-3 py-2 text-xs text-amber-800">No SAC code on POS Setup: 996331 (restaurant services) is shown. Set it on POS Setup → GST &amp; receipt.</p>}
        </Card>
        <Card title="Table 13: documents issued" pad={false}>
          <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm" data-testid="gstr1-docs">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr>{th('Outlet / series')}{th('From')}{th('To')}{th('Total', true)}{th('Cancelled', true)}{th('Net', true)}</tr></thead>
            <tbody>
              {series.map((s) => <tr key={s.series} className="border-t border-slate-100"><td className="px-3 py-2">{branchName(s.branch)}<span className="block font-mono text-xs text-slate-500">{s.series}</span></td><td className="px-3 font-mono text-xs">{s.first}</td><td className="px-3 font-mono text-xs">{s.last}</td><td className={td}>{s.issued}</td><td className={td}>{s.cancelled}</td><td className={td}>{s.issued - s.cancelled}</td></tr>)}
              {!series.length && <tr><td colSpan={6} className="px-3 py-5 text-center text-slate-500">No POS bills this month.</td></tr>}
            </tbody>
          </table></div>
          <p className="px-3 py-2 text-xs text-slate-500">Each billing device has its own series (outlet code, device number, financial year).</p>
        </Card>
      </div>
      <p className="mt-4 text-xs text-slate-500">Only bills made in this app’s POS that have reached the server. Petpooja bills, ODC invoices and Imprest Book sales are not in these figures.</p>
    </div>
  )
}
