import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Copy, PauseCircle, PlayCircle, RefreshCw, Terminal } from 'lucide-react'
import { Button, Card, Field, PageHeader, Table, inputCls } from '@bti/components/ui'
import { ALL_HOTEL_MODULES, HOTEL_MODULES, type HotelModuleId } from '@bti/data/hotelModules'
import { fmtDateTime } from '@bti/data/entries'
import { changeHotel, getHotel, hotelLog, type Hotel, type HotelChange, type HotelLogEntry, type Outlet } from '../lib/controlApi'
import { pickHotel, useHotels } from '../hotelContext'
import { APP_URL } from '../config'
import { ModulesEditor, OutletsEditor, StatusBadge, outletProblem } from './hotelParts'

// One hotel: finishing its setup, its details, outlets and modules, suspending or reactivating it, and what the
// PRISIM team has done to it. Its logins, roles and settings are on the other Control Panel pages, once it is picked.
export default function HotelDetail() {
  const { id = '' } = useParams()
  // The new admin's sign-in, passed from Add a hotel: shown this once, then taken out of the browser's history,
  // so a reload or the back button doesn't show the password again.
  const location = useLocation()
  const navigate = useNavigate()
  const [created] = useState(() => (location.state as { created?: { email: string; password: string } } | null)?.created)
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null })
  }, [location.state, location.pathname, navigate])
  const { me, reloadHotels } = useHotels()
  const [hotel, setHotel] = useState<Hotel | null>(null)
  const [log, setLog] = useState<HotelLogEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setHotel(await getHotel(id))
      setLog(await hotelLog(id))
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [id])
  useEffect(() => { void load() }, [load])

  const save = async (key: string, change: HotelChange, done: string) => {
    setBusy(key)
    setError(null)
    setNotice(null)
    try {
      setHotel(await changeHotel(id, change))
      setLog(await hotelLog(id))
      void reloadHotels()
      setNotice(done)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    } finally { setBusy(null) }
  }

  if (!hotel) {
    return error
      ? <div className="space-y-3"><BackLink /><p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p></div>
      : <p className="text-sm text-slate-500">Loading…</p>
  }

  const suspend = () => {
    if (!window.confirm(`Suspend ${hotel.name}? Nobody at ${hotel.name} can use PRISIM until it is reactivated (within half a minute). Their records are kept.`)) return
    void save('status', { status: 'suspended' }, `${hotel.name} is suspended.`)
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <BackLink />
      <PageHeader title={hotel.name} subtitle={[hotel.data.city, hotel.data.legalName].filter(Boolean).join(' · ') || undefined}
        actions={<div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={hotel.status} />
          {hotel.status !== 'setup' && me?.hotel !== hotel.id && <Button variant="secondary" onClick={() => pickHotel(hotel.id)}>Work in this hotel</Button>}
          {hotel.status === 'active' && <Button variant="danger" icon={PauseCircle} disabled={!!busy} onClick={suspend}>Suspend</Button>}
          {hotel.status === 'suspended' && <Button icon={PlayCircle} disabled={!!busy} onClick={() => void save('status', { status: 'active' }, `${hotel.name} is active again.`)}>Reactivate</Button>}
        </div>} />

      {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {created && (
        <Card title="Hotel added">
          <p className="text-sm text-slate-700">The hotel and its admin login are made. Pass these on privately; they work once the setup below is finished.</p>
          <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[140px_1fr]">
            <dt className="text-slate-500">Sign in at</dt><dd className="font-medium">{APP_URL}</dd>
            <dt className="text-slate-500">Email</dt><dd className="font-medium">{created.email}</dd>
            <dt className="text-slate-500">Password</dt><dd className="font-mono font-medium">{created.password}</dd>
          </dl>
          <p className="mt-2 text-xs text-slate-500">The password isn't shown again. It can be changed later on the Users & Login page, while working in this hotel.</p>
        </Card>
      )}

      {hotel.status === 'setup' && <SetupSteps hotel={hotel} busy={!!busy} onRefresh={load} onFinish={() => void save('status', { status: 'active' }, `${hotel.name} is active. Its people can sign in now.`)} />}

      <DetailsCard hotel={hotel} busy={busy === 'details'} onSave={(c) => save('details', c, 'Details saved.')} />

      <Card title={`Outlets (${hotel.data.outlets?.length ?? 0})`}>
        <OutletsForm hotel={hotel} busy={busy === 'outlets'} onSave={(outlets) => save('outlets', { outlets }, 'Outlets saved.')} />
      </Card>

      <Card title={`Modules (${hotel.data.modules?.length ?? 0} of ${HOTEL_MODULES.length})`}>
        <ModulesForm hotel={hotel} busy={busy === 'modules'} onSave={(modules) => save('modules', { modules }, 'Modules saved.')} />
      </Card>

      <Card title="What the PRISIM team has done" pad={false}>
        {log.length ? (
          <Table dense head={['When', 'Who', 'What']}>
            {log.map((l, i) => (
              <tr key={i}>
                <td className="text-slate-500">{fmtDateTime(l.at)}</td>
                <td>{l.email}</td>
                <td className="!whitespace-normal">{l.detail}</td>
              </tr>
            ))}
          </Table>
        ) : <p className="p-4 text-sm text-slate-500">Nothing yet.</p>}
      </Card>

      <p className="text-xs text-slate-400">Code {hotel.id} · database binding {hotel.dbBinding} · files binding {hotel.filesBinding} · added {fmtDateTime(hotel.createdAt)} · last changed {fmtDateTime(hotel.updatedAt)} by {hotel.updatedBy}</p>
    </div>
  )
}

