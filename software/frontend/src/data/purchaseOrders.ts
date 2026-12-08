import { cloudStore } from './cloudStore'
import { OWN_OUTLET, type RoleId } from './mock'
import type { PurchaseRules } from './controlData'

// Purchase orders, saved in the database (record kind purchaseOrders), kept under the location that raised them.
//   draft → pending (submitted for approval) → approved → sent (to the vendor) → received → billed
//   draft / pending / approved / sent can be cancelled; an approved PO can be reopened to draft by an approver.
// Who may approve depends on the amount and the limits set in Control Panel → Purchases & Vendors.
// The server checks the same rules (software/backend/src/permissions.ts, poChangeRefused).

export type PoStatus = 'draft' | 'pending' | 'approved' | 'sent' | 'received' | 'billed' | 'cancelled'
export type PoLine = { item: string; qty: number; unit: string; rate: number }
export type PoStep = { status: PoStatus; by: string; at: string; note?: string }
export type PurchaseOrder = {
  id: string
  branch: string // the location that raised it (CK or an outlet)
  date: string // raised on
  vendor: string
  indent: string // linked indent id, or ''
  lines: PoLine[]
  basket: number // basket expense: transport, loading (₹)
  status: PoStatus
  history: PoStep[]
  billId?: string // the bill made from it, once received
  note?: string
  createdBy: string; createdAt: string
}

const store = cloudStore<PurchaseOrder>('prisim.purchaseOrders', { kind: 'purchaseOrders', idOf: (p) => p.id })
export const usePurchaseOrders = store.use
export const purchaseOrdersNow = () => store.get()
export const savePurchaseOrder = (p: PurchaseOrder) => store.set([...store.get().filter((x) => x.id !== p.id), p])
export const deletePurchaseOrder = (id: string) => store.set(store.get().filter((x) => x.id !== id))

const r2 = (n: number) => Math.round(n * 100) / 100
export const poItemCost = (p: Pick<PurchaseOrder, 'lines'>) => r2(p.lines.reduce((s, l) => s + (l.qty || 0) * (l.rate || 0), 0))
export const poTotal = (p: Pick<PurchaseOrder, 'lines' | 'basket'>) => r2(poItemCost(p) + (p.basket || 0))
export const isOpen = (p: PurchaseOrder) => p.status !== 'billed' && p.status !== 'cancelled'

export const STATUS_WORDS: Record<PoStatus, string> = {
  draft: 'Draft', pending: 'Waiting for approval', approved: 'Approved', sent: 'Sent to vendor', received: 'Goods received', billed: 'Bill made', cancelled: 'Cancelled',
}

/** Who has to approve a PO of this amount. */
export function approverFor(total: number, rules: PurchaseRules): 'manager' | 'accountant' | 'admin' {
  if (total <= rules.managerLimit) return 'manager'
  if (total <= rules.accountantLimit) return 'accountant'
  return 'admin'
}
export const APPROVER_WORDS = { manager: 'a Manager, Accountant or Admin', accountant: 'an Accountant or Admin', admin: 'an Admin' } as const

/** May this role approve a PO of this amount? (Same rule as the server.) */
export function mayApprove(role: RoleId, total: number, rules: PurchaseRules): boolean {
  if (role === 'admin') return true
  if (role === 'accountant') return total <= rules.accountantLimit
  if (role === 'manager') return total <= rules.managerLimit
  return false
}

/** The next PO number. An outlet can't see the others' orders, so each has its own series (PO-B1-1001). */
export function nextPoId(): string {
  const prefix = OWN_OUTLET ? `PO-${OWN_OUTLET}-` : 'PO-'
  const mine = store.get().map((p) => p.id).filter((id) => id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length)))
  return prefix + (Math.max(1000, ...mine.map((id) => Number(id.slice(prefix.length)))) + 1)
}

/** Move a PO to a new step, recording who and when. */
export const step = (p: PurchaseOrder, status: PoStatus, by: string, note?: string): PurchaseOrder =>
  ({ ...p, status, history: [...p.history, { status, by, at: new Date().toISOString(), ...(note ? { note } : {}) }] })
