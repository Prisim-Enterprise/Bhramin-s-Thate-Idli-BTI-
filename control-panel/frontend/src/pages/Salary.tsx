import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Pencil, PlayCircle, Plus, Undo2, UserX, UserCheck } from 'lucide-react'
import { Badge, Button, Card, Field, PageHeader, Stat, Table, inputCls } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { ALL_BRANCHES, ROLES, branchName, inr, type RoleId } from '@bti/data/mock'
import {
  deletePayroll, newStaffId, payOf, savePayroll, saveStaff, useDeductionRules, usePayrolls, useStaff,
  type PayLine, type Staff,
} from '@bti/data/controlData'

const thisMonth = () => new Date().toISOString().slice(0, 7)
const blank = (): Staff => ({ id: '', name: '', role: 'cashier' as RoleId, branch: 'B1', basic: 0, hra: 0, allow: 0, advance: 0, active: true, addedBy: '', addedAt: '' })
const NUMS: { key: 'basic' | 'hra' | 'allow' | 'advance'; label: string }[] = [
  { key: 'basic', label: 'Basic (₹ / month)' }, { key: 'hra', label: 'HRA (₹ / month)' }, { key: 'allow', label: 'Allowances (₹ / month)' }, { key: 'advance', label: 'Advance to recover (₹)' },
]