const BackLink = () => <Link to="/control/hotels" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={15} /> Hotels</Link>

/** A hotel in setup: the one command that makes its database and files, then switching it on. */
function SetupSteps({ hotel, busy, onRefresh, onFinish }: { hotel: Hotel; busy: boolean; onRefresh: () => void; onFinish: () => void }) {
  const cmd = `npm run add-hotel -- ${hotel.id}`
  const [copied, setCopied] = useState(false)
  return (
    <Card title="Finish the setup">
      {hotel.connected ? (
        <div className="flex flex-wrap items-center gap-3">
          <CheckCircle2 className="text-emerald-600" size={20} />
          <p className="flex-1 text-sm text-slate-700">The database is connected. Switch the hotel on so its people can sign in.</p>
          <Button disabled={busy} onClick={onFinish}>Switch on</Button>
        </div>
      ) : (
        <div className="space-y-3 text-sm text-slate-700">
          <p>{hotel.name} is registered, but has no database or file storage yet. Someone on the PRISIM team with Cloudflare access runs one command, in the <code className="rounded bg-slate-100 px-1">software/backend</code> folder of the PRISIM code:</p>
          <div className="flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 font-mono text-sm text-white">
            <Terminal size={15} className="shrink-0 text-zinc-400" />
            <span className="flex-1">{cmd}</span>
            <button type="button" aria-label="Copy the command" className="rounded p-1 text-zinc-300 hover:bg-white/10"
              onClick={() => { void navigator.clipboard?.writeText(cmd); setCopied(true) }}>{copied ? <CheckCircle2 size={15} /> : <Copy size={15} />}</button>
          </div>
          <p>It makes the database <b>prisim-{hotel.id}</b> and the bucket <b>prisim-{hotel.id}-files</b>, connects them to PRISIM, and switches the hotel on (add <code className="rounded bg-slate-100 px-1">--dry-run</code> to see the steps first). Then commit the two changed <code className="rounded bg-slate-100 px-1">wrangler.toml</code> files.</p>
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={onRefresh}>Check again</Button>
        </div>
      )}
    </Card>
  )
}

