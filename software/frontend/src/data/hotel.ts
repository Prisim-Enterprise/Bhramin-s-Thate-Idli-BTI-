import { ALL_BRANCHES, OWN_OUTLET, RESTAURANTS, setBranchScope, type Branch } from './mock'
import { hotelHasPath, hotelHasPermission } from './hotelModules'

// The hotel this login works in (PRISIM serves several, each with its own data): its name, details, outlets and the
// modules it has, as the server's /api/me says (hotelInfo). Kept per login in this browser, so the app opens with the
// right outlets even offline (POS counters). Without a server (demo copies) it stays BTI with everything.
//
// Outlets: ALL_BRANCHES (data/mock.ts) is filled in place with the hotel's own outlets, so every screen and picker that
// reads it while drawing shows them. Modules: hotelHas / hotelOpens, used by useApp().can and the menus.

export type HotelInfo = {
  id: string; name: string; status?: string
  city?: string; legalName?: string; gstin?: string; address?: string; phone?: string
  outlets: { id: string; name: string }[] | null // null: not recorded, the built-in list is used
  modules: string[] | null // null: every module
}

const BUILT_IN: Branch[] = ALL_BRANCHES.map((b) => ({ ...b })) // BTI's: the demo's list, and the one used until a hotel says otherwise
const BUILT_IN_RESTAURANT = { ...RESTAURANTS[0] }
let current: HotelInfo | null = null

export const currentHotel = () => current
/** Does the hotel have this permission module (data/mock.ts MODULES)? */
export const hotelHas = (module: string) => hotelHasPermission(current?.modules, module)
/** Does the hotel have the module this app page belongs to? */
export const hotelOpens = (path: string) => hotelHasPath(current?.modules, path)

/** Work in this hotel from now on (null: the built-in BTI list, every module). Call through useApp().setHotel, so screens redraw. */
export function applyHotel(h: HotelInfo | null) {
  current = h
  const list: Branch[] = h?.outlets?.length
    ? h.outlets.map((o) => ({ ...(BUILT_IN.find((b) => b.id === o.id && h.id === 'bti') ?? blank(o.id, h.city)), id: o.id, name: o.name }))
    : BUILT_IN
  ALL_BRANCHES.splice(0, ALL_BRANCHES.length, ...list)
  RESTAURANTS[0] = h
    ? { ...BUILT_IN_RESTAURANT, name: h.name, gstin: h.gstin ?? '', branches: list.filter((b) => b.id !== 'CK').map((b) => b.id) }
    : BUILT_IN_RESTAURANT
  setBranchScope(OWN_OUTLET)
}
const blank = (id: string, city = ''): Branch =>
  ({ id, name: id, city, restaurant: 'R1', manager: '', ocr: true, sales: 0, foodCost: 0, status: 'not_connected' })

const KEY = 'prisim.hotel@' // + the login (and, in the Control Panel, the hotel picked)
export function cachedHotel(owner: string): HotelInfo | null {
  try { return JSON.parse(localStorage.getItem(KEY + owner) ?? 'null') as HotelInfo | null } catch { return null }
}
export function cacheHotel(owner: string, h: HotelInfo) {
  try { localStorage.setItem(KEY + owner, JSON.stringify(h)) } catch { /* kept in memory only */ }
}

/** Same hotel, same details? (So a periodic check that changes nothing doesn't redraw every screen.) */
export const sameHotel = (a: HotelInfo | null, b: HotelInfo | null) => JSON.stringify(a) === JSON.stringify(b)
