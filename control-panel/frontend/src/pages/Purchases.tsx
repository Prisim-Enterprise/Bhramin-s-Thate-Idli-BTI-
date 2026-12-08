import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Save } from 'lucide-react'
import { Button, Card, Field, PageHeader, Table, inputCls } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { addLedger, ledgerKey, useCustomLedgers } from '@bti/data/ledgerStore'
import { gstinOk } from '@bti/data/company'
import { saveSetting, useSetting, type PurchaseRules } from '@bti/data/controlData'

// Approval rules are saved for every admin (controlSettings "purchase-rules").
// Vendors are the real vendor ledgers (Sundry Creditors): the same list bills are posted to.
export default function Purchases() {
  const { can } = useApp()
  const auth = useAuth()
  const edit = can('settings', 'edit')
  const saved = useSetting('purchase-rules')
  const ledgers = useCustomLedgers()
  const [rules, setRules] = useState<PurchaseRules>(saved.rules)
  const [adding, setAdding] = useState(false)
  const [nv, setNv] = useState({ name: '', gstin: '', creditDays: '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => setRules(saved.rules), [saved.rules])

  const dirty = JSON.stringify(rules) !== JSON.stringify(saved.rules)
  const vendors = ledgers.filter((l) => l.group === 'creditors').sort((a, b) => a.name.localeCompare(b.name))

  const saveRules = () => {
    if (!(rules.managerLimit >= 0 && rules.accountantLimit >= rules.managerLimit)) return setMsg({ ok: false, text: "The accountant's limit must be at least the manager's." })
    const ok = saveSetting({ id: 'purchase-rules', rules }, auth.email ?? '')
    setMsg(ok ? { ok: true, text: 'Approval rules saved for everyone.' } : { ok: false, text: 'Could not save. Check your connection and try again.' })
  }
  const addVendor = () => {
    const name = nv.name.trim()
    if (!name) return setMsg({ ok: false, text: 'Enter the vendor name.' })
    if (ledgers.some((l) => ledgerKey(l.name) === ledgerKey(name))) return setMsg({ ok: false, text: `There is already a ledger called ${name}.` })
    if (!gstinOk(nv.gstin)) return setMsg({ ok: false, text: 'That GSTIN does not look right (15 characters, like 29AAQFP6766L1Z5).' })
    const ok = addLedger({
      name, group: 'creditors', opening: 0, addedBy: auth.email ?? '', addedAt: new Date().toISOString(),
      gstin: nv.gstin.trim().toUpperCase() || undefined, gstRegType: nv.gstin.trim() ? 'Regular' : 'Unregistered',
      creditDays: nv.creditDays ? Number(nv.creditDays) : undefined, billWise: true,
    })
    setMsg(ok ? { ok: true, text: `${name} added. Bills can now be posted to it.` } : { ok: false, text: 'Could not save. Check your connection and try again.' })
    if (ok) { setNv({ name: '', gstin: '', creditDays: '' }); setAdding(false) }
  }

  return (
    <>
      <PageHeader title="Purchases & Vendors" subtitle="Approval limits, basket expense and the vendor list. Saved for every admin." />
      {msg && <p className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`} role="status">{msg.text}</p>}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-3">
        <Card title="Approval rules" actions={edit && <Button size="sm" icon={Save} disabled={!dirty} onClick={saveRules}>{dirty ? 'Save rules' : 'Saved'}</Button>}>
          <div className="space-y-3">
            <Field label="Branch manager can approve PO up to (₹)"><input type="number" min="0" className={inputCls} disabled={!edit} value={rules.managerLimit} onChange={(e) => setRules({ ...rules, managerLimit: +e.target.value })} /></Field>
            <Field label="Accountant can approve PO up to (₹)"><input type="number" min="0" className={inputCls} disabled={!edit} value={rules.accountantLimit} onChange={(e) => setRules({ ...rules, accountantLimit: +e.target.value })} /></Field>
            <Field label="Default basket expense (% of item cost)"><input type="number" min="0" step="0.1" className={inputCls} disabled={!edit} value={rules.basketPct} onChange={(e) => setRules({ ...rules, basketPct: +e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-brand-600" disabled={!edit} checked={rules.requireIndent} onChange={() => setRules({ ...rules, requireIndent: !rules.requireIndent })} />
              PO must be linked to an indent
            </label>
            <p className="text-xs text-slate-500">Anything above the accountant limit needs Admin approval. These limits apply to every purchase order in the app (Kitchen → Purchase Orders) and are checked by the server.{saved.updatedAt && ` Last changed by ${saved.updatedBy || 'an admin'}, ${saved.updatedAt.slice(0, 10)}.`}</p>
          </div>
        </Card>

        <Card title={`Vendors (${vendors.length})`} className="xl:col-span-2" pad={false}
          actions={can('accounts', 'create') && <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add vendor</Button>}>
          {adding && (
            <div className="grid gap-2 border-b border-slate-100 p-3 sm:grid-cols-4">
              <input className={inputCls} aria-label="Vendor name" placeholder="Vendor name" value={nv.name} onChange={(e) => setNv({ ...nv, name: e.target.value })} />
              <input className={inputCls + ' font-mono uppercase'} aria-label="Vendor GSTIN" placeholder="GSTIN (optional)" value={nv.gstin} onChange={(e) => setNv({ ...nv, gstin: e.target.value })} />
              <input type="number" min="0" className={inputCls} aria-label="Credit days" placeholder="Credit days" value={nv.creditDays} onChange={(e) => setNv({ ...nv, creditDays: e.target.value })} />
              <div className="flex gap-1">
                <Button onClick={addVendor}>Save</Button>
                <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
              </div>
            </div>
          )}
          <Table head={['Vendor', 'GSTIN', 'Credit days', 'Added']}>
            {vendors.map((v) => (
              <tr key={v.name}><td className="font-medium">{v.name}</td><td className="font-mono text-xs">{v.gstin || '—'}</td><td>{v.creditDays ?? '—'}</td><td className="text-xs text-slate-500">{v.addedAt?.slice(0, 10) || '—'}</td></tr>
            ))}
            {!vendors.length && <tr><td colSpan={4} className="!py-6 text-center text-slate-500">No vendor ledgers yet. Posting a bill adds its vendor, or use “Add vendor”.</td></tr>}
          </Table>
          <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
            Same list as the app's <Link to="/admin/accounting/vendors" className="font-medium text-[#7a2228] hover:underline">Vendors</Link> report. Purchase orders are raised in the app under Kitchen → Purchase Orders.
          </p>
        </Card>
      </div>
    </>
  )
}
