import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { Badge, Card, PageHeader, Table } from '../../components/ui'
import { Tile } from '../../components/report'
import { useReportData, monthName } from '../../data/analytics'
import { cashRegister } from '../../data/ckCash'
import { fmtDateTime } from '../../data/entries'
import { BRANCHES, inr } from '../../data/mock'
import { HEADS, defaultHead } from '../../data/mis'
import { pettyLines } from '../../data/petty'
import { useVoiceNotes } from '../../data/voiceNotes'

// Expenses across the whole company, from the real records: outlet petty cash (POS, Petty Expenses, Imprest Book),
// Central Kitchen cash paid for each outlet, Misk voice messages, and the rules that apply.

const r2 = (n: number) => Math.round(n * 100) / 100
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) }
const sectionOf = (ledger: string) => HEADS[defaultHead({ ledger, type: 'expense' })].section

const RULES: { rule: string; where: string; to: string }[] = [
  { rule: 'An outlet expense needs a voice message (Misk) before it can be saved', where: 'POS → Expenses, Petty Expenses (outlet logins)', to: '/admin/pos' },
  { rule: 'Every outlet voice message reaches the Central Kitchen', where: 'Expenses → Misk', to: '/admin/misk' },
  { rule: 'Cash Payment Voucher prints on save, for the Manager and the receiver to sign', where: 'CK Cash Book, Petty Expenses, POS → Expenses', to: '/admin/accounting/ck-cash' },
  { rule: 'Cash Book expenses are entered only at the Central Kitchen, against the outlet they are for', where: 'CK Cash Book', to: '/admin/accounting/ck-cash' },
  { rule: 'Monthly fixed (salary, bonus, rent, remuneration) and variable (current bill, water bill) shown separately', where: 'MIS / Profit & Loss', to: '/admin/accounting/pnl' },
  { rule: 'Who may add, edit, approve or delete expenses', where: 'Roles & Outlet Access', to: '/control/roles' },
]

export default function Expenses() {
  const R = useReportData()
  const voices = useVoiceNotes()
  const months = useMemo(() => [...new Set([today().slice(0, 7), ...R.d.manual.map((m) => m.date.slice(0, 7)), ...R.d.entries.map((e) => e.date.slice(0, 7))])].sort().reverse(), [R.d])
  const [month, setMonth] = useState(months[0])

  const rows = useMemo(() => {
    const petty = pettyLines(R.d, { month }).filter((l) => !l.voucherId || !R.d.manual.find((m) => m.id === l.voucherId)?.cashReg)
    const ck = cashRegister(R.d.manual, month + '-01', monthEnd(month)).lines.filter((l) => l.payment > 0)
    return BRANCHES.map((b) => {
      const p = petty.filter((l) => l.branch === b.id), c = ck.filter((l) => l.branch === b.id)
      const v = voices.filter((x) => x.branch === b.id && x.date.startsWith(month))
      let fixed = 0, variable = 0
      for (const l of p) { if (sectionOf(l.ledger) === 'fixed') fixed += l.amount; else variable += l.amount }
      for (const l of c) { if (l.kind && HEADS[l.kind].section === 'fixed') fixed += l.payment; else variable += l.payment }
      const pettyT = r2(p.reduce((t, l) => t + l.amount, 0)), ckT = r2(c.reduce((t, l) => t + l.payment, 0))
      return {
        b, petty: pettyT, pettyN: p.length, ck: ckT, ckN: c.length, fixed: r2(fixed), variable: r2(variable), total: r2(pettyT + ckT),
        misk: v.length, waiting: v.filter((x) => x.status === 'new').length, last: [...p.map((l) => l.at), ...v.map((x) => x.at)].filter(Boolean).sort().pop() ?? null,
      }
    })
  }, [R.d, voices, month])
  const t = (k: 'petty' | 'ck' | 'fixed' | 'variable' | 'total' | 'misk' | 'waiting') => r2(rows.reduce((s, r) => s + r[k], 0))
  const sel = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700'

  return (
    <>
      <PageHeader title="Expenses" subtitle={`Every outlet's expenses for ${monthName(month)}: petty cash, Central Kitchen cash and Misk voice messages`}
        actions={<select aria-label="Month" className={sel} value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>} />

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Total expenses" value={inr(t('total'))} note={`petty ${inr(t('petty'))} · CK cash ${inr(t('ck'))}`} />
        <Tile label="Monthly fixed" value={inr(t('fixed'))} note="salary, bonus, rent, remuneration" />
        <Tile label="Monthly variable" value={inr(t('variable'))} note="current, water and the rest" />
        <Tile label="Misk voice messages" value={String(t('misk'))} tone={t('waiting') ? 'amber' : 'green'} note={t('waiting') ? `${t('waiting')} waiting at the Central Kitchen` : 'none waiting'} />
      </div>

      <Card title="By outlet" pad={false} className="mb-4">
        <Table head={['Outlet', 'Petty cash', 'CK cash for it', 'Fixed', 'Variable', 'Total', 'Misk', 'Last expense']}>
          {rows.map((r) => (
            <tr key={r.b.id} data-testid="ctl-exp-row">
              <td className="font-medium text-slate-900">{r.b.name}</td>
              <td className="tabular-nums">{r.pettyN ? <>{inr(r.petty)} <span className="text-xs text-slate-400">({r.pettyN})</span></> : '—'}</td>
              <td className="tabular-nums">{r.ckN ? <>{inr(r.ck)} <span className="text-xs text-slate-400">({r.ckN})</span></> : '—'}</td>
              <td className="tabular-nums">{r.fixed ? inr(r.fixed) : '—'}</td>
              <td className="tabular-nums">{r.variable ? inr(r.variable) : '—'}</td>
              <td className="font-semibold tabular-nums">{r.total ? inr(r.total) : '—'}</td>
              <td>{r.misk || '—'}{r.waiting > 0 && <span className="ml-1.5"><Badge tone="amber">{`${r.waiting} waiting`}</Badge></span>}</td>
              <td className="whitespace-nowrap text-slate-500">{r.last ? fmtDateTime(r.last) : '—'}</td>
            </tr>
          ))}
          <tr className="bg-slate-50 font-semibold"><td>Total</td><td>{inr(t('petty'))}</td><td>{inr(t('ck'))}</td><td>{inr(t('fixed'))}</td><td>{inr(t('variable'))}</td><td>{inr(t('total'))}</td><td>{t('misk')}</td><td /></tr>
        </Table>
      </Card>

      <Card title="Rules in force" pad={false}>
        <ul className="divide-y divide-slate-100 text-sm">
          {RULES.map((x) => (
            <li key={x.rule} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1"><span className="block text-slate-900">{x.rule}</span><span className="text-xs text-slate-500">{x.where}</span></span>
              <Link to={x.to} className="inline-flex items-center gap-1 text-xs font-medium text-[#7a2228]">Open <ExternalLink size={12} /></Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}
