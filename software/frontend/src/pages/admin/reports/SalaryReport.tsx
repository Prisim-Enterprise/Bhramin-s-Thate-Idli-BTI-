import { useState } from 'react'
import { CheckCircle2, PlayCircle, Wallet } from 'lucide-react'
import { Badge, Button, Card, inputCls } from '../../../components/ui'
import { Big, EmptyReport, ReportHeader, Summary, Tile, downloadCsv, money } from '../../../components/report'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { ROLES, branchName } from '../../../data/mock'
import { approvePayroll, draftPayLines, markPayrollPaid, usePayrolls, useStaff } from '../../../data/controlData'
import { EntriesOnly, EntryPayouts, usePayoutRows } from '../../../components/DayEntries'

const STAGE = {
  draft: ['Not approved yet', 'amber'],
  approved: ['Approved, not paid', 'blue'],
  paid: ['Paid', 'green'],
} as const

const thisMonth = () => new Date().toISOString().slice(0, 7)
const monthLabel = (m: string) => new Date(m + '-01T00:00:00').toLocaleString('en-IN', { month: 'long', year: 'numeric' })

// Approval is the same saved payroll as Control Panel -> Salary (one record per month).
// Until a month is approved the figures follow the staff list; once approved they stay as approved.
export default function SalaryReport() {
  const { deductions, can } = useApp()
  const auth = useAuth()
  const [month, setMonth] = useState(thisMonth())
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const payouts = usePayoutRows('salary', month)
  const hasEntries = payouts.length > 0
  const people = useStaff()
  const saved = usePayrolls().find((p) => p.id === month)
  const stage: keyof typeof STAGE = saved?.status ?? 'draft'
  const lines = saved?.lines ?? draftPayLines(people, deductions)
  const staff = lines.map((l) => ({
    e: { id: l.staff, name: l.name, branch: l.branch, role: people.find((x) => x.id === l.staff)?.role },
    p: { gross: l.gross, deductions: l.gross - l.net, net: l.net },
  }))
  const gross = staff.reduce((s, x) => s + x.p.gross, 0)
  const cut = staff.reduce((s, x) => s + x.p.deductions, 0)
  const net = gross - cut
  const top = [...staff].sort((a, b) => b.p.gross - a.p.gross)[0]
  // Crew wages = salary paid out of outlet cash (day entries and vouchers), listed above the summary.
  const crewWages = payouts.reduce((s, r) => s + r.amount, 0)

  // Group payroll by where people work.
  const byPlace = Object.entries(staff.reduce<Record<string, number>>((m, x) => ({ ...m, [x.e.branch]: (m[x.e.branch] ?? 0) + x.p.gross }), {}))
    .sort((a, b) => b[1] - a[1])

  const approve = () => {
    const ok = approvePayroll(month, people, deductions, auth.email ?? '')
    setMsg(ok ? { ok: true, text: `Salaries for ${monthLabel(month)} approved.` } : { ok: false, text: 'Could not save. Check your connection and try again.' })
  }
  const markPaid = () => {
    const ok = !!saved && markPayrollPaid(saved, people, auth.email ?? '')
    setMsg(ok ? { ok: true, text: `Salaries for ${monthLabel(month)} marked paid. Recovered advances are cleared.` } : { ok: false, text: 'Could not save. Check your connection and try again.' })
  }
  const picker = <input type="month" aria-label="Salary month" className={inputCls + ' !w-auto'} value={month} onChange={(e) => setMonth(e.target.value || thisMonth())} />

  const csv = () => downloadCsv(`PRISIM-Salary-Report-${month}.csv`, [
    ['Name', 'Job', 'Works at', 'Salary', 'Cut', 'Take-home'],
    ...staff.map(({ e, p }) => [e.name, ROLES.find((r) => r.id === e.role)?.name ?? '', branchName(e.branch), p.gross, p.deductions, p.net]),
    ['Total', '', '', gross, cut, net],
  ])

  const [stageLabel, stageTone] = STAGE[stage]

  if (!staff.length) {
    if (hasEntries) return <EntriesOnly title="Salary Report"><div className="mb-3">{picker}</div><EntryPayouts type="salary" month={month} /></EntriesOnly>
    return <EmptyReport title="Salary Report" period={monthLabel(month)} icon={Wallet} actions={picker}
      text="Salaries show up here once staff and their monthly pay are added (Control Panel → Salary)." />
  }

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader
        title="Salary Report"
        period={`${monthLabel(month)} · staff on monthly payroll`}
        onCsv={csv}
        actions={<>{picker}{can('salary', 'approve') && (
          stage === 'draft' ? <Button icon={PlayCircle} onClick={approve}>Approve salaries</Button>
            : stage === 'approved' ? <Button icon={CheckCircle2} onClick={markPaid}>Mark as paid</Button>
              : null
        )}</>}
      />
      {msg && <p className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`} role="status">{msg.text}</p>}
      <div className="mb-4"><EntryPayouts type="salary" month={month} /></div>

      <Summary points={[
        <>Salary for <Big>{staff.length} staff</Big> on payroll is <Big>{money(gross)}</Big>.</>,
        <>After deductions (PF, ESI, tax and advances), staff will get <Big>{money(net)}</Big> in their bank accounts.</>,
        <><Big>{money(cut, false)}</Big> is cut from salaries. See the Deductions Report for what each cut means.</>,
        <>Status: <Big>{stageLabel.toLowerCase()}</Big>{saved?.paidBy ? `, marked by ${saved.paidBy}` : saved?.approvedBy ? `, approved by ${saved.approvedBy}` : ''}. The same approval shows in Control Panel → Salary.</>,
        crewWages > 0
          ? <>Kitchen and service crew at the outlets were also paid <Big>{money(crewWages)}</Big> from outlet cash (day entries and vouchers, listed above).</>
          : <>No crew wages paid from outlet cash have been entered yet.</>,
      ]} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Staff on payroll" value={String(staff.length)} />
        <Tile label="Total salary" value={money(gross)} note="Before deductions" />
        <Tile label="Cut from salaries" value={money(cut, false)} tone="amber" />
        <Tile label="Staff take home" value={money(net)} tone="green" note={<Badge tone={stageTone}>{stageLabel}</Badge>} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Each person's salary" className="lg:col-span-2" pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Name</th>
                  <th className="px-3 text-left font-medium">Works at</th>
                  <th className="px-3 text-right font-medium">Salary</th>
                  <th className="px-3 text-right font-medium">Cut</th>
                  <th className="px-4 text-right font-medium">Take-home</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.map(({ e, p }) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5"><span className="block font-medium">{e.name}</span><span className="text-xs text-slate-500">{ROLES.find((r) => r.id === e.role)?.name}</span></td>
                    <td className="px-3 text-slate-600">{branchName(e.branch)}</td>
                    <td className="px-3 text-right tabular-nums">{money(p.gross, false)}</td>
                    <td className="px-3 text-right tabular-nums text-rose-600">−{money(p.deductions, false)}</td>
                    <td className="px-4 text-right font-semibold tabular-nums text-emerald-700">{money(p.net, false)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold">
                  <td className="px-4 py-2.5" colSpan={2}>Total</td>
                  <td className="px-3 text-right tabular-nums">{money(gross, false)}</td>
                  <td className="px-3 text-right tabular-nums text-rose-600">−{money(cut, false)}</td>
                  <td className="px-4 text-right tabular-nums text-emerald-700">{money(net, false)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Salary by location" pad={false}>
            <ul className="divide-y divide-slate-100">
              {byPlace.map(([place, v]) => (
                <li key={place} className="flex justify-between px-4 py-2.5 text-sm">
                  <span>{branchName(place)}</span><b className="tabular-nums">{money(v, false)}</b>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Highest salary">
            <p className="text-sm"><b>{top.e.name}</b> ({ROLES.find((r) => r.id === top.e.role)?.name ?? 'Staff'}, {branchName(top.e.branch)})</p>
            <p className="mt-1 text-sm text-slate-600">{money(top.p.gross, false)} salary · {money(top.p.net, false)} take-home</p>
          </Card>
        </div>
      </div>
    </div>
  )
}
