import { supabase } from './supabase'
import type { OutletAccess } from '../data/access'
import type { HotelInfo } from '../data/hotel'
import type { PosBill, PosConfig, PosShift } from '../data/posRules'

// Talks to the BTI API on Cloudflare (D1 database + R2 files).
// Off when VITE_API_URL is not set: the app then keeps data in this browser only.
// The address is public (every request still needs a login). VITE_API_URL can point somewhere else.
const BASE = ((import.meta.env.VITE_API_URL as string | undefined) || 'https://bti-api.bti-api.workers.dev').replace(/\/+$/, '')
export const API_ON = !!BASE && !!supabase

async function token(): Promise<string> {
  const { data } = await supabase!.auth.getSession()
  const t = data.session?.access_token
  if (!t) throw new Error('Not signed in')
  return t
}

/** A refusal from the server: its message, status and whole reply (e.g. suspended: true when the hotel is paused). */
export class ApiError extends Error {
  constructor(message: string, public status: number, public body: Record<string, unknown>) { super(message) }
}

// The hotel the PRISIM team picked in the Control Panel ('' = the login's own hotel). Sent as X-Hotel with every
// request; the servers honour it for PRISIM staff only, so in the app (which never sets it) nothing changes.
let pickedHotel = ''
export const getPickedHotel = () => pickedHotel
export function setPickedHotel(id: string) { pickedHotel = id }

/** A signed-in request to one of the APIs (base = its address). The Control Panel uses this for its own API. */
export async function callAt(base: string, path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(base + path, {
    ...init,
    headers: { Authorization: `Bearer ${await token()}`, ...(pickedHotel ? { 'X-Hotel': pickedHotel } : {}), ...(init.headers ?? {}) },
  })
  if (!res.ok) {
    let body: Record<string, unknown> = {}
    try { body = (await res.json()) as Record<string, unknown> } catch { /* not JSON */ }
    throw new ApiError(String(body.error ?? '') || `Server error ${res.status}`, res.status, body)
  }
  return res
}
const call = (path: string, init: RequestInit = {}) => callAt(BASE, path, init)

const docPath = (kind: string, id?: string) => `/api/docs/${kind}` + (id ? '/' + encodeURIComponent(id) : '')

export async function apiList<T>(kind: string): Promise<T[]> {
  return (await call(docPath(kind))).json() as Promise<T[]>
}
export async function apiPut(kind: string, id: string, doc: unknown) {
  await call(docPath(kind, id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) })
}
export async function apiDelete(kind: string, id: string) {
  await call(docPath(kind, id), { method: 'DELETE' })
}

/** Store a file in R2. Returns its key. */
export async function uploadFile(blob: Blob, name: string): Promise<string> {
  const res = await call('/api/files', {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) },
    body: blob,
  })
  return ((await res.json()) as { key: string }).key
}

/** Fetch a stored file (needs the login, so it can't be a plain link). */
export async function fileBlob(key: string): Promise<Blob> {
  return (await call('/api/files/' + key.split('/').map(encodeURIComponent).join('/'))).blob()
}

/** What Sarvam read from a bill (fields can be missing). */
export type SarvamBill = {
  vendor?: string | null; bill_no?: string | null; date?: string | null
  items?: { item?: string | null; description?: string | null; qty?: number | null; unit?: string | null; rate?: number | null; gst_rate?: number | null; amount?: number | null }[] | null
  cgst?: number | null; sgst?: number | null; igst?: number | null; total?: number | null
}
export type Usage = { used: number; limit: number }

/** Read a handwritten/scanned bill with Sarvam on the server. Counts toward the daily limit. */
export async function readBillOnline(file: Blob, name: string, pages = 1): Promise<{ bill: SarvamBill } & Usage> {
  const res = await call('/api/read-bill', {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'image/jpeg', 'X-File-Name': encodeURIComponent(name), 'X-Pages': String(pages) },
    body: file,
  })
  return res.json() as Promise<{ bill: SarvamBill } & Usage>
}

