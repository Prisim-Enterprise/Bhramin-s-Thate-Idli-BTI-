import { useMemo } from 'react'
import { cloudStore } from './cloudStore'
import { ALL_BRANCHES, DEFAULT_DEDUCTIONS, RESTAURANTS, type DeductionRules, type IntegrationId, type RoleId } from './mock'

// Control Panel data kept in the database (Cloudflare D1, "docs" table), shared by every admin and both apps:
//   outletInfo      one record per location: details, bill-reading switch, integration switches and IDs
//   controlSettings company-wide settings: restaurants, purchase rules, company connections, AI switches
//   payrollRules    the salary deduction rules (PF, ESI, PT, TDS, meals)
//   employees       the staff list with salary structure and any advance to recover
//   payrolls        each month's payroll once approved / paid (figures kept as they were approved)
// The server decides who may read or change each kind (software/backend/src/permissions.ts).

const nowIso = () => new Date().toISOString()

/* ---------- Outlets ---------- */
export type OutletIntegration = { on: boolean; ref?: string }
export type OutletInfo = {
  id: string // branch id (CK, B1 …)
  branch: string // same as id: lets an outlet login read its own record
  city: string; manager: string; address: string; area: string; pincode: string; phone: string; hours: string
  ocr: boolean // bill reading (OCR) switched on for this location
  integrations: Partial<Record<IntegrationId, OutletIntegration>>
  updatedBy: string; updatedAt: string
}
const outletStore = cloudStore<OutletInfo>('prisim.outletInfo', { kind: 'outletInfo', idOf: (o) => o.id })

/** What a location shows until someone saves its details. */
export function outletDefault(id: string): OutletInfo {
  const b = ALL_BRANCHES.find((x) => x.id === id)
  return { id, branch: id, city: b?.city ?? 'Bengaluru', manager: '', address: '', area: b?.name ?? '', pincode: '', phone: '', hours: '', ocr: b?.ocr ?? true, integrations: {}, updatedBy: '', updatedAt: '' }
}
/** Every location's details: the saved record, or the defaults. */
export function useOutletInfo(): Record<string, OutletInfo> {
  const saved = outletStore.use()
  return Object.fromEntries(ALL_BRANCHES.map((b) => [b.id, { ...outletDefault(b.id), ...saved.find((s) => s.id === b.id) }]))
}
export function saveOutletInfo(o: OutletInfo, by: string): boolean {
  const next = { ...o, branch: o.id, updatedBy: by, updatedAt: nowIso() }
  return outletStore.set([...outletStore.get().filter((x) => x.id !== o.id), next])
}

/* ---------- Company-wide settings ---------- */
export type Restaurant = { id: string; name: string; gstin: string }
export type PurchaseRules = { managerLimit: number; accountantLimit: number; basketPct: number; requireIndent: boolean }
export type Switch = { id: string; on: boolean }
type Setting =
  | { id: 'restaurants'; list: Restaurant[] }
  | { id: 'purchase-rules'; rules: PurchaseRules }
  | { id: 'company-integrations'; list: Switch[] }
  | { id: 'connections'; list: Switch[] }
  | { id: 'ai-models'; list: Switch[] }
type Saved = Setting & { updatedBy: string; updatedAt: string }
const settingStore = cloudStore<Saved>('prisim.controlSettings', { kind: 'controlSettings', idOf: (s) => s.id })

export const DEFAULT_PURCHASE_RULES: PurchaseRules = { managerLimit: 10000, accountantLimit: 50000, basketPct: 3, requireIndent: true }
const DEFAULTS: { [K in Setting['id']]: Extract<Setting, { id: K }> } = {
  // Read when asked: the restaurant takes the name of the hotel signed in (data/hotel.ts).
  get restaurants() { return { id: 'restaurants' as const, list: RESTAURANTS.map((r) => ({ id: r.id, name: r.name, gstin: r.gstin })) } },
  'purchase-rules': { id: 'purchase-rules', rules: DEFAULT_PURCHASE_RULES },
  'company-integrations': { id: 'company-integrations', list: [] },
  connections: { id: 'connections', list: [] },
  'ai-models': { id: 'ai-models', list: [] },
}
export function useSetting<K extends Setting['id']>(id: K): Extract<Setting, { id: K }> & { updatedBy?: string; updatedAt?: string } {
  const saved = settingStore.use().find((s) => s.id === id)
  return (saved ?? DEFAULTS[id]) as unknown as Extract<Setting, { id: K }> & { updatedBy?: string; updatedAt?: string }
}
export function saveSetting(s: Setting, by: string): boolean {
  return settingStore.set([...settingStore.get().filter((x) => x.id !== s.id), { ...s, updatedBy: by, updatedAt: nowIso() } as Saved])
}
/** On/off of one switch in a saved list (off when never saved). */
export const isOn = (list: Switch[], id: string) => !!list.find((x) => x.id === id)?.on
export const flip = (list: Switch[], id: string): Switch[] =>
  list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? { ...x, on: !x.on } : x)) : [...list, { id, on: true }]

