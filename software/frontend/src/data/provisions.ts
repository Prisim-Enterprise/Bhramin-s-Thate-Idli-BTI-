import { CASH_LEDGER } from './cashBook'
import { addLedger, addManualVoucher, customLedgersNow, deleteManualVoucher, groupOf, ledgerKey, manualVouchersNow, updateManualVoucher, type ManualVoucher } from './ledgerStore'
import { NATURE, defaultHead, type Nature } from './mis'

// Provision entries: an expense that belongs to this month but is paid later (salary for the month, the current bill,
// rent, interest on loans, audit fee …). Entered by hand, the way an accountant does it:
//   Provision:  Journal · Dr <expense, e.g. Electricity> · Cr Provision for <expense>   (dated the last day of the month)
//   Paid later: Payment · Dr Provision for <expense>   · Cr <bank or cash>             (no second expense: it was booked once)
// So the expense shows in the month it belongs to, and the provision stays open on the balance sheet until it is paid.

/** Where the unpaid amount waits: interest goes to Interest Payable, everything else to "Provision for <head>". */
export const provisionLedger = (head: string) => /\binterest\b/i.test(head) ? 'Interest Payable' : `Provision for ${head.trim()}`

/** Heads usually provided for at month end, in the three groups of the accounts format (as the MIS reads them). */
export const PROVISION_GROUPS: { nature: Nature; label: string; heads: string[] }[] = [
  { nature: 'cogs', label: 'Direct expenses (cost of goods sold)', heads: ['Salary', 'Bonus', 'Electricity', 'Water Charges', 'Rent - Outlet', 'Rent - Kitchen', 'Rent - Staff Room'] },
  { nature: 'finance', label: 'Finance cost', heads: ['Interest on Unsecured Loans', 'Interest on Loans', 'Bank Charges'] },
  { nature: 'indirect', label: 'Indirect expenses', heads: ['SG&A Expenses', 'Payment to Directors', 'Remuneration', 'Audit Fees', 'Professional Charges', 'Repairs & Maintenance', 'Gas Expenses'] },
]
export const PROVISION_HEADS = PROVISION_GROUPS.flatMap((g) => g.heads)
/** Which group a head falls in: the same rule the MIS uses for every expense. */
export const provisionNature = (head: string): Nature => NATURE[defaultHead({ ledger: head.trim(), type: 'expense' })].nature
export const natureLabel = (n: Nature) => PROVISION_GROUPS.find((g) => g.nature === n)!.label

const r2 = (n: number) => Math.round(n * 100) / 100
const newId = (p: string) => `${p}-${Date.now().toString(36) + Math.random().toString(36).slice(2, 6)}`
const ensureLedger = (name: string, by: string, at: string) => {
  if (!customLedgersNow().some((l) => ledgerKey(l.name) === ledgerKey(name))) addLedger({ name, group: groupOf(name, customLedgersNow()), opening: 0, addedBy: by, addedAt: at })
}

export function saveProvision(x: { date: string; branch: string; head: string; amount: number; note?: string; by: string }): string {
  const head = x.head.trim()
  if (!head) throw new Error('Choose the expense to provide for.')
  if (!(x.amount > 0)) throw new Error('Enter the amount.')
  if (!x.date) throw new Error('Choose the date (usually the last day of the month).')
  const amount = r2(x.amount), now = new Date().toISOString(), prov = provisionLedger(head)
  ensureLedger(head, x.by, now)
  if (!customLedgersNow().some((l) => ledgerKey(l.name) === ledgerKey(prov))) addLedger({ name: prov, group: 'provisions', opening: 0, addedBy: x.by, addedAt: now })
  const id = newId('prov')
  const ok = addManualVoucher({
    id, type: 'Journal', date: x.date, branch: x.branch, amount,
    lines: [{ ledger: head, dr: amount, cr: 0 }, { ledger: prov, dr: 0, cr: amount }], drLedger: head, crLedger: prov,
    narration: `Provision for ${head}${x.note?.trim() ? ` · ${x.note.trim()}` : ''}`,
    provision: { head, status: 'open' }, addedBy: x.by, addedAt: now,
  })
  if (!ok) throw new Error('Could not save. Check your connection and try again.')
  return id
}

/** Pay an open provision: Dr the provision, Cr the bank or cash. The provision is marked paid. */
export function payProvision(x: { id: string; date: string; from: string; amount?: number; ref?: string; by: string }): string {
  const v = manualVouchersNow().find((m) => m.id === x.id)
  if (!v?.provision) throw new Error('That provision is not there any more.')
  if (v.provision.status === 'paid') throw new Error('Already paid.')
  if (!x.from.trim()) throw new Error('Choose where it was paid from.')
  const amount = r2(x.amount ?? v.amount)
  if (!(amount > 0)) throw new Error('Enter the amount paid.')
  const prov = provisionLedger(v.provision.head), now = new Date().toISOString()
  const pid = newId('provpay')
  const ok = addManualVoucher({
    id: pid, type: 'Payment', date: x.date, branch: v.branch, amount, refNo: x.ref?.trim() || undefined,
    lines: [{ ledger: prov, dr: amount, cr: 0 }, { ledger: x.from, dr: 0, cr: amount }], drLedger: prov, crLedger: x.from,
    narration: `Paid: provision for ${v.provision.head} (${v.date})`, addedBy: x.by, addedAt: now,
  })
  if (!ok) throw new Error('Could not save. Check your connection and try again.')
  updateManualVoucher({ ...v, provision: { ...v.provision, status: 'paid', paidBy: pid, paidAt: x.date }, updatedBy: x.by, updatedAt: now })
  return pid
}

/** Remove a provision and its payment, if any. */
export function deleteProvision(id: string) {
  const v = manualVouchersNow().find((m) => m.id === id)
  if (v?.provision?.paidBy) deleteManualVoucher(v.provision.paidBy)
  deleteManualVoucher(id)
}

export const provisionsOf = (vouchers: ManualVoucher[]) => vouchers.filter((v) => v.provision && !v.cancelled).sort((a, b) => b.date.localeCompare(a.date) || b.addedAt.localeCompare(a.addedAt))
export const PAY_FROM_CASH = CASH_LEDGER
