// Roles and the default permission matrix. Keep in step with frontend/src/data/mock.ts.
// An admin can change the matrix in the Control Panel; it is then stored in the settings table.

export type Role = 'admin' | 'accountant' | 'kitchen' | 'cashier' | 'manager' | 'auditor'
export const ROLES: Role[] = ['admin', 'accountant', 'kitchen', 'cashier', 'manager', 'auditor']

export const MODULES = ['dashboard', 'sales', 'expenses', 'ocr', 'accounts', 'purchase', 'indent', 'deductions', 'salary', 'users', 'settings'] as const
export type ModuleId = (typeof MODULES)[number]
export const ACTIONS = ['view', 'create', 'edit', 'approve', 'delete'] as const
export type Action = (typeof ACTIONS)[number]
export type Matrix = Record<Role, Record<ModuleId, Action[]>>

const all: Action[] = [...ACTIONS]
const ro: Action[] = ['view']
const fill = (v: Action[]) => Object.fromEntries(MODULES.map((m) => [m, [...v]])) as Record<ModuleId, Action[]>

export const DEFAULT_MATRIX: Matrix = {
  admin: fill(all),
  auditor: fill(ro),
  accountant: {
    ...fill([]),
    dashboard: ro, sales: ro, expenses: ['view', 'create', 'edit'], ocr: ['view', 'create', 'edit', 'approve'],
    accounts: ['view', 'create', 'edit', 'approve'], purchase: ['view', 'approve'], deductions: ['view', 'create', 'edit'],
    salary: ['view', 'create', 'edit'],
  },
  kitchen: {
    ...fill([]),
    dashboard: ro, ocr: ['view', 'create'], purchase: ['view', 'create', 'edit'], indent: ['view', 'create', 'edit', 'approve'],
  },
  cashier: { ...fill([]), dashboard: ro, sales: ['view', 'create'], expenses: ['view', 'create'] },
  manager: {
    ...fill([]),
    dashboard: ro, sales: ['view', 'create', 'edit'], expenses: ['view', 'create', 'approve'], ocr: ro,
    purchase: ['view', 'create'], indent: ['view', 'create'], salary: ro,
  },
}

/** A matrix sent by the Control Panel, cleaned up. Admin always keeps full access. */
export function cleanMatrix(input: unknown): Matrix | null {
  if (!input || typeof input !== 'object') return null
  const src = input as Record<string, Record<string, unknown>>
  const out = {} as Matrix
  for (const r of ROLES) {
    out[r] = {} as Record<ModuleId, Action[]>
    for (const m of MODULES) {
      const v = src[r]?.[m]
      const list = Array.isArray(v) ? (v.filter((a) => (ACTIONS as readonly string[]).includes(a as string)) as Action[]) : []
      // Anything beyond view needs view.
      out[r][m] = list.length && !list.includes('view') ? ['view', ...list] : [...new Set(list)]
    }
  }
  out.admin = fill(all)
  return out
}

/* ---------- Central Kitchen and outlets ---------- */
// Central Kitchen (CK; older logins say HO, Head Office) works across every outlet, and Admin, the main account,
// exists only there. An outlet login works in its own outlet only, with its role's permissions narrowed by what
// the Central Kitchen assigned to that outlet. Keep in step with frontend/src/data/access.ts.

/** The one outlet a login works in, or null for the Central Kitchen (every outlet). */
export const outletOf = (branch: string | null | undefined): string | null => (!branch || branch === 'CK' || branch === 'HO' ? null : branch)

/** An outlet can't hold the main account: an Admin login tied to an outlet works as its Manager. */
export const effectiveRole = (role: Role, branch: string): Role => (role === 'admin' && outletOf(branch) ? 'manager' : role)

/** Logins, roles and Control Panel settings never open at an outlet. */
export const CENTRAL_MODULES: readonly ModuleId[] = ['users', 'settings']