export type SarvamStatement = {
  partner?: string | null; outlet?: string | null; period_from?: string | null; period_to?: string | null
  gross_sales?: number | null; commission?: number | null; advertisement?: number | null; payment_gateway?: number | null
  gst_on_charges?: number | null; tds_tcs?: number | null; other_charges?: { label?: string | null; amount?: number | null }[] | null
  net_payout?: number | null; utr?: string | null
}

/** Read a scanned weekly payout statement with Sarvam on the server. Shares the daily reading limit with bills. */
export async function readStatementOnline(file: Blob, name: string, pages = 1): Promise<{ statement: SarvamStatement } & Usage> {
  const res = await call('/api/read-statement', {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/pdf', 'X-File-Name': encodeURIComponent(name), 'X-Pages': String(pages) },
    body: file,
  })
  return res.json() as Promise<{ statement: SarvamStatement } & Usage>
}

/** A Google Sheet (shared "anyone with the link can view") fetched by the API as an .xlsx file. */
export async function importGoogleSheet(url: string): Promise<File> {
  const res = await call('/api/import/sheet', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) })
  const id = res.headers.get('X-Sheet-Id') ?? 'sheet'
  return new File([await res.blob()], `google-sheet-${id}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** Handwritten bills read today (whole company) and the daily limit. */
export async function readUsage(): Promise<Usage> {
  return (await call('/api/read-bill/usage')).json() as Promise<Usage>
}

/** Dashboards on/off, set by an admin in the Control Panel. */
export type SystemState = { off: boolean; message: string; at: string | null; by: string | null }

export async function getSystem(): Promise<SystemState> {
  return (await call('/api/system')).json() as Promise<SystemState>
}

/* ---------- Logins (admins): the list, e.g. who an expense was paid to. Managed in the Control Panel. ---------- */

export type Login = {
  id: string; email: string; name: string; role: string; branch: string
  active: boolean; createdAt: string | null; lastSignIn: string | null
}
const sendJson = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export async function listLogins(): Promise<Login[]> {
  return (await call('/api/users')).json() as Promise<Login[]>
}

/** The signed-in login's role and branch as the server has them now (the sign-in token can be up to an hour old). */
export type Me = { id: string; email: string; role: string; branch: string; hotel?: string | null; hotelName?: string; staff?: boolean; hotelInfo?: HotelInfo }
export async function getMe(): Promise<Me> {
  return (await call('/api/me')).json() as Promise<Me>
}

// outlets is missing when the API hasn't been updated yet.
export type SavedPermissions<M> = { matrix: M; outlets?: OutletAccess; at?: string | null; by?: string | null }
export async function getPermissions<M>(): Promise<SavedPermissions<M>> {
  return (await call('/api/permissions')).json() as Promise<SavedPermissions<M>>
}

/* ---------- POS (billing counter) ---------- */

export type PosConfigReply = { config: PosConfig | null; at: string | null; by: string | null }
export async function getPosConfig(): Promise<PosConfigReply & { now: string }> {
  return (await call('/api/pos/config')).json() as Promise<PosConfigReply & { now: string }>
}
/** at = the version that was edited. Refused if someone else has saved since. */
export async function putPosConfig(config: PosConfig, at: string | null): Promise<PosConfigReply> {
  return (await call('/api/pos/config', sendJson('PUT', { config, at }))).json() as Promise<PosConfigReply>
}
export async function registerPosDevice(branch: string, device: string): Promise<{ register: number }> {
  return (await call('/api/pos/registers', sendJson('POST', { branch, device }))).json() as Promise<{ register: number }>
}
export type PosCancel = { no: string; branch: string; reason: string; at: string; by: string }
export type PosSyncReply = { results: { no: string; what: 'bill' | 'cancel'; error?: string }[]; now: string }
export async function sendPosBills(device: string, bills: PosBill[], cancels: PosCancel[]): Promise<PosSyncReply> {
  return (await call('/api/pos/sync', sendJson('POST', { device, bills, cancels }))).json() as Promise<PosSyncReply>
}
/** Cashier shifts: sent like bills, once when started and again when closed. */
export type PosShiftReply = { results: { id: string; error?: string }[]; now: string }
export async function sendPosShifts(device: string, shifts: PosShift[]): Promise<PosShiftReply> {
  return (await call('/api/pos/shifts', sendJson('POST', { device, shifts }))).json() as Promise<PosShiftReply>
}
/** A shift's POS takings (paise; cancelled bills left out). Only managers and the books get them. */
export type ShiftSums = { bills: number; cancelled: number; total: number; cash: number; upi: number; card: number }
export type PosShiftRow = PosShift & { sums?: ShiftSums }
export async function getPosShifts(from: string, to: string): Promise<PosShiftRow[]> {
  return (await call('/api/pos/shifts?' + new URLSearchParams({ from, to }).toString())).json() as Promise<PosShiftRow[]>
}
/** Money in paise. */
export type PosDay = {
  branch: string; date: string; source: string; bills: number; cancelled: number
  taxable: number; container?: number; tax: number; roundOff: number; total: number; cash: number; upi: number; card: number // container: part of taxable (parcel charges)
  discount?: number // what discounts took off the taxable value
  swiggy?: number; zomato?: number; rapido?: number // app orders: bill totals the app owes us
}
export async function getPosSummary(from: string, to: string): Promise<PosDay[]> {
  return (await call('/api/pos/summary?' + new URLSearchParams({ from, to }).toString())).json() as Promise<PosDay[]>
}
/** One menu item's sales at an outlet through one order source (value as priced, paise). */
export type PosItemSale = { branch: string; channel: string; id: string; name: string; qty: number; value: number }
export async function getPosItems(from: string, to: string): Promise<PosItemSale[]> {
  return (await call('/api/pos/items?' + new URLSearchParams({ from, to }).toString())).json() as Promise<PosItemSale[]>
}
export type PosGstr1 = {
  rates: { rate: number; channel: string; bills: number; taxable: number; tax: number; total: number }[]
  series: { branch: string; series: string; first: string; last: string; issued: number; cancelled: number }[]
}
export async function getPosGstr1(from: string, to: string): Promise<PosGstr1> {
  return (await call('/api/pos/gstr1?' + new URLSearchParams({ from, to }).toString())).json() as Promise<PosGstr1>
}

/** Is the API reachable at all (no login needed)? */
export async function apiHealth(): Promise<boolean> {
  try { return (await fetch(BASE + '/api/health')).ok } catch { return false }
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob()
}

/** Where each ledger goes in the MIS Profit & Loss (ledgerKey -> heading). */
export async function getMisLayout(): Promise<{ map: Record<string, string>; at: string | null; by: string | null }> {
  return (await call('/api/settings/mis')).json() as Promise<{ map: Record<string, string>; at: string | null; by: string | null }>
}
export async function putMisLayout(map: Record<string, string>): Promise<{ map: Record<string, string> }> {
  return (await call('/api/settings/mis', sendJson('PUT', map))).json() as Promise<{ map: Record<string, string> }>
}

/** Centre Kitchen reorder levels (itemKey -> level). */
export type CkItemSetting = { reorder: number; unit: string }
export async function getCkSettings(): Promise<{ items: Record<string, CkItemSetting>; at: string | null; by: string | null }> {
  return (await call('/api/settings/ck')).json() as Promise<{ items: Record<string, CkItemSetting>; at: string | null; by: string | null }>
}
export async function putCkSettings(items: Record<string, CkItemSetting>): Promise<{ items: Record<string, CkItemSetting> }> {
  return (await call('/api/settings/ck', sendJson('PUT', items))).json() as Promise<{ items: Record<string, CkItemSetting> }>
}
