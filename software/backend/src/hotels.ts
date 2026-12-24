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
  return { ...env, DB: db, FILES: files as R2Bucket, HOTEL: hotel.id }
}

/** Enter the signed-in login's hotel: its narrowed Env, or the reply to send when it may not use PRISIM now. */
export async function enterHotel(env: Env, user: User, withFiles = true): Promise<{ env: Env; hotel: Hotel } | Response> {
  if (!HOTEL_ID.test(user.hotel)) return json({ error: 'Your login is not linked to a hotel on PRISIM. Please contact PRISIM.' }, 403)
  const hotel = await hotelById(env, user.hotel)
  if (!hotel) return json({ error: 'Your login is not linked to a hotel on PRISIM. Please contact PRISIM.' }, 403)
  if (hotel.status === 'suspended') return json({ error: `${hotel.name}'s PRISIM account is paused. Please contact PRISIM.`, suspended: true }, 403)
  const scoped = hotel.status === 'active' ? hotelEnv(env, hotel, withFiles) : null
  if (!scoped) return json({ error: `${hotel.name} is still being set up on PRISIM. Please try again later.`, setup: true }, 503)
  return { env: scoped, hotel }
}