/** Per outlet and module: 'none' = hidden, 'view' = look only. Anything not listed follows the login's role. */
export type OutletAccess = Record<string, Partial<Record<ModuleId, 'none' | 'view'>>>

export function cleanOutletAccess(input: unknown): OutletAccess | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const out: OutletAccess = {}
  for (const [branch, mods] of Object.entries(input as Record<string, unknown>).slice(0, 200)) {
    if (!/^[A-Z0-9]{1,6}$/.test(branch) || !outletOf(branch) || !mods || typeof mods !== 'object') continue
    const row: OutletAccess[string] = {}
    for (const m of MODULES) {
      const v = (mods as Record<string, unknown>)[m]
      if (!CENTRAL_MODULES.includes(m) && (v === 'none' || v === 'view')) row[m] = v
    }
    if (Object.keys(row).length) out[branch] = row
  }
  return out
}

export type Rights = Record<ModuleId, Action[]>

/** Who sees the day's takings: managers (can cancel bills) and anyone with the books. Cashiers count their cash blind
 *  at the end of a shift, so they never get sales totals. Keep in step with seesTakings in frontend/src/data/access.ts. */
export const seesTakings = (rights: Rights) => rights.sales.includes('edit') || rights.accounts.includes('view')

/** What a login may really do: its role, narrowed by its outlet. An outlet's setting can only take away, never add. */
export function rightsFor(matrix: Matrix, access: OutletAccess, role: Role, branch: string): Rights {
  const outlet = outletOf(branch)
  const row = matrix[effectiveRole(role, branch)]
  return Object.fromEntries(MODULES.map((m) => {
    const acts = row?.[m] ?? []
    if (!outlet) return [m, acts]
    const limit = CENTRAL_MODULES.includes(m) ? 'none' : access[outlet]?.[m]
    return [m, limit === 'none' ? [] : limit === 'view' ? acts.filter((a) => a === 'view') : acts]
  })) as Rights
}

// Which modules let a login read each kind of record (view on any of them). Whoever may write a kind may read it too.
// A kind lists every module whose screens are worked out from it.
export const READ_RULES: Record<string, ModuleId[]> = {
  dayEntries: ['sales', 'expenses', 'accounts', 'purchase', 'deductions', 'salary'],
  bills: ['ocr', 'purchase', 'accounts', 'indent', 'expenses'],
  ledgers: ['accounts', 'expenses', 'ocr', 'purchase', 'sales', 'deductions', 'salary', 'indent'],
  manualVouchers: ['accounts', 'expenses', 'ocr', 'purchase', 'sales', 'deductions', 'salary', 'indent'],
  closingStock: ['indent', 'purchase'],
  stockMoves: ['indent', 'purchase'],
  indents: ['indent', 'purchase'],
  paySplits: ['sales', 'accounts'],
  mkPayouts: ['sales', 'accounts'],
  voiceNotes: ['expenses', 'sales', 'accounts'],
  settlements: ['accounts'],
  company: ['accounts'],
  bankRecos: ['accounts'],
  bankLines: ['accounts'],
  uploads: ['accounts'],
  bankOpening: ['accounts'],
  partnerTerms: ['accounts', 'settings'],
  bankMatches: ['accounts'],
  aggregatorOutlets: ['accounts'],
  posRecipes: ['sales', 'indent', 'purchase', 'accounts', 'settings'],
  // Control Panel data. Outlet details and switches are read across the app (bill reading, online orders, the outlet list).
  outletInfo: ['dashboard', 'settings', 'sales', 'ocr', 'accounts', 'purchase', 'indent', 'expenses'],
  controlSettings: ['dashboard', 'settings', 'purchase', 'accounts'],
  payrollRules: ['salary', 'deductions', 'accounts'],
  employees: ['salary', 'deductions', 'accounts'],
  payrolls: ['salary', 'deductions', 'accounts'],
  purchaseOrders: ['purchase', 'indent', 'accounts'],
}

