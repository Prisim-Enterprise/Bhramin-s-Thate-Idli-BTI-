import { API_ON, callAt, getPickedHotel, type Login, type SavedPermissions, type SystemState } from '@bti/lib/api'
import type { OutletAccess } from '@bti/data/access'
import { ALL_BRANCHES } from '@bti/data/mock'
import { ALL_HOTEL_MODULES, cleanHotelModules, type HotelModuleId } from '@bti/data/hotelModules'

// Talks to the PRISIM Control Panel API (control-panel/backend, Worker bti-control-api), for the PRISIM team only:
// the hotels on PRISIM, and inside the hotel picked at the top (sent as X-Hotel by callAt) its logins, the permission
// matrix, what each outlet may open, the dashboards switch and the activity log.
// Everything else (sales, expenses, bills, POS) is read from the PRISIM app API through @bti/lib/api.

/** BTI: the hotel PRISIM started with. Logins from before hotels existed belong to it. */
export const DEFAULT_HOTEL = 'bti'
const BASE = ((import.meta.env.VITE_CONTROL_API_URL as string | undefined) || 'https://bti-control-api.bti-api.workers.dev').replace(/\/+$/, '')

export type { Login } from '@bti/lib/api'
const call = (path: string, init: RequestInit = {}) => callAt(BASE, path, init)
const sendJson = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Is the Control Panel API up? */
export async function controlHealth(): Promise<boolean> {
  try { return (await fetch(BASE + '/api/health')).ok } catch { return false }
}

/* ---------- Dashboards on/off ---------- */
export async function setSystem(off: boolean, message = ''): Promise<SystemState> {
  return (await call('/api/system', sendJson('POST', { off, message }))).json() as Promise<SystemState>
}

/* ---------- Logins ---------- */
export async function listLogins(): Promise<Login[]> {
  return (await call('/api/users')).json() as Promise<Login[]>
}
export async function createLogin(input: { email: string; name: string; role: string; branch: string; password: string }): Promise<Login> {
  return (await call('/api/users', sendJson('POST', input))).json() as Promise<Login>
}
export async function updateLogin(id: string, patch: Partial<{ name: string; role: string; branch: string; active: boolean; password: string }>): Promise<Login> {
  return (await call('/api/users/' + encodeURIComponent(id), sendJson('PATCH', patch))).json() as Promise<Login>
}

/* ---------- Permissions and outlet access ---------- */
export async function getPermissions<M>(): Promise<SavedPermissions<M>> {
  return (await call('/api/permissions')).json() as Promise<SavedPermissions<M>>
}
export async function putPermissions<M>(matrix: M): Promise<SavedPermissions<M>> {
  return (await call('/api/permissions', sendJson('PUT', matrix))).json() as Promise<SavedPermissions<M>>
}
/** What each outlet may open. */
export async function putOutletAccess(outlets: OutletAccess): Promise<{ outlets: OutletAccess }> {
  return (await call('/api/permissions/outlets', sendJson('PUT', outlets))).json() as Promise<{ outlets: OutletAccess }>
}

/* ---------- Activity ---------- */
export type ActivityEvent = { at: string; email: string; action: string; kind: string; id: string }
export type Activity = {
  days: number
  events: ActivityEvent[]
  perUser: { email: string; action: string; kind: string; n: number; last: string }[]
  perKind: { kind: string; action: string; n: number }[]
  daily: { day: string; n: number }[]
  stored: { kind: string; n: number; last: string; people: number }[]
}
export async function getActivity(days = 30, email = ''): Promise<Activity> {
  const q = new URLSearchParams({ days: String(days), ...(email ? { email } : {}) })
  return (await call('/api/activity?' + q.toString())).json() as Promise<Activity>
}

/* ---------- Hotels on PRISIM (the PRISIM team only) ---------- */
// Without the API (demo copies, screen tests) the hotel list is kept in this browser, starting with BTI.

export type HotelStatus = 'setup' | 'active' | 'suspended'
export type Outlet = { id: string; name: string }
export type HotelData = {
  city?: string; legalName?: string; gstin?: string; address?: string; phone?: string; contactName?: string; contactEmail?: string
  outlets?: Outlet[]; modules?: HotelModuleId[]
}
export type Hotel = {
  id: string; name: string; status: HotelStatus; dbBinding: string; filesBinding: string
  data: HotelData; createdAt: string; updatedAt: string; updatedBy: string; connected: boolean
}
export type HotelLogEntry = { at: string; email: string; action: string; detail: string }
export type NewHotel = Omit<HotelData, 'outlets' | 'modules'> & {
  id: string; name: string; outlets: Outlet[]; modules: HotelModuleId[]; admin: { email: string; name: string; password: string }
}
export type HotelChange = Partial<HotelData> & { name?: string; status?: HotelStatus }
/** Who is signed in to the Control Panel, and the hotel being worked on (hotel null: it can't be opened now, see hotelError). */
export type ControlMe = { id: string; email: string; staff: true; hotel: string | null; hotelName?: string; hotelStatus?: HotelStatus; hotelError?: string }

