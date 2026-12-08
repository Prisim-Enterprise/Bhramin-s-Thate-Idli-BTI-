import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { RotateCcw, Save } from 'lucide-react'
import { Button, Card, PageHeader, Table, inputCls } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { DEFAULT_DEDUCTIONS, branchName, inr, type DeductionRules } from '@bti/data/mock'
import { saveDeductionRules, useDeductionRules, useStaff } from '@bti/data/controlData'

const FIELDS: { key: keyof DeductionRules; label: string; hint: string; unit: string }[] = [
  { key: 'pfPct', label: 'Provident Fund (employee)', hint: 'Percent of basic salary', unit: '%' },
  { key: 'pfCap', label: 'PF wage ceiling', hint: 'PF is calculated on basic up to this amount', unit: '₹' },
  { key: 'esiPct', label: 'ESI (employee)', hint: 'Percent of gross salary', unit: '%' },
  { key: 'esiLimit', label: 'ESI applies up to gross of', hint: 'Staff earning more are exempt', unit: '₹' },
  { key: 'ptAmount', label: 'Professional Tax', hint: 'Per month, when gross > ₹15,000', unit: '₹' },
  { key: 'tdsPct', label: 'TDS estimate', hint: 'Flat percent of gross; 0 to skip', unit: '%' },
  { key: 'mealPerDay', label: 'Staff meal recovery', hint: 'Per working day; 0 if meals are free', unit: '₹' },
]

// Deduction rules saved in the database (payrollRules); used by Salary here and by the app's salary reports.
export default function Deductions() {
  const { can } = useApp()
  const auth = useAuth()
  const edit = can('deductions', 'edit')
  const saved = useDeductionRules()
  const staff = useStaff()
  const [rules, setRules] = useState<DeductionRules>(saved)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => setRules(saved), [saved])
  const dirty = JSON.stringify(rules) !== JSON.stringify(saved)
  const advances = staff.filter((s) => s.active && s.advance > 0)

  const save = (r: DeductionRules) => {
    if (Object.values(r).some((v) => !Number.isFinite(v) || v < 0)) return setMsg('Every rule must be a number, 0 or more.')
    setMsg(saveDeductionRules(r, auth.email ?? '') ? 'Deduction rules saved for everyone.' : 'Could not save. Check your connection and try again.')
  }

  return (
    <>
      <PageHeader
        title="Deductions"
        subtitle="Statutory and other deductions applied when salary is processed. Saved for every admin."
        actions={edit && <>
          <Button variant="secondary" icon={RotateCcw} onClick={() => { setRules(DEFAULT_DEDUCTIONS) }}>Defaults</Button>
          <Button icon={Save} disabled={!dirty} onClick={() => save(rules)}>{dirty ? 'Save rules' : 'Saved'}</Button>
        </>}
      />
      {msg && <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{msg}</p>}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Deduction rules">
          <div className="divide-y divide-slate-100">
            {FIELDS.map((f) => (
              <div key={f.key} className="flex items-center justify-between gap-4 py-2.5">
                <div>
                  <p className="text-sm font-medium">{f.label}</p>
                  <p className="text-xs text-slate-500">{f.hint}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  {f.unit === '₹' && <span className="text-sm text-slate-400">₹</span>}
                  <input type="number" step="0.01" min="0" aria-label={f.label} className={inputCls + ' !w-28 text-right'} disabled={!edit}
                    value={rules[f.key]} onChange={(e) => setRules({ ...rules, [f.key]: +e.target.value })} />
                  {f.unit === '%' && <span className="text-sm text-slate-400">%</span>}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Salary advances to recover" pad={false}>
          <Table head={['Employee', 'Branch', 'Advance to recover']}>
            {advances.map((s) => <tr key={s.id}><td>{s.name}</td><td>{branchName(s.branch)}</td><td className="tabular-nums">{inr(s.advance)}</td></tr>)}
            {!advances.length && <tr><td colSpan={3} className="!py-6 text-center text-slate-500">No advances to recover.</td></tr>}
          </Table>
          <p className="p-4 text-xs text-slate-500">Advances are entered on each person under <Link to="/control/salary" className="font-medium text-[#7a2228] hover:underline">Salary</Link>, recovered in the next payroll, and cleared when that payroll is marked paid.</p>
        </Card>
      </div>
    </>
  )
}