// The staff list (employees) and each month's payroll (payrolls), saved in the database.
// Until a month is approved its figures follow the staff list and the Deductions rules; once approved they are kept as approved.
export default function Salary() {
  const { can } = useApp()
  const auth = useAuth()
  const by = auth.email ?? ''
  const rules = useDeductionRules()
  const staff = useStaff()
  const payrolls = usePayrolls()
  const [month, setMonth] = useState(thisMonth())
  const [form, setForm] = useState<Staff | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const say = (ok: boolean, text: string) => setMsg({ ok, text: ok ? text : 'Could not save. Check your connection and try again.' })

  const saved = payrolls.find((p) => p.id === month)
  const draft: PayLine[] = staff.filter((s) => s.active && s.basic + s.hra + s.allow > 0).map((s) => {
    const p = payOf(s, rules)
    return { staff: s.id, name: s.name, branch: s.branch, gross: p.gross, pf: p.pf, esi: p.esi, pt: p.pt, tds: p.tds, meal: p.meal, advance: p.advance, net: p.net }
  })
  const lines = saved?.lines ?? draft
  const status = saved?.status ?? 'draft'
  const sum = (k: keyof Omit<PayLine, 'staff' | 'name' | 'branch'>) => lines.reduce((s, l) => s + l[k], 0)
  const deductions = sum('pf') + sum('esi') + sum('pt') + sum('tds') + sum('meal') + sum('advance')

  const approve = () => {
    if (!draft.length) return setMsg({ ok: false, text: 'Add staff with a salary first.' })
    say(savePayroll({ id: month, date: month + '-01', status: 'approved', lines: draft, rules, approvedBy: by, approvedAt: new Date().toISOString() }), `Payroll for ${month} approved.`)
  }
  const markPaid = () => {
    if (!saved) return
    const ok = savePayroll({ ...saved, status: 'paid', paidBy: by, paidAt: new Date().toISOString() })
    // The advances recovered in this payroll are now cleared from each person.
    for (const l of saved.lines) {
      const s = staff.find((x) => x.id === l.staff)
      if (s && l.advance > 0) saveStaff({ ...s, advance: Math.max(0, s.advance - l.advance) }, by)
    }
    say(ok, `Payroll for ${month} marked paid. Recovered advances are cleared.`)
  }
  const reopen = () => {
    if (!saved || saved.status !== 'approved') return
    say(deletePayroll(saved.id), `Approval for ${month} taken back. Figures follow the staff list again.`)
  }
  const saveForm = () => {
    if (!form) return
    if (!form.name.trim()) return setMsg({ ok: false, text: 'Enter the name.' })
    if ([form.basic, form.hra, form.allow, form.advance].some((n) => !Number.isFinite(n) || n < 0)) return setMsg({ ok: false, text: 'Amounts must be 0 or more.' })
    const s = { ...form, name: form.name.trim(), id: form.id || newStaffId() }
    say(saveStaff(s, by), `${s.name} saved.`)
    setForm(null)
  }

  return (
    <>
      <PageHeader
        title="Salary"
        subtitle="The staff list and monthly payroll, using the rules under Deductions. Saved for every admin."
        actions={
          <>
            <input type="month" aria-label="Payroll month" className={inputCls + ' !w-auto'} value={month} onChange={(e) => setMonth(e.target.value || thisMonth())} />
            {status === 'draft' && <Button icon={PlayCircle} disabled={!can('salary', 'approve') || !draft.length} onClick={approve}>Approve payroll</Button>}
            {status === 'approved' && <>
              <Button variant="ghost" icon={Undo2} disabled={!can('salary', 'approve')} onClick={reopen}>Take back approval</Button>
              <Button icon={CheckCircle2} disabled={!can('salary', 'approve')} onClick={markPaid}>Mark as paid</Button>
            </>}
          </>
        }
      />
      {msg && <p className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`} role="status">{msg.text}</p>}

      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Employees paid" value={String(lines.length)} />
        <Stat label="Gross payroll" value={inr(sum('gross'))} />
        <Stat label="Total deductions" value={inr(deductions)} tone="amber" />
        <Stat label="Net payable" value={inr(sum('net'))} tone="green"
          hint={status === 'draft' ? 'Draft: not approved yet' : status === 'approved' ? `Approved by ${saved?.approvedBy || 'an admin'}` : `Paid, marked by ${saved?.paidBy || 'an admin'}`} />
      </div>

      <Card title={<span className="flex items-center gap-2">Payroll register · {month} <Badge>{status}</Badge></span>}
        actions={<Link to="/control/deductions" className="text-xs text-brand-600">Edit deduction rules →</Link>} pad={false}>
        <Table head={['Employee', 'Branch', 'Gross', 'PF', 'ESI', 'PT', 'TDS', 'Meals', 'Advance', 'Net pay']}>
          {lines.map((l) => (
            <tr key={l.staff}>
              <td className="font-medium">{l.name}</td>
              <td>{branchName(l.branch)}</td>
              <td className="font-medium tabular-nums">{inr(l.gross)}</td>
              <td className="tabular-nums text-rose-600">{inr(l.pf)}</td>
              <td className="tabular-nums text-rose-600">{inr(l.esi)}</td>
              <td className="tabular-nums text-rose-600">{inr(l.pt)}</td>
              <td className="tabular-nums text-rose-600">{inr(l.tds)}</td>
              <td className="tabular-nums text-rose-600">{inr(l.meal)}</td>
              <td className="tabular-nums text-rose-600">{inr(l.advance)}</td>
              <td className="font-semibold tabular-nums text-emerald-700">{inr(l.net)}</td>
            </tr>
          ))}
          {lines.length > 0 && (
            <tr className="bg-slate-50 font-semibold">
              <td colSpan={2}>Total</td>
              <td>{inr(sum('gross'))}</td><td>{inr(sum('pf'))}</td><td>{inr(sum('esi'))}</td><td>{inr(sum('pt'))}</td>
              <td>{inr(sum('tds'))}</td><td>{inr(sum('meal'))}</td><td>{inr(sum('advance'))}</td><td>{inr(sum('net'))}</td>
            </tr>
          )}
          {!lines.length && <tr><td colSpan={10} className="!py-6 text-center text-slate-500">No one on the payroll yet. Add staff below.</td></tr>}
        </Table>
      </Card>

      {form && (
        <Card title={form.id ? `Edit ${form.name}` : 'New staff member'} className="mt-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Full name"><input autoFocus aria-label="Staff name" className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Role">
              <select aria-label="Staff role" className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as RoleId })}>
                {ROLES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
            <Field label="Works in">
              <select aria-label="Staff branch" className={inputCls} value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })}>
                {ALL_BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            {NUMS.map((n) => (
              <Field key={n.key} label={n.label}><input type="number" min="0" aria-label={n.label} className={inputCls + ' text-right'} value={form[n.key] || ''} onChange={(e) => setForm({ ...form, [n.key]: +e.target.value })} /></Field>
            ))}
          </div>
          {form.basic + form.hra + form.allow > 0 && (
            <p className="mt-2 text-xs text-slate-500">Under the current rules: gross {inr(payOf(form, rules).gross)}, deductions {inr(payOf(form, rules).deductions)}, net {inr(payOf(form, rules).net)}.</p>
          )}
          <div className="mt-3 flex gap-2"><Button onClick={saveForm}>Save</Button><Button variant="ghost" onClick={() => setForm(null)}>Cancel</Button></div>
        </Card>
      )}

      <Card title={`Staff (${staff.filter((s) => s.active).length} active)`} className="mt-4" pad={false}
        actions={can('salary', 'create') && !form && <Button size="sm" icon={Plus} onClick={() => setForm(blank())}>Add staff</Button>}>
        <Table head={['Name', 'Role', 'Branch', 'Basic', 'HRA', 'Allowances', 'Advance', 'Status', '']}>
          {[...staff].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)).map((s) => (
            <tr key={s.id} className={s.active ? '' : 'opacity-60'}>
              <td className="font-medium">{s.name}</td>
              <td className="text-slate-500">{ROLES.find((r) => r.id === s.role)?.name}</td>
              <td>{branchName(s.branch)}</td>
              <td className="tabular-nums">{inr(s.basic)}</td><td className="tabular-nums">{inr(s.hra)}</td><td className="tabular-nums">{inr(s.allow)}</td>
              <td className="tabular-nums">{s.advance ? inr(s.advance) : '—'}</td>
              <td><Badge>{s.active ? 'active' : 'left'}</Badge></td>
              <td className="whitespace-nowrap text-right">
                {can('salary', 'edit') && <>
                  <Button size="sm" variant="ghost" icon={Pencil} aria-label={`Edit ${s.name}`} onClick={() => setForm(s)}>Edit</Button>
                  <Button size="sm" variant="ghost" icon={s.active ? UserX : UserCheck} onClick={() => say(saveStaff({ ...s, active: !s.active }, by), s.active ? `${s.name} marked as left.` : `${s.name} is active again.`)}>{s.active ? 'Left' : 'Rejoin'}</Button>
                </>}
              </td>
            </tr>
          ))}
          {!staff.length && <tr><td colSpan={9} className="!py-6 text-center text-slate-500">No staff yet. Use “Add staff”.</td></tr>}
        </Table>
      </Card>
    </>
  )
}
