import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, ChefHat, Pencil, Store } from 'lucide-react'
import { Button, Card, Field, PageHeader, inputCls } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { ALL_BRANCHES } from '@bti/data/mock'
import { gstinOk, useCompany } from '@bti/data/company'
import { saveSetting, useOutletInfo, useSetting, type Restaurant } from '@bti/data/controlData'

// Restaurants (name, GSTIN) and their outlets. Saved in the database for every admin (controlSettings "restaurants");
// each outlet's city and manager come from Branches & Integrations (outletInfo).
export default function Restaurants() {
  const { can } = useApp()
  const auth = useAuth()
  const edit = can('settings', 'edit')
  const saved = useSetting('restaurants')
  const company = useCompany()
  const info = useOutletInfo()
  const [form, setForm] = useState<Restaurant | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const restaurants = saved.list
  const ck = { ...ALL_BRANCHES.find((b) => b.id === 'CK')!, ...info.CK }
  const outletsOf = (r: string) => ALL_BRANCHES.filter((b) => b.restaurant === r && b.id !== 'CK').map((b) => ({ ...b, ...info[b.id] }))

  const save = () => {
    if (!form) return
    if (!form.name.trim()) return setMsg('Enter the restaurant name.')
    if (!gstinOk(form.gstin)) return setMsg('That GSTIN does not look right (15 characters, like 29AAQFP6766L1Z5).')
    const list = restaurants.map((r) => (r.id === form.id ? { ...form, name: form.name.trim(), gstin: form.gstin.trim().toUpperCase() } : r))
    setMsg(saveSetting({ id: 'restaurants', list }, auth.email ?? '') ? `Saved ${form.name.trim()} for everyone.` : 'Could not save. Check your connection and try again.')
    setForm(null)
  }

  return (
    <>
      <PageHeader
        title="Restaurants & Branches"
        subtitle="Each restaurant with its outlets. The central kitchen supplies all of them."
      />
      {msg && <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{msg}</p>}

      {form && (
        <Card title={`Edit ${form.id}`} className="mb-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Restaurant name"><input autoFocus aria-label="Restaurant name" className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="GSTIN"><input aria-label="GSTIN" className={inputCls + ' font-mono uppercase'} placeholder={company?.gstin || '29AAAAA0000A1Z5'} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></Field>
          </div>
          <div className="mt-3 flex gap-2"><Button onClick={save}>Save</Button><Button variant="ghost" onClick={() => setForm(null)}>Cancel</Button></div>
        </Card>
      )}

      <Card className="mb-4">
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-amber-50 p-2 text-amber-600"><ChefHat size={20} /></span>
          <div className="flex-1">
            <p className="font-medium">{ck.name}</p>
            <p className="text-sm text-slate-500">{ck.city} · Manager: {ck.manager || '—'}</p>
          </div>
          <Link to="/control/branches" className="text-xs font-medium text-[#7a2228] hover:underline">Details →</Link>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {restaurants.map((r) => {
          const list = outletsOf(r.id)
          return (
            <Card key={r.id} pad={false}
              title={<span className="flex items-center gap-2"><Building2 size={16} className="text-brand-600" />{r.id} · {r.name}</span>}
              actions={<span className="flex items-center gap-2">
                <span className="font-mono text-xs text-slate-400">{r.gstin || company?.gstin || 'GSTIN not set'}</span>
                {edit && <Button size="sm" variant="ghost" icon={Pencil} aria-label={`Edit ${r.name}`} onClick={() => setForm(r)}>Edit</Button>}
              </span>}>
              <ul className="divide-y divide-slate-100">
                {list.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                    <Store size={16} className="text-slate-400" />
                    <div className="flex-1">
                      <p className="text-sm font-medium">{b.name} <span className="text-slate-400">({b.id})</span></p>
                      <p className="text-xs text-slate-500">{b.city} · Manager: {b.manager || '—'}{b.phone ? ` · ${b.phone}` : ''}</p>
                    </div>
                  </li>
                ))}
                {!list.length && <li className="px-4 py-3 text-sm text-slate-500">No outlets yet.</li>}
              </ul>
            </Card>
          )
        })}
      </div>
      <p className="mt-4 text-xs text-slate-500">
        Outlet details (address, phone, manager) are edited under <Link to="/control/branches" className="font-medium text-[#7a2228] hover:underline">Branches &amp; Integrations</Link>.
        A new outlet or restaurant gets its own code that runs through the books, so it is added by the developer.
      </p>
    </>
  )
}
