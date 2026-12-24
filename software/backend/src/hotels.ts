import { DEFAULT_HOTEL, json, type Env, type User } from './core'

// Hotels on PRISIM. Each hotel has its own database and its own file bucket, bound to both Workers
// (BTI: DB and FILES; later hotels: DB_<ID> and FILES_<ID>). The PLATFORM database lists the hotels
// (platform-migrations/), and every request is narrowed to the signed-in login's hotel before anything is read.

export { DEFAULT_HOTEL }
export const HOTEL_ID = /^[a-z][a-z0-9]{1,19}$/
export type HotelStatus = 'setup' | 'active' | 'suspended'
export type Hotel = {
  id: string; name: string; status: HotelStatus; dbBinding: string; filesBinding: string
  data: Record<string, unknown>; createdAt: string; updatedAt: string; updatedBy: string
}

type Row = { id: string; name: string; status: string; db_binding: string; files_binding: string; data: string; created_at: string; updated_at: string; updated_by: string }
const toHotel = (r: Row): Hotel => ({
  id: r.id, name: r.name, status: (['setup', 'active', 'suspended'].includes(r.status) ? r.status : 'suspended') as HotelStatus,
  dbBinding: r.db_binding, filesBinding: r.files_binding, data: (() => { try { return JSON.parse(r.data) } catch { return {} } })(),
  createdAt: r.created_at, updatedAt: r.updated_at, updatedBy: r.updated_by,
})

function platform(env: Env): D1Database {
  if (!env.PLATFORM) throw new Error('No PLATFORM database bound to this Worker (see wrangler.toml).')
  return env.PLATFORM
}

// Looked up once every 30 seconds per hotel, so a suspension takes effect within half a minute.
const hotelCache = new Map<string, { hotel: Hotel | null; until: number }>()
export function forgetHotels() { hotelCache.clear() }

export async function hotelById(env: Env, id: string): Promise<Hotel | null> {
  const hit = hotelCache.get(id)
  if (hit && hit.until > Date.now()) return hit.hotel
  const row = await platform(env).prepare('SELECT * FROM hotels WHERE id = ?').bind(id).first<Row>()
  const hotel = row ? toHotel(row) : null
  if (hotelCache.size > 500) hotelCache.clear()
  hotelCache.set(id, { hotel, until: Date.now() + 30_000 })
  return hotel
}

export async function listHotels(env: Env): Promise<Hotel[]> {
  const { results } = await platform(env).prepare('SELECT * FROM hotels ORDER BY created_at').all<Row>()
  return results.map(toHotel)
}

const binding = (env: Env, name: string) => (env as unknown as Record<string, unknown>)[name]

/**
 * The request's Env narrowed to one hotel: DB and FILES become that hotel's own database and bucket.
 * Null when they are not bound to this Worker (a hotel whose setup has not been deployed yet).
 * The Control Panel API has no file buckets, so it asks for the database only.
 */
export function hotelEnv(env: Env, hotel: Hotel, withFiles = true): Env | null {
  const db = binding(env, hotel.dbBinding) as D1Database | undefined
  const files = binding(env, hotel.filesBinding) as R2Bucket | undefined
  if (!db || (withFiles && !files)) return null
  const modules = Array.isArray(hotel.data.modules) ? (hotel.data.modules as string[]) : undefined
  return { ...env, DB: db, FILES: files as R2Bucket, HOTEL: hotel.id, HOTEL_MODULES: modules }
}

