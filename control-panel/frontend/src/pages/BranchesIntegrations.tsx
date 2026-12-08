import { useState } from 'react'
import { ChefHat, Clock, ExternalLink, MapPin, Pencil, Phone, Store, User } from 'lucide-react'
import { Badge, Button, Card, Field, PageHeader, Toggle, inputCls } from '@bti/components/ui'
import { Tile } from '@bti/components/report'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { ALL_BRANCHES, COMPANY_INTEGRATIONS, INTEGRATIONS, type IntegrationId } from '@bti/data/mock'
import { flip, isOn, saveOutletInfo, saveSetting, useOutletInfo, useSetting, type OutletInfo } from '@bti/data/controlData'

type State = 'live' | 'off' | 'na'

const AI_IDS: IntegrationId[] = ['forecast', 'costwatch', 'askai']
const GROUPS = ['Online orders', 'Billing', 'AI', 'Alerts'] as const
const DETAIL_FIELDS: { key: keyof OutletInfo; label: string }[] = [
  { key: 'address', label: 'Street address' }, { key: 'area', label: 'Area' }, { key: 'city', label: 'City' },
  { key: 'pincode', label: 'Pincode' }, { key: 'phone', label: 'Phone' }, { key: 'manager', label: 'Manager' }, { key: 'hours', label: 'Opening hours' },
]

function Dot({ state, label }: { state: State; label?: string }) {
  if (state === 'na') return <span className="text-slate-300">—</span>
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
      <span className={`h-2.5 w-2.5 rounded-full ${state === 'live' ? 'bg-emerald-500' : 'bg-slate-300'}`} />
      {label ?? (state === 'live' ? 'On' : 'Off')}
    </span>
  )
}