// Records without an outlet are the company's own (its bank statements, reconciliations) and stay with the
// Central Kitchen. Outlets get only these: ledger names (needed to enter anything) and the company's name.
export const OUTLET_READS_SHARED: readonly string[] = ['ledgers', 'company']
/** Outlets may also add to the shared ledger list, e.g. a new vendor when a bill is posted. */
export const OUTLET_WRITES_SHARED: readonly string[] = ['ledgers']

// Which Control Panel modules decide who may change each kind of record.
// write = create or edit on any of them; remove = delete or edit.
export const KIND_RULES: Record<string, { write: [ModuleId, Action[]][]; remove: [ModuleId, Action[]][] }> = {
  dayEntries: { write: [['accounts', ['create', 'edit']], ['sales', ['create', 'edit']]], remove: [['accounts', ['delete', 'edit']]] },
  bills: { write: [['ocr', ['create', 'edit']]], remove: [['ocr', ['delete', 'edit']]] },
  // Posting a checked bill writes a voucher (and a vendor ledger), so bill approvers may too.
  ledgers: { write: [['accounts', ['create', 'edit', 'approve']], ['ocr', ['approve']]], remove: [['accounts', ['delete', 'edit']]] },
  // Branch managers report petty expenses as journals (Expenses: create); a login tied to one branch stays limited to it.
  // Approving a partner's weekly statement posts (or, when an approval is taken back, removes) its Journal: accounts approvers too.
  manualVouchers: { write: [['accounts', ['create', 'edit', 'approve']], ['ocr', ['approve']], ['expenses', ['create', 'edit']]], remove: [['accounts', ['delete', 'edit', 'approve']], ['ocr', ['approve']], ['expenses', ['edit']]] },
  // Closing stock counted at outlets (Inventory → Closing Stock Tracker).
  closingStock: { write: [['indent', ['create', 'edit']], ['purchase', ['create', 'edit']]], remove: [['indent', ['delete', 'edit']]] },
  // Centre Kitchen: goods received and goods issued to outlets (kept under branch CK).
  stockMoves: { write: [['indent', ['approve', 'edit']]], remove: [['indent', ['delete', 'edit']]] },
  // Requests from outlets to the Centre Kitchen (kept under the asking outlet's branch).
  indents: { write: [['indent', ['create', 'edit', 'approve']]], remove: [['indent', ['delete', 'edit']]] },
  // Mobikwik: UPI / card split of each day's Mobikwik takings (kept under the outlet's branch).
  paySplits: { write: [['accounts', ['create', 'edit']], ['sales', ['edit']]], remove: [['accounts', ['delete', 'edit']]] },
  // Mobikwik payouts from its Settlement Report (fees, UTR, matched bank credit); their charges post a Journal.
  mkPayouts: { write: [['accounts', ['create', 'edit']]], remove: [['accounts', ['delete', 'edit']]] },
  // Voice messages from an outlet (mainly about money spent): recorded at the counter, handled by accounts.
  voiceNotes: { write: [['expenses', ['create', 'edit']], ['sales', ['create', 'edit']], ['accounts', ['create', 'edit']]], remove: [['expenses', ['delete', 'edit']], ['accounts', ['delete', 'edit']]] },
  // Weekly partner statements (Swiggy, Zomato, Rapido, Mobikwik): deductions approved, receipts matched.
  settlements: { write: [['accounts', ['create', 'edit', 'approve']]], remove: [['accounts', ['delete', 'edit']]] },
  // The company master (Gateway of Tally → Company Creation / Alteration): one record.
  company: { write: [['accounts', ['create', 'edit']]], remove: [['accounts', ['delete']]] },
  // Bank reconciliation: bank dates on vouchers, and the bank statement lines uploaded to match against.
  bankRecos: { write: [['accounts', ['create', 'edit', 'approve']]], remove: [['accounts', ['edit', 'delete']]] },
  bankLines: { write: [['accounts', ['create', 'edit']]], remove: [['accounts', ['delete', 'edit']]] },
  // Uploaded originals (Imprest Books, Cash Books, bank statements, Mobikwik reports), listed on Accounting → Documents.
  uploads: { write: [['accounts', ['create', 'edit']], ['sales', ['edit']]], remove: [['accounts', ['delete', 'edit']]] },
  // Opening BRS: cheques and deposits from before the books started that the bank hadn't cleared.
  bankOpening: { write: [['accounts', ['create', 'edit']]], remove: [['accounts', ['delete', 'edit']]] },
  // Partner terms: commission agreed with Swiggy / Zomato / … and the approved advertisement budget (set by approvers).
  // Partner terms and Zomato calculation rules (versioned by date): admins only (Control Panel settings).
  partnerTerms: { write: [['settings', ['edit']]], remove: [['settings', ['edit', 'delete']]] },
  // Aggregator Reconciliation: bank credits matched to weekly statements (many to many), and restaurant ID → outlet.
  bankMatches: { write: [['accounts', ['edit', 'approve']]], remove: [['accounts', ['edit', 'approve']]] },
  aggregatorOutlets: { write: [['accounts', ['create', 'edit']]], remove: [['settings', ['edit']]] },
  // POS recipes: what goes into one plate of each menu item, for food cost and stock use (Central Kitchen admins and kitchen).
  posRecipes: { write: [['settings', ['edit']], ['indent', ['edit']]], remove: [['settings', ['edit']], ['indent', ['delete', 'edit']]] },
  // Control Panel: each location's details and switches, and company-wide settings (restaurants, purchase rules, connections).
  outletInfo: { write: [['settings', ['edit']]], remove: [['settings', ['edit', 'delete']]] },
  controlSettings: { write: [['settings', ['edit']]], remove: [['settings', ['edit', 'delete']]] },
  // Payroll: deduction rules, the staff list (kept under each person's branch) and each month's approved payroll.
  payrollRules: { write: [['deductions', ['edit']]], remove: [['deductions', ['edit', 'delete']]] },
  employees: { write: [['salary', ['create', 'edit']]], remove: [['salary', ['delete', 'edit']]] },
  payrolls: { write: [['salary', ['approve']]], remove: [['salary', ['approve']]] },
  // Purchase orders (kept under the location that raised them). Approving one also has to pass poChangeRefused.
  purchaseOrders: { write: [['purchase', ['create', 'edit', 'approve']]], remove: [['purchase', ['delete', 'edit']]] },
}