/** PRISIM's own team (the Worker secret PRISIM_STAFF, emails separated by commas): they run the Control Panel. */
export function isStaff(env: Env, email: string): boolean {
  const list = (env.PRISIM_STAFF ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  return !!email && list.includes(email.toLowerCase())
}

/**
 * Enter the signed-in login's hotel: its narrowed Env and the login as it works there, or the reply to send
 * when it may not use PRISIM now. PRISIM staff may pick any hotel with the X-Hotel header (anyone else's header
 * is ignored), work there as its admin, and still get into a suspended hotel to look after it.
 */
export async function enterHotel(env: Env, signedIn: User, req: Request, withFiles = true): Promise<{ env: Env; hotel: Hotel; user: User; staff: boolean } | Response> {
  const staff = isStaff(env, signedIn.email)
  const picked = staff ? (req.headers.get('X-Hotel') ?? '').trim() : ''
  const user: User = staff ? { ...signedIn, role: 'admin', branch: 'HO', hotel: picked || signedIn.hotel } : signedIn
  if (!HOTEL_ID.test(user.hotel)) return json({ error: 'Your login is not linked to a hotel on PRISIM. Please contact PRISIM.' }, 403)
  const hotel = await hotelById(env, user.hotel)
  if (!hotel) return json({ error: staff ? `There is no hotel "${user.hotel}" on PRISIM.` : 'Your login is not linked to a hotel on PRISIM. Please contact PRISIM.' }, 403)
  if (hotel.status === 'suspended' && !staff) return json({ error: `${hotel.name}'s PRISIM account is paused. Please contact PRISIM.`, suspended: true }, 403)
  const scoped = hotel.status !== 'setup' || staff ? hotelEnv(env, hotel, withFiles) : null
  if (!scoped) return json({ error: `${hotel.name} is still being set up on PRISIM. Please try again later.`, setup: true }, 503)
  return { env: scoped, hotel, user, staff }
}

/* ---------- Adding and changing hotels (Control Panel, PRISIM staff only) ---------- */

export type Outlet = { id: string; name: string }
export class HotelError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

// Words that are, or could be mistaken for, PRISIM's own names and bindings.
const RESERVED = new Set(['db', 'files', 'platform', 'backups', 'prisim', 'api', 'admin', 'control', 'test', 'demo'])
const OUTLET_ID = /^[A-Z0-9]{1,6}$/
const GSTIN = /^[0-9]{2}[A-Z0-9]{13}$/

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

/** The binding names a new hotel's database and bucket get on both Workers. */
export const bindingsFor = (id: string) => ({ db: `DB_${id.toUpperCase()}`, files: `FILES_${id.toUpperCase()}` })

/** Is this hotel's database bound to this Worker (its setup deployed)? */
export const isConnected = (env: Env, hotel: Hotel) => !!binding(env, hotel.dbBinding)

export function cleanOutlets(v: unknown): Outlet[] {
  if (!Array.isArray(v) || !v.length) throw new HotelError('Add at least one outlet.')
  if (v.length > 60) throw new HotelError('At most 60 outlets.')
  const seen = new Set<string>()
  return v.map((o) => {
    const id = text((o as Outlet)?.id, 6).toUpperCase()
    const name = text((o as Outlet)?.name, 60)
    if (!OUTLET_ID.test(id) || id === 'HO') throw new HotelError(`Outlet code "${id}" won't do: use up to 6 capital letters or digits (not HO), like CK or B1.`)
    if (!name) throw new HotelError(`Give outlet ${id} a name.`)
    if (seen.has(id)) throw new HotelError(`Two outlets have the code ${id}.`)
    seen.add(id)
    return { id, name }
  })
}

/** Hotel details (everything but its id, status and bindings) from what the Control Panel sent. Only fields present are returned. */
export function cleanDetails(input: Record<string, unknown>, cleanModules: (v: unknown) => string[] | null): { name?: string; data: Record<string, unknown> } {
  const out: { name?: string; data: Record<string, unknown> } = { data: {} }
  if ('name' in input) {
    const name = text(input.name, 80)
    if (name.length < 2) throw new HotelError("Type the hotel's name.")
    out.name = name
  }
  for (const [k, max] of [['city', 60], ['legalName', 120], ['address', 300], ['phone', 20], ['contactName', 80], ['contactEmail', 120]] as const) {
    if (k in input) out.data[k] = text(input[k], max)
  }
  if ('gstin' in input) {
    const g = text(input.gstin, 15).toUpperCase()
    if (g && !GSTIN.test(g)) throw new HotelError('The GSTIN should be 15 letters and digits, starting with the 2-digit state code.')
    out.data.gstin = g
  }
  if ('outlets' in input) out.data.outlets = cleanOutlets(input.outlets)
  if ('modules' in input) {
    const m = cleanModules(input.modules)
    if (!m) throw new HotelError('Bad module list.')
    out.data.modules = m
  }
  return out
}

export async function logPlatform(env: Env, email: string, hotel: string, action: string, detail: string) {
  await platform(env).prepare('INSERT INTO platform_log (at, email, hotel, action, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(new Date().toISOString(), email, hotel, action, detail.slice(0, 1000)).run()
}

export async function platformLog(env: Env, hotel: string) {
  const { results } = await platform(env).prepare('SELECT at, email, action, detail FROM platform_log WHERE hotel = ? ORDER BY at DESC LIMIT 200').bind(hotel).all()
  return results
}

/** Register a new hotel. It starts in setup: its database and bucket are made, and the Workers deployed, by npm run add-hotel. */
export async function insertHotel(env: Env, id: string, name: string, data: Record<string, unknown>, by: string): Promise<Hotel> {
  if (!HOTEL_ID.test(id)) throw new HotelError('The hotel code must be 2 to 20 lowercase letters and digits, starting with a letter (e.g. annapurna).')
  if (RESERVED.has(id)) throw new HotelError(`"${id}" is kept for PRISIM's own use. Pick another code.`)
  if (await hotelById(env, id)) throw new HotelError(`There is already a hotel with the code "${id}".`, 409)
  const b = bindingsFor(id)
  const now = new Date().toISOString()
  try {
    await platform(env).prepare('INSERT INTO hotels (id, name, status, db_binding, files_binding, data, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, name, 'setup', b.db, b.files, JSON.stringify(data), now, now, by).run()
  } catch (e) {
    if (/UNIQUE|constraint/i.test(String(e))) throw new HotelError(`There is already a hotel with the code "${id}".`, 409)
    throw e
  }
  forgetHotels()
  return (await hotelById(env, id))!
}

/** Undo insertHotel when the rest of adding the hotel failed (nothing else refers to it yet). */
export async function removeNewHotel(env: Env, id: string) {
  await platform(env).prepare("DELETE FROM hotels WHERE id = ? AND status = 'setup'").bind(id).run()
  forgetHotels()
}

/** Change a hotel's name, details, outlets, modules or status. */
export async function changeHotel(env: Env, hotel: Hotel, change: { name?: string; data: Record<string, unknown>; status?: unknown }, by: string): Promise<Hotel> {
  let status = hotel.status
  if (change.status !== undefined && change.status !== hotel.status) {
    if (change.status === 'suspended') status = 'suspended'
    else if (change.status === 'active') {
      if (!isConnected(env, hotel)) throw new HotelError(`${hotel.name}'s database isn't connected yet. Run npm run add-hotel -- ${hotel.id} first.`, 409)
      status = 'active'
    } else throw new HotelError('A hotel can be made active or suspended.')
  }
  const data = { ...hotel.data, ...change.data }
  await platform(env).prepare('UPDATE hotels SET name = ?, status = ?, data = ?, updated_at = ?, updated_by = ? WHERE id = ?')
    .bind(change.name ?? hotel.name, status, JSON.stringify(data), new Date().toISOString(), by, hotel.id).run()
  forgetHotels()
  return (await hotelById(env, hotel.id))!
}

/** What the PRISIM app needs to know about the hotel it is working in: its name, details, outlets and modules. */
export function hotelInfo(hotel: Hotel) {
  const d = hotel.data
  return {
    id: hotel.id, name: hotel.name, status: hotel.status,
    city: d.city ?? '', legalName: d.legalName ?? '', gstin: d.gstin ?? '', address: d.address ?? '', phone: d.phone ?? '',
    outlets: Array.isArray(d.outlets) ? d.outlets : null, // null: not recorded (the app keeps its built-in list)
    modules: Array.isArray(d.modules) ? d.modules : null, // null: every module
  }
}

/** Is this a place a login of this hotel can be tied to: head office, or one of its outlets? Hotels with no outlet list accept any. */
export function isHotelPlace(hotel: Hotel, branch: unknown): boolean {
  if (branch === 'HO') return true
  const outlets = hotel.data.outlets
  return !Array.isArray(outlets) || outlets.some((o) => (o as { id?: unknown })?.id === branch)
}