export async function getControlMe(): Promise<ControlMe> {
  if (!API_ON) return { id: 'demo', email: 'demo@prisim.co.in', staff: true, hotel: getPickedHotel() || DEFAULT_HOTEL, hotelName: demoHotels().find((h) => h.id === (getPickedHotel() || DEFAULT_HOTEL))?.name }
  return (await call('/api/me')).json() as Promise<ControlMe>
}
export async function listHotels(): Promise<Hotel[]> {
  if (!API_ON) return demoHotels()
  return (await call('/api/hotels')).json() as Promise<Hotel[]>
}
export async function getHotel(id: string): Promise<Hotel> {
  if (!API_ON) {
    const h = demoHotels().find((x) => x.id === id)
    if (!h) throw new Error('No such hotel.')
    return h
  }
  return (await call('/api/hotels/' + encodeURIComponent(id))).json() as Promise<Hotel>
}
export async function addHotel(input: NewHotel): Promise<{ hotel: Hotel; admin: Login }> {
  if (!API_ON) return demoAdd(input)
  return (await call('/api/hotels', sendJson('POST', input))).json() as Promise<{ hotel: Hotel; admin: Login }>
}
export async function changeHotel(id: string, change: HotelChange): Promise<Hotel> {
  if (!API_ON) return demoChange(id, change)
  return (await call('/api/hotels/' + encodeURIComponent(id), sendJson('PATCH', change))).json() as Promise<Hotel>
}
export async function hotelLog(id: string): Promise<HotelLogEntry[]> {
  if (!API_ON) return demoLog().filter((l) => l.hotel === id)
  return (await call('/api/hotels/' + encodeURIComponent(id) + '/log')).json() as Promise<HotelLogEntry[]>
}

/* The demo copy: the same rules as the server, kept short. */
const DEMO_KEY = 'prisim.demoHotels', DEMO_LOG = 'prisim.demoHotelLog'
const readJson = <T,>(key: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback } catch { return fallback } }
function demoHotels(): Hotel[] {
  return readJson<Hotel[]>(DEMO_KEY, [{
    id: DEFAULT_HOTEL, name: "Brahmins' Thatte Idli", status: 'active', dbBinding: 'DB', filesBinding: 'FILES', connected: true,
    data: { city: 'Bengaluru', legalName: 'PEP Hospitality and Services LLP', gstin: '29AAQFP6766L1Z5', outlets: ALL_BRANCHES.map((b) => ({ id: b.id, name: b.name })), modules: ALL_HOTEL_MODULES },
    createdAt: '2026-10-29T00:00:00.000Z', updatedAt: '2026-12-24T00:00:00.000Z', updatedBy: 'setup',
  }])
}
const demoLog = () => readJson<(HotelLogEntry & { hotel: string })[]>(DEMO_LOG, [])
function demoSave(hotels: Hotel[], hotel: string, action: string, detail: string) {
  localStorage.setItem(DEMO_KEY, JSON.stringify(hotels))
  localStorage.setItem(DEMO_LOG, JSON.stringify([{ at: new Date().toISOString(), email: 'demo@prisim.co.in', hotel, action, detail }, ...demoLog()]))
}
function demoAdd(input: NewHotel): { hotel: Hotel; admin: Login } {
  const hotels = demoHotels()
  const id = input.id.trim().toLowerCase()
  if (!/^[a-z][a-z0-9]{1,19}$/.test(id)) throw new Error('The hotel code must be 2 to 20 lowercase letters and digits, starting with a letter (e.g. annapurna).')
  if (hotels.some((h) => h.id === id)) throw new Error(`There is already a hotel with the code "${id}".`)
  const now = new Date().toISOString()
  const { admin, id: _id, name, ...data } = input
  const hotel: Hotel = {
    id, name: name.trim(), status: 'setup', dbBinding: `DB_${id.toUpperCase()}`, filesBinding: `FILES_${id.toUpperCase()}`, connected: false,
    data: { ...data, modules: cleanHotelModules(input.modules) ?? ALL_HOTEL_MODULES }, createdAt: now, updatedAt: now, updatedBy: 'demo@prisim.co.in',
  }
  demoSave([...hotels, hotel], id, 'hotel-add', `${hotel.name}; ${input.outlets.length} outlets; admin ${admin.email}`)
  const login: Login = { id: 'demo-' + id, email: admin.email.toLowerCase(), name: admin.name, role: 'admin', branch: 'HO', active: true, createdAt: now, lastSignIn: null }
  return { hotel, admin: login }
}
function demoChange(id: string, change: HotelChange): Hotel {
  const hotels = demoHotels()
  const h = hotels.find((x) => x.id === id)
  if (!h) throw new Error('No such hotel.')
  if (change.status === 'active' && !h.connected) throw new Error(`${h.name}'s database isn't connected yet. Run npm run add-hotel -- ${h.id} first.`)
  const { name, status, ...data } = change
  const next: Hotel = {
    ...h, name: name ?? h.name, status: status ?? h.status, updatedAt: new Date().toISOString(),
    data: { ...h.data, ...data, ...(data.modules ? { modules: cleanHotelModules(data.modules) ?? h.data.modules } : {}) },
  }
  demoSave(hotels.map((x) => (x.id === id ? next : x)), id, 'hotel-change', Object.keys(change).join(', '))
  return next
}