export type PoRules = { managerLimit: number; accountantLimit: number }
export const DEFAULT_PO_RULES: PoRules = { managerLimit: 10000, accountantLimit: 50000 }
const poTotal = (d: Record<string, unknown> | null) => {
  const lines = Array.isArray(d?.lines) ? (d!.lines as { qty?: number; rate?: number }[]) : []
  return Math.round((lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0) + (Number(d?.basket) || 0)) * 100) / 100
}
/** May this role approve a purchase order of this amount? (Same rule as the dashboard's mayApprove.) */
export function poMayApprove(role: string, total: number, rules: PoRules): boolean {
  if (role === 'admin') return true
  if (role === 'accountant') return total <= rules.accountantLimit
  if (role === 'manager') return total <= rules.managerLimit
  return false
}
const PO_NEXT: Record<string, string[]> = {
  draft: ['draft', 'pending', 'approved', 'cancelled'],
  pending: ['pending', 'draft', 'approved', 'cancelled'],
  approved: ['approved', 'sent', 'draft', 'cancelled'],
  sent: ['sent', 'received', 'cancelled'],
  received: ['received', 'billed'],
  billed: ['billed'],
  cancelled: ['cancelled'],
}
/**
 * A purchase order may move only one step along its path. Approving it (or reopening an approved one) needs a role
 * whose limit covers the amount. Once approved, its vendor, items and amounts are locked. Returns the reason, or null.
 * role: the login's role as it works (an Admin tied to an outlet works as its Manager).
 */
