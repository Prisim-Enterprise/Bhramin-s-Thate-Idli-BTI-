// The parts of PRISIM a hotel can have switched on, chosen by the PRISIM team in the Control Panel.
// frontend/src/data/hotelModules.ts and backend/src/hotelModules.ts are the same file: change both together
// (npm test in software/backend fails if they differ).
// Each one covers some of the app's permission modules (data/mock.ts MODULES) and/or some app pages (paths):
// when a hotel doesn't have it, those screens are hidden for everyone in that hotel, whatever their role,
// and the server refuses the matching records (backend core.ts rightsOf, and the POS API).

export type HotelModuleId = 'accounting' | 'sales' | 'expenses' | 'purchases' | 'billreading' | 'kitchen' | 'aggregators' | 'payroll' | 'pos' | 'gst'

export const HOTEL_MODULES: { id: HotelModuleId; name: string; desc: string; always?: boolean; covers: string[]; paths?: string[] }[] = [
  { id: 'accounting', name: 'Accounting', desc: 'Ledgers, vouchers, Day Book, cash book, Profit & Loss', always: true, covers: ['dashboard', 'accounts', 'users', 'settings'] },
  { id: 'sales', name: 'Sales', desc: 'Daily sales by outlet, sales entry, counter cash / UPI / card', covers: ['sales'] },
  { id: 'expenses', name: 'Expenses', desc: 'Petty cash and day-to-day spending', covers: ['expenses'] },
  { id: 'purchases', name: 'Purchases & vendors', desc: 'Purchase bills, vendors, what is still owed, purchase orders', covers: ['purchase'] },
  { id: 'billreading', name: 'Bill reading', desc: 'Upload a bill photo or PDF and have it read automatically', covers: ['ocr'] },
  { id: 'kitchen', name: 'Central kitchen', desc: 'Indents from outlets, kitchen stock, goods in and out', covers: ['indent'] },
  { id: 'aggregators', name: 'Swiggy / Zomato / Rapido', desc: 'Online order sales, commissions, payouts and reconciliation', covers: [],
    paths: ['/admin/accounting/swiggy', '/admin/accounting/zomato', '/admin/accounting/rapido', '/admin/accounting/reconcile', '/admin/accounting/weekly-statement', '/admin/accounting/aggregator', '/admin/online-orders', '/admin/store-actions'] },
  { id: 'payroll', name: 'Salary & deductions', desc: 'Monthly salaries, PF, ESI and other deductions', covers: ['salary', 'deductions'] },
  { id: 'pos', name: 'POS billing', desc: 'Billing counters at the outlets, working offline too', covers: [], paths: ['/admin/pos', '/admin/live-orders'] },
  { id: 'gst', name: 'GST returns', desc: 'GSTR-1 from POS bills, GST on parcel containers', covers: [], paths: ['/admin/pos/gstr1', '/admin/accounting/containers'] },
]

export const ALL_HOTEL_MODULES: HotelModuleId[] = HOTEL_MODULES.map((m) => m.id)

/** A module list as saved for a hotel: known ids only, in the usual order, with the always-on ones included. */
export function cleanHotelModules(v: unknown): HotelModuleId[] | null {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) return null
  return HOTEL_MODULES.filter((m) => m.always || v.includes(m.id)).map((m) => m.id)
}

/** Does a hotel with these modules (null: from before modules were chosen, so all of them) have this permission module? */
export function hotelHasPermission(modules: readonly string[] | null | undefined, permissionModule: string): boolean {
  if (!modules) return true
  const owner = HOTEL_MODULES.find((m) => m.covers.includes(permissionModule))
  return !owner || !!owner.always || modules.includes(owner.id)
}

/** Can a hotel with these modules open this app page? The most specific path wins (/admin/pos/gstr1 is GST, not POS). */
export function hotelHasPath(modules: readonly string[] | null | undefined, path: string): boolean {
  if (!modules) return true
  let best: { id: HotelModuleId; always?: boolean; len: number } | null = null
  for (const m of HOTEL_MODULES) {
    for (const p of m.paths ?? []) {
      if ((path === p || path.startsWith(p + '/') || path.startsWith(p + '?')) && (!best || p.length > best.len)) best = { id: m.id, always: m.always, len: p.length }
    }
  }
  return !best || !!best.always || modules.includes(best.id)
}