function DetailsCard({ hotel, busy, onSave }: { hotel: Hotel; busy: boolean; onSave: (c: HotelChange) => Promise<boolean> }) {
  const from = (h: Hotel) => ({
    name: h.name, city: h.data.city ?? '', legalName: h.data.legalName ?? '', gstin: h.data.gstin ?? '', phone: h.data.phone ?? '',
    address: h.data.address ?? '', contactName: h.data.contactName ?? '', contactEmail: h.data.contactEmail ?? '',
  })
  const [f, setF] = useState(() => from(hotel))
  useEffect(() => setF(from(hotel)), [hotel])
  const changed = JSON.stringify(f) !== JSON.stringify(from(hotel))
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }))
  const fields: [keyof typeof f, string, number][] = [
    ['name', 'Hotel name', 80], ['city', 'City', 60], ['legalName', 'Legal name', 120], ['gstin', 'GSTIN', 15],
    ['phone', 'Phone', 20], ['contactName', 'Contact person', 80], ['contactEmail', 'Contact email', 120],
  ]
  return (
    <Card title="Details">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(([k, label, max]) => (
          <Field key={k} label={label}>
            <input aria-label={label} className={inputCls + (k === 'gstin' ? ' uppercase' : '')} maxLength={max} value={f[k]}
              onChange={(e) => set({ [k]: k === 'gstin' ? e.target.value.toUpperCase() : e.target.value })} />
          </Field>
        ))}
      </div>
      <div className="mt-4"><Field label="Address"><textarea aria-label="Address" rows={2} className={inputCls} maxLength={300} value={f.address} onChange={(e) => set({ address: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end gap-2">
        {changed && <Button variant="secondary" onClick={() => setF(from(hotel))}>Undo</Button>}
        <Button disabled={!changed || busy} onClick={() => void onSave(f)}>{busy ? 'Saving…' : 'Save details'}</Button>
      </div>
    </Card>
  )
}

function OutletsForm({ hotel, busy, onSave }: { hotel: Hotel; busy: boolean; onSave: (o: Outlet[]) => Promise<boolean> }) {
  const [v, setV] = useState<Outlet[]>(hotel.data.outlets ?? [])
  useEffect(() => setV(hotel.data.outlets ?? []), [hotel])
  const changed = JSON.stringify(v) !== JSON.stringify(hotel.data.outlets ?? [])
  const removed = (hotel.data.outlets ?? []).filter((o) => !v.some((x) => x.id === o.id))
  const problem = changed ? outletProblem(v.map((o) => ({ ...o, name: o.name.trim() }))) : null
  return (
    <div className="space-y-3">
      <OutletsEditor value={v} onChange={setV} disabled={busy} />
      {removed.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Removing {removed.map((o) => `${o.id} ${o.name}`).join(', ')}: its records are kept, but logins tied to it should be moved first.</p>}
      {problem && <p className="text-sm text-rose-700">{problem}</p>}
      <div className="flex justify-end gap-2">
        {changed && <Button variant="secondary" onClick={() => setV(hotel.data.outlets ?? [])}>Undo</Button>}
        <Button disabled={!changed || !!problem || busy} onClick={() => void onSave(v.map((o) => ({ ...o, name: o.name.trim() })))}>{busy ? 'Saving…' : 'Save outlets'}</Button>
      </div>
    </div>
  )
}

function ModulesForm({ hotel, busy, onSave }: { hotel: Hotel; busy: boolean; onSave: (m: HotelModuleId[]) => Promise<boolean> }) {
  const saved = hotel.data.modules ?? ALL_HOTEL_MODULES
  const [v, setV] = useState<HotelModuleId[]>(saved)
  useEffect(() => setV(hotel.data.modules ?? ALL_HOTEL_MODULES), [hotel])
  const norm = (m: HotelModuleId[]) => HOTEL_MODULES.filter((x) => x.always || m.includes(x.id)).map((x) => x.id).join()
  const changed = norm(v) !== norm(saved)
  return (
    <div className="space-y-3">
      <ModulesEditor value={v} onChange={setV} disabled={busy} />
      <p className="text-xs text-slate-500">Saved with the hotel now. The PRISIM app starts hiding switched-off parts in its next update.</p>
      <div className="flex justify-end gap-2">
        {changed && <Button variant="secondary" onClick={() => setV(saved)}>Undo</Button>}
        <Button disabled={!changed || busy} onClick={() => void onSave(HOTEL_MODULES.filter((x) => x.always || v.includes(x.id)).map((x) => x.id))}>{busy ? 'Saving…' : 'Save modules'}</Button>
      </div>
    </div>
  )
}