export function poChangeRefused(existing: Record<string, unknown> | null, incoming: Record<string, unknown>, role: string, rules: PoRules): string | null {
  const from = (existing?.status as string) ?? 'draft'
  const to = incoming.status as string
  if (!PO_NEXT[to]) return 'Unknown purchase order status.'
  if (!PO_NEXT[from]?.includes(to)) return `A purchase order can't go from ${from} to ${to}.`
  const MONEY = ['vendor', 'lines', 'basket', 'branch']
  const same = MONEY.every((k) => JSON.stringify(existing?.[k] ?? null) === JSON.stringify(incoming[k] ?? null))
  const locked = !['draft', 'pending'].includes(from)
  if (locked && to !== 'draft' && !same) return 'This purchase order is approved: its vendor, items and amounts are locked. Reopen it first.'
  if (to === 'approved' && from !== 'approved' && !poMayApprove(role, poTotal(incoming), rules)) return 'Your role cannot approve a purchase order of this amount.'
  if (to === 'draft' && locked && !poMayApprove(role, poTotal(existing), rules)) return 'Only someone who could approve it can reopen an approved purchase order.'
  return null
}

/**
 * A finalised weekly statement is locked. Changing it is allowed only when the money and approvals stay exactly as
 * finalised (e.g. a note), or when it is reopened: the finalised mark removed and a revision with a reason added,
 * by someone who may approve accounts. Returns the reason it is refused, or null.
 */
export function settlementChangeRefused(existing: Record<string, unknown> | null, incoming: Record<string, unknown>, canApprove: boolean): string | null {
  const fin = existing?.finalised as { at?: string } | null | undefined
  if (!fin) return null
  const LOCKED = ['gross', 'deductions', 'statementNet', 'commissionBase', 'zomato', 'adApprovals', 'received', 'branch', 'date', 'partner']
  const same = (k: string) => JSON.stringify(existing?.[k] ?? null) === JSON.stringify(incoming[k] ?? null)
  const stillFinal = (incoming.finalised as { at?: string } | null | undefined)?.at === fin.at
  if (stillFinal) return LOCKED.every(same) ? null : 'This week is finalised. Reopen it with a reason before changing its figures.'
  const before = Array.isArray(existing?.revisions) ? (existing!.revisions as unknown[]).length : 0
  const after = Array.isArray(incoming.revisions) ? (incoming.revisions as { reason?: string }[]) : []
  if (!canApprove) return 'Only someone who can approve accounts can reopen a finalised week.'
  if (after.length !== before + 1 || !(after[after.length - 1]?.reason ?? '').trim()) return 'Reopening a finalised week needs a reason (a new revision).'
  if (!LOCKED.every(same)) return 'Reopen the week first, then change it.'
  return null
}
// Uploading files (bills, receipts) and reading handwritten bills.
// Storing a file (bill photo, petty-expense slip, voice message, uploaded report): anyone who may make a record that
// carries one. Cashiers and managers attach slips to petty expenses and record voice messages, so they store files too.
export const FILE_RULE: [ModuleId, Action[]][] = [['ocr', ['create']], ['accounts', ['create']], ['expenses', ['create', 'edit']], ['sales', ['create', 'edit']]]
// Reading a bill with Sarvam (10 handwritten a day for the whole company): bill readers and accounts only.
export const READ_BILL_RULE: [ModuleId, Action[]][] = [['ocr', ['create']], ['accounts', ['create']]]

export function allowed(rights: Rights, rule: [ModuleId, Action[]][]): boolean {
  return rule.some(([m, acts]) => acts.some((a) => rights[m]?.includes(a)))
}

export function canRead(rights: Rights, kind: string): boolean {
  return (READ_RULES[kind] ?? []).some((m) => rights[m]?.includes('view')) || allowed(rights, KIND_RULES[kind]?.write ?? [])
}
