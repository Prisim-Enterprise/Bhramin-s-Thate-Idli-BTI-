import { CASH_LEDGER, cashBalanceBefore } from './cashBook'
import { addLedger, addManualVoucher, customLedgersNow, groupOf, ledgerKey, type ManualVoucher, type ReceiptFile } from './ledgerStore'
import { defaultHead, type Head } from './mis'
import { imprestLedger } from './books'
import { branchName } from './mock'

// The Central Kitchen's Cash Book, entered line by line in the register's own format:
//   Date | Particulars | Payments | Receipts | Outlet | Head (reason) | Remark
// Only the Central Kitchen keeps this cash. A payment is spent for an outlet (or the Central Kitchen itself), so its
// expense lands on that outlet in the books; a receipt is cash coming in (from the bank, an outlet, or anything else).
//   Payment:  Payment voucher · Dr <head, e.g. Rent - Outlet> · Cr Cash · outlet = the branch it is for
//   Receipt:  Receipt / Contra · Dr Cash · Cr <received from, e.g. the bank or the outlet's Imprest>
// Lines from the Tally Cash Book upload are shown in the same register.

export type CashRegLine = {
  id: string
  date: string
  particulars: string
  payment: number
  receipt: number
  branch: string
  head: string // the other ledger: what was paid for, or where the cash came from
  remark: string
  balance: number // cash in hand after this line
  slip?: ReceiptFile // the slip (bill photo / PDF) kept with the line
  own: boolean // entered in this register (can be deleted here)
  kind: Head | null // for payments: the MIS head (salary, rent, current bill …)
}

const r2 = (n: number) => Math.round(n * 100) / 100
const isCash = (l: string) => ledgerKey(l) === ledgerKey(CASH_LEDGER)

export function saveCashLine(x: { date: string; kind: 'payment' | 'receipt'; particulars: string; amount: number; branch: string; head: string; remark?: string; paidTo?: string; slip?: ReceiptFile; by: string }): string {
  const head = x.head.trim(), particulars = x.particulars.trim()
  if (!particulars) throw new Error('Enter the particulars.')
  if (!(x.amount > 0)) throw new Error('Enter the amount.')
  if (!head) throw new Error(x.kind === 'payment' ? 'Choose what it was paid for.' : 'Choose where the cash came from.')
  if (isCash(head)) throw new Error('Pick another ledger: cash can’t be paid to cash.')
  const amount = r2(x.amount)
  const now = new Date().toISOString()
  // A new head becomes a ledger once, in the group its name suggests.
  if (!customLedgersNow().some((l) => ledgerKey(l.name) === ledgerKey(head))) addLedger({ name: head, group: groupOf(head, customLedgersNow()), opening: 0, addedBy: x.by, addedAt: now })
  const pay = x.kind === 'payment'
  const fromBank = !pay && /bank|o\/d/i.test(head)
  const id = `ckcash-${x.date}-${Date.now().toString(36) + Math.random().toString(36).slice(2, 6)}`
  const ok = addManualVoucher({
    id, type: pay ? 'Payment' : fromBank ? 'Contra' : 'Receipt', date: x.date, branch: x.branch, amount,
    lines: pay ? [{ ledger: head, dr: amount, cr: 0 }, { ledger: CASH_LEDGER, dr: 0, cr: amount }] : [{ ledger: CASH_LEDGER, dr: amount, cr: 0 }, { ledger: head, dr: 0, cr: amount }],
    drLedger: pay ? head : CASH_LEDGER, crLedger: pay ? CASH_LEDGER : head,
    narration: `${particulars}${x.remark?.trim() ? ` · ${x.remark.trim()}` : ''} (Central Kitchen cash, ${branchName(x.branch)})`,
    paidTo: pay ? x.paidTo?.trim() || undefined : undefined,
    cashReg: { particulars, remark: x.remark?.trim() || undefined },
    receipt: x.slip,
    addedBy: x.by, addedAt: now,
  })
  if (!ok) throw new Error('Could not save. Check your connection and try again.')
  return id
}

/** The register for a period: every cash movement in date order, with the running cash balance. */
export function cashRegister(vouchers: ManualVoucher[], from: string, to: string): { opening: number; lines: CashRegLine[]; closing: number } {
  const opening = cashBalanceBefore(from)
  let bal = opening
  const lines: CashRegLine[] = []
  const moves = vouchers.filter((v) => !v.cancelled && v.date >= from && v.date <= to && (v.lines ?? []).some((l) => isCash(l.ledger)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.addedAt.localeCompare(b.addedAt))
  for (const v of moves) {
    const ls = v.lines ?? []
    const cash = ls.filter((l) => isCash(l.ledger)).reduce((t, l) => t + l.dr - l.cr, 0)
    const others = ls.filter((l) => !isCash(l.ledger) && (cash < 0 ? l.dr : l.cr))
    const head = others.map((l) => l.ledger).join(', ')
    bal = r2(bal + cash)
    lines.push({
      id: v.id, date: v.date, particulars: v.cashReg?.particulars ?? (v.narration || head), payment: cash < 0 ? r2(-cash) : 0, receipt: cash > 0 ? r2(cash) : 0,
      branch: v.branch, head, remark: v.cashReg?.remark ?? '', balance: bal, own: !!v.cashReg, slip: v.receipt,
      kind: cash < 0 && others[0] ? defaultHead({ ledger: others[0].ledger, type: 'expense' }) : null,
    })
  }
  return { opening, lines, closing: bal }
}

/** Ledgers a payment is usually for, and where a receipt usually comes from. */
export const PAY_HEADS = ['Salary', 'Bonus', 'Rent - Outlet', 'Rent - Staff Room', 'Remuneration', 'Electricity', 'Water Charges', 'Gas Expenses', 'Repairs & Maintenance', 'Conveyance', 'Transportation', 'Cleaning Expenses', 'Printing & Stationery', 'Groceries Purchased', 'Vegetables Purchased', 'Miscellaneous Expenses']
export const receiptFrom = (banks: string[], outlets: { id: string }[]) => [...banks, ...outlets.map((o) => imprestLedger(o.id)), 'Capital Account']