// Every location's details and switches, saved in the database for every admin (record kind outletInfo).
export default function BranchesIntegrations() {
  const { can } = useApp()
  const auth = useAuth()
  const by = auth.email ?? ''
  const edit = can('settings', 'edit')
  const info = useOutletInfo()
  const companySaved = useSetting('company-integrations')
  const [sel, setSel] = useState('B1')
  const [form, setForm] = useState<OutletInfo | null>(null)
  const [refs, setRefs] = useState<Record<string, string>>({}) // store IDs being typed, saved when the box is left
  const [msg, setMsg] = useState<string | null>(null)

  const branches = ALL_BRANCHES.map((b) => ({ ...b, ...info[b.id] }))
  const branch = branches.find((b) => b.id === sel)!
  const isCK = (id: string) => id === 'CK'
  const outlets = branches.filter((b) => !isCK(b.id))

  const save = (o: OutletInfo, done: string) => setMsg(saveOutletInfo(o, by) ? done : 'Could not save. Check your connection and try again.')
  const stateOf = (id: string, key: IntegrationId): State => {
    const def = INTEGRATIONS.find((i) => i.id === key)!
    if (def.outletOnly && isCK(id)) return 'na'
    return info[id]?.integrations[key]?.on ? 'live' : 'off'
  }
  const liveCount = (key: IntegrationId) => outlets.filter((b) => stateOf(b.id, key) === 'live').length
  const aiOn = branches.reduce((s, b) => s + AI_IDS.filter((k) => info[b.id]?.integrations[k]?.on).length, 0)
  const complete = branches.filter((b) => b.address && b.phone).length

  const setIntegration = (key: IntegrationId, patch: { on?: boolean; ref?: string }) => {
    const o = info[sel]
    const cur = o.integrations[key] ?? { on: false }
    save({ ...o, integrations: { ...o.integrations, [key]: { ...cur, ...patch } } }, 'Saved for everyone.')
  }
  const refKey = (key: IntegrationId) => `${sel}:${key}`
  const mapUrl = (b: OutletInfo) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.address}, ${b.area}, ${b.city} ${b.pincode}`)}`

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Branches & Integrations"
        subtitle="Every BTI location, where it is, and which apps and AI tools it's connected to. Saved for every admin."
      />
      {msg && <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{msg}</p>}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Tile label="Locations" value={String(branches.length)} note={`${outlets.length} outlets + central kitchen`} />
        <Tile label="Details filled in" value={`${complete} / ${branches.length}`} note="address and phone" tone={complete === branches.length ? 'green' : 'amber'} />
        <Tile label="Swiggy on" value={`${liveCount('swiggy')} / ${outlets.length}`} tone={liveCount('swiggy') === outlets.length ? 'green' : 'amber'} />
        <Tile label="Zomato on" value={`${liveCount('zomato')} / ${outlets.length}`} tone={liveCount('zomato') === outlets.length ? 'green' : 'amber'} />
        <Tile label="AI tools on" value={String(aiOn)} note={`across ${branches.length} locations`} />
      </div>

      <Card title="All branches at a glance" className="mt-4" pad={false}
        actions={<span className="hidden gap-3 sm:flex"><Dot state="live" /><Dot state="off" /></span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                {['Branch', 'Location', 'Manager', 'Swiggy', 'Zomato', 'ONDC', 'POS', 'Bill OCR', 'AI tools', 'WhatsApp'].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2.5 text-left font-medium first:pl-4">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {branches.map((b) => {
                const ai = AI_IDS.filter((k) => info[b.id]?.integrations[k]?.on).length
                return (
                  <tr key={b.id} onClick={() => { setSel(b.id); setForm(null) }} className={`cursor-pointer ${sel === b.id ? 'bg-[#fbf3e4]' : 'hover:bg-slate-50'}`}>
                    <td className="py-2.5 pl-4 pr-3">
                      <span className="flex items-center gap-2 font-medium">
                        {isCK(b.id) ? <ChefHat size={15} className="text-amber-600" /> : <Store size={15} className="text-slate-400" />}
                        {b.name}
                      </span>
                    </td>
                    <td className="px-3 text-slate-600">{b.area}{b.pincode && <span className="text-slate-400"> · {b.pincode}</span>}</td>
                    <td className="px-3 text-slate-600">{b.manager || '—'}</td>
                    {(['swiggy', 'zomato', 'ondc', 'pos'] as IntegrationId[]).map((k) => <td key={k} className="px-3"><Dot state={stateOf(b.id, k)} /></td>)}
                    <td className="px-3"><Dot state={b.ocr ? 'live' : 'off'} /></td>
                    <td className="px-3"><Dot state={ai ? 'live' : 'off'} label={`${ai} of 3`} /></td>
                    <td className="px-3"><Dot state={stateOf(b.id, 'whatsapp')} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
          Click a branch to see its details and change its connections. A new outlet gets its own code (B10 …) that runs through the books, so it is added by the developer; then fill in its details here.
        </p>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title={<span className="flex items-center gap-2">{isCK(branch.id) ? <ChefHat size={16} className="text-amber-600" /> : <Store size={16} />}{branch.name} <span className="font-normal text-slate-400">({branch.id})</span></span>}
          actions={edit && !form && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setForm(info[sel])}>Edit details</Button>}>
          {form ? (
            <div className="space-y-2">
              {DETAIL_FIELDS.map((f) => (
                <Field key={f.key} label={f.label}>
                  <input className={inputCls} aria-label={f.label} value={String(form[f.key] ?? '')} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                </Field>
              ))}
              <div className="flex gap-2 pt-1">
                <Button onClick={() => { save(form, `Details saved for ${branch.name}.`); setForm(null) }}>Save details</Button>
                <Button variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <ul className="space-y-3 text-sm">
              <li className="flex gap-2.5">
                <MapPin size={16} className="mt-0.5 shrink-0 text-[#7a2228]" />
                <span>
                  {branch.address ? <span className="block">{branch.address}</span> : <span className="block text-slate-400">Address not entered</span>}
                  <span className="block">{branch.area}, {branch.city} {branch.pincode}</span>
                  {branch.address && (
                    <a href={mapUrl(branch)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#7a2228]">
                      Open in Google Maps <ExternalLink size={12} />
                    </a>
                  )}
                </span>
              </li>
              <li className="flex gap-2.5"><User size={16} className="shrink-0 text-slate-400" />Manager: {branch.manager || '—'}</li>
              <li className="flex gap-2.5"><Phone size={16} className="shrink-0 text-slate-400" />{branch.phone ? <a href={`tel:${branch.phone.replace(/\s/g, '')}`} className="hover:underline">{branch.phone}</a> : '—'}</li>
              <li className="flex gap-2.5"><Clock size={16} className="shrink-0 text-slate-400" />Open {branch.hours || '—'}</li>
              {branch.updatedAt && <li className="text-xs text-slate-400">Last changed by {branch.updatedBy || 'an admin'}, {branch.updatedAt.slice(0, 10)}</li>}
            </ul>
          )}
        </Card>

        <Card title={`Connections for ${branch.name}`} className="lg:col-span-2" pad={false}>
          {GROUPS.map((g) => {
            const items = INTEGRATIONS.filter((i) => i.group === g && !(i.outletOnly && isCK(branch.id)))
            const showOcr = g === 'Billing'
            if (!items.length && !showOcr) return null
            return (
              <div key={g} className="border-b border-slate-100 last:border-0">
                <p className="px-4 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-[#7a2228]">{g}</p>
                <ul>
                  {items.map((i) => {
                    const x = info[branch.id]?.integrations[i.id]
                    const typed = refs[refKey(i.id)]
                    const ref = typed ?? x?.ref ?? ''
                    return (
                      <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                        <span className="min-w-[180px] flex-1">
                          <span className="block text-sm font-medium">{i.name}</span>
                          <span className="block text-xs text-slate-500">{i.desc}</span>
                        </span>
                        {i.needsId && (
                          <input className={inputCls + ' !w-40 !py-1 text-xs'} placeholder={i.needsId} aria-label={i.needsId} disabled={!edit}
                            value={ref} onChange={(e) => setRefs({ ...refs, [refKey(i.id)]: e.target.value })}
                            onBlur={() => {
                              if (typed === undefined) return
                              const v = typed.trim()
                              // A switch can't stay on without its store ID.
                              if (v !== (x?.ref ?? '')) setIntegration(i.id, { ref: v, ...(v ? {} : { on: false }) })
                              setRefs((r) => { const n = { ...r }; delete n[refKey(i.id)]; return n })
                            }} />
                        )}
                        <Toggle checked={!!x?.on} disabled={!edit || (!!i.needsId && !ref.trim())} label={`${i.name} for ${branch.name}`}
                          onChange={() => setIntegration(i.id, { on: !x?.on, ...(i.needsId ? { ref: ref.trim() } : {}) })} />
                      </li>
                    )
                  })}
                  {showOcr && (
                    <li className="flex items-center gap-3 px-4 py-2.5">
                      <span className="flex-1">
                        <span className="block text-sm font-medium">Bill OCR</span>
                        <span className="block text-xs text-slate-500">Read vendor bills uploaded at this location</span>
                      </span>
                      <Toggle checked={!!branch.ocr} disabled={!edit} label={`Bill OCR for ${branch.name}`} onChange={() => save({ ...info[sel], ocr: !branch.ocr }, 'Saved for everyone.')} />
                    </li>
                  )}
                </ul>
              </div>
            )
          })}
          <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Enter the store ID from Swiggy, Zomato, ONDC or the POS before switching it on. A switch records that the outlet uses that service; it does not connect to it by itself.</p>
        </Card>
      </div>

      <Card title="Connections for the whole business" className="mt-4" pad={false}>
        <ul className="divide-y divide-slate-100">
          {COMPANY_INTEGRATIONS.map((c) => {
            const on = isOn(companySaved.list, c.id)
            return (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex-1">
                  <span className="block text-sm font-medium">{c.name}</span>
                  <span className="block text-xs text-slate-500">{c.desc}</span>
                </span>
                <Badge>{on ? 'connected' : 'disconnected'}</Badge>
                <Toggle checked={on} disabled={!edit} label={c.name}
                  onChange={() => setMsg(saveSetting({ id: 'company-integrations', list: flip(companySaved.list, c.id) }, by) ? 'Saved for everyone.' : 'Could not save.')} />
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}