/* ---------- Payroll ---------- */
type RulesDoc = DeductionRules & { id: 'deductions'; updatedBy: string; updatedAt: string }
const rulesStore = cloudStore<RulesDoc>('prisim.payrollRules', { kind: 'payrollRules', idOf: (r) => r.id })
const rulesOf = (r: RulesDoc): DeductionRules => ({ pfPct: r.pfPct, pfCap: r.pfCap, esiPct: r.esiPct, esiLimit: r.esiLimit, ptAmount: r.ptAmount, tdsPct: r.tdsPct, mealPerDay: r.mealPerDay })
/** The same object until the rules change, so screens can compare against it. */
export function useDeductionRules(): DeductionRules {
  const r = rulesStore.use()[0]
  return useMemo(() => (r ? rulesOf(r) : DEFAULT_DEDUCTIONS), [r])
}
export const saveDeductionRules = (r: DeductionRules, by: string) => rulesStore.set([{ ...r, id: 'deductions', updatedBy: by, updatedAt: nowIso() }])

export type Staff = {
  id: string; name: string; role: RoleId; branch: string
  basic: number; hra: number; allow: number // monthly, ₹
  advance: number // salary advance to recover from the next payroll, ₹
  active: boolean
  addedBy: string; addedAt: string; updatedBy?: string; updatedAt?: string
}
const staffStore = cloudStore<Staff>('prisim.employees', { kind: 'employees', idOf: (s) => s.id })
export const useStaff = staffStore.use
export function saveStaff(s: Staff, by: string): boolean {
  const now = nowIso()
  const exists = staffStore.get().some((x) => x.id === s.id)
  const next = exists ? { ...s, updatedBy: by, updatedAt: now } : { ...s, addedBy: by, addedAt: now }
  return staffStore.set([...staffStore.get().filter((x) => x.id !== s.id), next])
}
export const newStaffId = () => 'EMP-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase()

export type PayLine = { staff: string; name: string; branch: string; gross: number; pf: number; esi: number; pt: number; tds: number; meal: number; advance: number; net: number }
export type Payroll = {
  id: string // the month, yyyy-mm
  date: string // first day of the month
  status: 'approved' | 'paid'
  lines: PayLine[] // the figures as approved
  rules: DeductionRules
  approvedBy: string; approvedAt: string
  paidBy?: string; paidAt?: string
}
const payrollStore = cloudStore<Payroll>('prisim.payrolls', { kind: 'payrolls', idOf: (p) => p.id })
export const usePayrolls = payrollStore.use
export const savePayroll = (p: Payroll) => payrollStore.set([...payrollStore.get().filter((x) => x.id !== p.id), p])
export const deletePayroll = (id: string) => payrollStore.set(payrollStore.get().filter((x) => x.id !== id))

/** This month's pay lines from the staff list, before approval. */
export function draftPayLines(staff: Staff[], r: DeductionRules): PayLine[] {
  return staff.filter((s) => s.active && s.basic + s.hra + s.allow > 0).map((s) => {
    const p = payOf(s, r)
    return { staff: s.id, name: s.name, branch: s.branch, gross: p.gross, pf: p.pf, esi: p.esi, pt: p.pt, tds: p.tds, meal: p.meal, advance: p.advance, net: p.net }
  })
}
/** Approve a month: the figures are kept as approved from now on. Used by the app and the Control Panel. */
export function approvePayroll(month: string, staff: Staff[], r: DeductionRules, by: string): boolean {
  const lines = draftPayLines(staff, r)
  if (!lines.length) return false
  return savePayroll({ id: month, date: month + '-01', status: 'approved', lines, rules: r, approvedBy: by, approvedAt: nowIso() })
}
/** Mark an approved month paid and clear the advances it recovered from each person. */
export function markPayrollPaid(p: Payroll, staff: Staff[], by: string): boolean {
  if (p.status !== 'approved') return false
  const ok = savePayroll({ ...p, status: 'paid', paidBy: by, paidAt: nowIso() })
  if (ok) for (const l of p.lines) {
    const s = staff.find((x) => x.id === l.staff)
    if (s && l.advance > 0) saveStaff({ ...s, advance: Math.max(0, s.advance - l.advance) }, by)
  }
  return ok
}

/** One person's pay for a month under the rules. */
export function payOf(s: Pick<Staff, 'basic' | 'hra' | 'allow' | 'advance'>, r: DeductionRules, days = 26) {
  const gross = s.basic + s.hra + s.allow
  const pf = Math.round(Math.min(s.basic, r.pfCap) * (r.pfPct / 100))
  const esi = gross <= r.esiLimit ? Math.ceil(gross * (r.esiPct / 100)) : 0
  const pt = gross > 15000 ? r.ptAmount : 0
  const tds = Math.round(gross * (r.tdsPct / 100))
  const meal = r.mealPerDay * days
  const advance = Math.min(s.advance || 0, Math.max(0, gross - pf - esi - pt - tds - meal))
  const deductions = pf + esi + pt + tds + meal + advance
  return { gross, pf, esi, pt, tds, meal, advance, deductions, net: gross - deductions }
}
