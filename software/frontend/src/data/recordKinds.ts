// Every kind of record the app keeps or logs, in plain words, for the Control Panel (activity, storage, data flow).
// Keep in step with backend/src/permissions.ts (READ_RULES) and the audit() calls in the Worker.

export type RecordKind = { one: string; many: string; where: string; page?: string }

export const RECORD_KINDS: Record<string, RecordKind> = {
  dayEntries: { one: 'Imprest Book day', many: 'Imprest Book days', where: 'Cloudflare D1', page: '/admin/accounting/sales-entry' },
  bills: { one: 'bill', many: 'Bills', where: 'Cloudflare D1', page: '/admin/accounting/bills' },
  ledgers: { one: 'ledger', many: 'Ledgers', where: 'Cloudflare D1', page: '/admin/accounting/tally' },
  manualVouchers: { one: 'voucher', many: 'Vouchers (expenses, cash, POS days, ODC …)', where: 'Cloudflare D1', page: '/admin/accounting/tally' },
  closingStock: { one: 'closing stock count', many: 'Closing stock counts', where: 'Cloudflare D1', page: '/admin/inventory/closing' },
  stockMoves: { one: 'kitchen goods in/out', many: 'Kitchen goods in/out', where: 'Cloudflare D1', page: '/admin/kitchen/centre' },
  indents: { one: 'indent', many: 'Indents', where: 'Cloudflare D1', page: '/admin/kitchen/indents' },
  paySplits: { one: 'UPI / card split', many: 'UPI / card splits', where: 'Cloudflare D1', page: '/admin/accounting/mobikwik' },
  mkPayouts: { one: 'Mobikwik payout', many: 'Mobikwik payouts', where: 'Cloudflare D1', page: '/admin/accounting/mobikwik' },
  voiceNotes: { one: 'Misk voice message', many: 'Misk voice messages', where: 'Cloudflare D1 (audio in R2)', page: '/admin/misk' },
  settlements: { one: 'partner statement', many: 'Swiggy / Zomato / Rapido / Mobikwik statements', where: 'Cloudflare D1', page: '/admin/accounting/swiggy' },
  company: { one: 'company setting', many: 'Company settings', where: 'Cloudflare D1', page: '/admin/accounting/tally' },
  bankRecos: { one: 'bank reconciliation', many: 'Bank reconciliations', where: 'Cloudflare D1', page: '/admin/accounting/tally' },
  bankLines: { one: 'bank statement line', many: 'Bank statement lines', where: 'Cloudflare D1', page: '/admin/accounting/tally' },
  bankOpening: { one: 'bank opening item', many: 'Bank opening items', where: 'Cloudflare D1', page: '/admin/accounting/tally' },
  bankMatches: { one: 'bank match', many: 'Bank matches', where: 'Cloudflare D1', page: '/admin/accounting/tally' },
  uploads: { one: 'uploaded document', many: 'Uploaded documents', where: 'Cloudflare D1 (files in R2)', page: '/admin/accounting/documents' },
  partnerTerms: { one: 'partner terms', many: 'Partner commission terms', where: 'Cloudflare D1', page: '/admin/accounting/aggregator' },
  aggregatorOutlets: { one: 'aggregator outlet ID', many: 'Aggregator outlet IDs', where: 'Cloudflare D1', page: '/admin/accounting/aggregator' },
  posRecipes: { one: 'POS recipe', many: 'POS recipes (food cost)', where: 'Cloudflare D1', page: '/admin/pos/food-cost' },
  outletInfo: { one: 'outlet detail', many: 'Outlet details and switches', where: 'Cloudflare D1', page: '/control/branches' },
  controlSettings: { one: 'Control Panel setting', many: 'Control Panel settings', where: 'Cloudflare D1', page: '/control/restaurants' },
  payrollRules: { one: 'deduction rule', many: 'Deduction rules', where: 'Cloudflare D1', page: '/control/deductions' },
  employees: { one: 'staff member', many: 'Staff', where: 'Cloudflare D1', page: '/control/salary' },
  payrolls: { one: 'monthly payroll', many: 'Monthly payrolls', where: 'Cloudflare D1', page: '/control/salary' },
  purchaseOrders: { one: 'purchase order', many: 'Purchase orders', where: 'Cloudflare D1', page: '/admin/kitchen/purchase-orders' },
  // Not documents, but logged by the Worker
  posBill: { one: 'POS bill', many: 'POS bills', where: 'Cloudflare D1 (pos_bills)', page: '/admin/pos' },
  posDevice: { one: 'billing device', many: 'Billing devices', where: 'Cloudflare D1', page: '/admin/pos/setup' },
  file: { one: 'file', many: 'Files', where: 'Cloudflare R2', page: '/admin/accounting/documents' },
  files: { one: 'file', many: 'Files', where: 'Cloudflare R2', page: '/admin/accounting/documents' },
  bill: { one: 'handwritten bill', many: 'Handwritten bills', where: 'Sarvam AI', page: '/admin/accounting/bills' },
  statement: { one: 'statement', many: 'Statements', where: 'Sarvam AI', page: '/admin/accounting/swiggy' },
  login: { one: 'login', many: 'Logins', where: 'Supabase Auth' },
  users: { one: 'login', many: 'Logins', where: 'Supabase Auth' },
  settings: { one: 'setting', many: 'Settings', where: 'Cloudflare D1' },
  permissions: { one: 'permissions', many: 'Permissions', where: 'Cloudflare D1' },
  system: { one: 'dashboard switch', many: 'Dashboard switch', where: 'Cloudflare D1' },
}

export const kindOne = (k: string) => RECORD_KINDS[k]?.one ?? k
export const kindMany = (k: string) => RECORD_KINDS[k]?.many ?? k

/** Audit actions in plain words (past tense). */
export const ACTION_WORDS: Record<string, string> = {
  save: 'saved', delete: 'deleted', upload: 'uploaded', 'sarvam-read': 'read a handwritten bill', 'import-sheet': 'imported a sheet of',
  'login-create': 'created', 'login-change': 'changed', permissions: 'changed', 'outlet-access': 'changed outlet access in',
  'ck-settings': 'changed Central Kitchen', 'mis-layout': 'changed the MIS layout in', 'pos-setup': 'changed the POS menu or',
  'pos-device': 'set up a', 'pos-cancel': 'cancelled a', 'turn-off': 'turned off the', 'turn-on': 'turned on the',
}
