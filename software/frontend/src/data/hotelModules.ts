// The parts of PRISIM a hotel can have switched on, chosen by the PRISIM team in the Control Panel.
// frontend/src/data/hotelModules.ts and backend/src/hotelModules.ts are the same file: change both together
// (npm test in software/backend fails if they differ).
// Each one covers some of the app's permission modules (data/mock.ts MODULES): when a hotel doesn't have it,
// those screens are hidden for everyone in that hotel, whatever their role.

export type HotelModuleId = 'accounting' | 'sales' | 'expenses' | 'purchases' | 'billreading' | 'kitchen' | 'aggregators' | 'payroll' | 'pos' | 'gst'

export const HOTEL_MODULES: { id: HotelModuleId; name: string; desc: string; always?: boolean; covers: string[] }[] = [
  { id: 'accounting', name: 'Accounting', desc: 'Ledgers, vouchers, Day Book, cash book, Profit & Loss', always: true, covers: ['dashboard', 'accounts', 'users', 'settings'] },
  { id: 'sales', name: 'Sales', desc: 'Daily sales by outlet, sales entry, counter cash / UPI / card', covers: ['sales'] },
  { id: 'expenses', name: 'Expenses', desc: 'Petty cash and day-to-day spending', covers: ['expenses'] },
  { id: 'purchases', name: 'Purchases & vendors', desc: 'Purchase bills, vendors, what is still owed, purchase orders', covers: ['purchase'] },
  { id: 'billreading', name: 'Bill reading', desc: 'Upload a bill photo or PDF and have it read automatically', covers: ['ocr'] },
  { id: 'kitchen', name: 'Central kitchen', desc: 'Indents from outlets, kitchen stock, goods in and out', covers: ['indent'] },
  { id: 'aggregators', name: 'Swiggy / Zomato / Rapido', desc: 'Online order sales, commissions, payouts and reconciliation', covers: [] },
  { id: 'payroll', name: 'Salary & deductions', desc: 'Monthly salaries, PF, ESI and other deductions', covers: ['salary', 'deductions'] },
  { id: 'pos', name: 'POS billing', desc: 'Billing counters at the outlets, working offline too', covers: [] },
  { id: 'gst', name: 'GST returns', desc: 'GSTR-1 from POS bills, GST on containers and catering', covers: [] },
]

export const ALL_HOTEL_MODULES: HotelModuleId[] = HOTEL_MODULES.map((m) => m.id)

/** A module list as saved for a hotel: known ids only, in the usual order, with the always-on ones included. */
export function cleanHotelModules(v: unknown): HotelModuleId[] | null {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) return null
  return HOTEL_MODULES.filter((m) => m.always || v.includes(m.id)).map((m) => m.id)
}
