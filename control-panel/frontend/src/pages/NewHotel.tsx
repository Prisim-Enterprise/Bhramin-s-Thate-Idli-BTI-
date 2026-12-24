import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, KeyRound } from 'lucide-react'
import { Button, Card, Field, PageHeader, inputCls } from '@bti/components/ui'
import { ALL_HOTEL_MODULES, type HotelModuleId } from '@bti/data/hotelModules'
import { addHotel, type Outlet } from '../lib/controlApi'
import { useHotels } from '../hotelContext'
import { ModulesEditor, OutletsEditor, codeFromName, outletProblem, tempPassword } from './hotelParts'

// Add a hotel: its details, outlets, modules and first admin login. It is registered at once, in setup;
// its database and files are made by one command (npm run add-hotel), shown on the hotel's page afterwards.
export default function NewHotel() {
  const navigate = useNavigate()
  const { reloadHotels } = useHotels()
  const [f, setF] = useState({ name: '', id: '', city: '', legalName: '', gstin: '', phone: '', address: '' })
  const [codeTouched, setCodeTouched] = useState(false)
  const [outlets, setOutlets] = useState<Outlet[]>([{ id: 'CK', name: 'Central Kitchen' }, { id: 'B1', name: '' }])
  const [modules, setModules] = useState<HotelModuleId[]>(ALL_HOTEL_MODULES)
  const [admin, setAdmin] = useState({ name: '', email: '', password: tempPassword() })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p, ...(p.name !== undefined && !codeTouched ? { id: codeFromName(p.name) } : {}) }))

  const problem =
    f.name.trim().length < 2 ? "Type the hotel's name."
      : !/^[a-z][a-z0-9]{1,19}$/.test(f.id) ? 'The hotel code must be 2 to 20 lowercase letters and digits, starting with a letter.'
      : f.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(f.gstin.toUpperCase()) ? 'The GSTIN should be 15 letters and digits, starting with the 2-digit state code.'
      : outletProblem(outlets)
        ?? (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.email.trim()) ? "Type the hotel admin's email."
          : admin.password.length < 8 ? 'The password must be at least 8 characters.' : null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (problem) { setError(problem); return }
    setBusy(true)
    setError(null)
    try {
      const { hotel } = await addHotel({ ...f, gstin: f.gstin.toUpperCase(), outlets: outlets.map((o) => ({ id: o.id, name: o.name.trim() })), modules, admin: { ...admin, email: admin.email.trim() } })
      await reloadHotels()
      navigate(`/control/hotels/${hotel.id}`, { state: { created: { email: admin.email.trim().toLowerCase(), password: admin.password } } })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-4xl space-y-4">
      <Link to="/control/hotels" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={15} /> Hotels</Link>
      <PageHeader title="Add a hotel" subtitle="The hotel gets its own database and files; nothing from other hotels is visible to it. You can change all of this later." />

      <Card title="1. The hotel">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hotel name"><input aria-label="Hotel name" className={inputCls} value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Annapurna Hotels" /></Field>
          <Field label="Hotel code (can't be changed later)">
            <input aria-label="Hotel code" className={inputCls + ' font-mono'} value={f.id} maxLength={20}
              onChange={(e) => { setCodeTouched(true); setF((x) => ({ ...x, id: e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '') })) }} />
          </Field>
          <Field label="City"><input aria-label="City" className={inputCls} value={f.city} maxLength={60} onChange={(e) => set({ city: e.target.value })} /></Field>
          <Field label="Legal name (optional)"><input aria-label="Legal name" className={inputCls} value={f.legalName} maxLength={120} onChange={(e) => set({ legalName: e.target.value })} /></Field>
          <Field label="GSTIN (optional)"><input aria-label="GSTIN" className={inputCls + ' uppercase'} value={f.gstin} maxLength={15} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} /></Field>
          <Field label="Phone (optional)"><input aria-label="Phone" className={inputCls} value={f.phone} maxLength={20} onChange={(e) => set({ phone: e.target.value })} /></Field>
        </div>
        <div className="mt-4"><Field label="Address (optional)"><textarea aria-label="Address" rows={2} className={inputCls} value={f.address} maxLength={300} onChange={(e) => set({ address: e.target.value })} /></Field></div>
        <p className="mt-2 text-xs text-slate-500">The code names the hotel's database (prisim-{f.id || 'code'}) and is used by the PRISIM team. Hotel staff never see it.</p>
      </Card>

      <Card title="2. Outlets"><OutletsEditor value={outlets} onChange={setOutlets} /></Card>

      <Card title="3. Modules"><ModulesEditor value={modules} onChange={setModules} /></Card>

      <Card title="4. The hotel's admin (first login)">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Name"><input aria-label="Admin name" className={inputCls} value={admin.name} maxLength={80} onChange={(e) => setAdmin({ ...admin, name: e.target.value })} /></Field>
          <Field label="Email"><input aria-label="Admin email" type="email" className={inputCls} value={admin.email} onChange={(e) => setAdmin({ ...admin, email: e.target.value })} /></Field>
          <Field label="First password">
            <div className="flex gap-2">
              <input aria-label="Admin password" className={inputCls + ' font-mono'} value={admin.password} maxLength={72} onChange={(e) => setAdmin({ ...admin, password: e.target.value })} />
              <Button type="button" variant="secondary" icon={KeyRound} title="Make a new password" aria-label="Make a new password" onClick={() => setAdmin({ ...admin, password: tempPassword() })} />
            </div>
          </Field>
        </div>
        <p className="mt-2 text-xs text-slate-500">This person runs the hotel's whole account. Pass the password on privately; they can sign in once the hotel's setup is finished.</p>
      </Card>

      {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <Link to="/control/hotels"><Button type="button" variant="secondary">Cancel</Button></Link>
        <Button type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add the hotel'}</Button>
      </div>
    </form>
  )
}
