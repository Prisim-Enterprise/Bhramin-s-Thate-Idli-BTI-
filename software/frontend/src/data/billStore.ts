import { OWN_OUTLET, BILLS, type Bill, type BillLine } from './mock'
import { imprestLedger } from './books'
import { addLedger, addManualVoucher, deleteManualVoucher, fileToCloud, ledgerKey, manualVouchersNow, type CustomLedger, type VoucherLine } from './ledgerStore'
import { cloudStore } from './cloudStore'
import { withTds, workTds, type TdsResult } from './tds'

// Bills in the OCR Bill Inbox, saved in this browser until the backend (Cloudflare) is ready.
const bills = cloudStore<Bill>('prisim.bills', {
  kind: 'bills',
  idOf: (b) => b.id,
  // Bill files kept in the browser move to R2 when the bill is sent.
  prepare: async (b) => { const f = await fileToCloud(b.file); return f === b.file ? b : { ...b, file: f } },
})
if (!bills.get().length && BILLS.length) bills.set(BILLS)

export const useBills = bills.use
/** The latest list, outside React (e.g. after a bill finishes reading). */
export const getBills = () => bills.get()

/** Returns false if the browser had no room (usually a large bill file). */
export function saveBill(b: Bill): boolean {
  const list = bills.get()
  return bills.set(list.some((x) => x.id === b.id) ? list.map((x) => (x.id === b.id ? b : x)) : [b, ...list])
}

export function deleteBill(b: Bill) {
  if (b.voucherId) deleteManualVoucher(b.voucherId)
  bills.set(bills.get().filter((x) => x.id !== b.id))
}

/**
 * Bills split from one PDF are usually from the same day or two: a page whose date could not be read (or was only
 * guessed) takes the date most of the other pages have, marked for checking. Returns the bills that changed.
 */
export function siblingDates(pages: Bill[]): Bill[] {
  const counts = new Map<string, number>()
  for (const b of pages) if (b.date && !b.dateCheck) counts.set(b.date, (counts.get(b.date) ?? 0) + 1)
  const best = [...counts].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0]
  if (!best) return []
  return pages.filter((b) => !b.date || b.dateCheck).map((b) => ({
    ...b, date: best,
    dateCheck: `The date ${b.dateCheck ? 'was not read clearly' : 'could not be read'}; it was taken from the other bills in this PDF. Check it against the bill.`,
  }))
}

/** An invoice number to compare by: letters and digits only, upper case. Too short to tell bills apart: ''. */
export const invoiceKey = (b: Pick<Bill, 'invoiceNo' | 'vendor'>): string => {
  const no = (b.invoiceNo ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()
  if (no.length < 3) return ''
  // A long number ("CRONAA0002117") is enough on its own: the vendor's name is often cut off on a second copy.
  return no.length >= 6 ? no : (b.vendor ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') + '|' + no
}

/** Pages that are another copy of an invoice already in the list (Original, Duplicate, APMC copy …): the later copies. */
export function repeatCopies(pages: Bill[]): Bill[] {
  const seen = new Set<string>()
  return pages.filter((b) => { const k = invoiceKey(b); if (!k) return false; if (seen.has(k)) return true; seen.add(k); return false })
}

export function nextBillId(): string {
  // An outlet can't see the others' bills, so each has its own series (BL-B1-1001); otherwise two could use one number.
  const prefix = OWN_OUTLET ? `BL-${OWN_OUTLET}-` : 'BL-'
  const mine = bills.get().map((b) => b.id).filter((id) => id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length)))
  const n = Math.max(1000, ...mine.map((id) => Number(id.slice(prefix.length))))
  return prefix + (n + 1)
}

/* ---------- Bill maths ---------- */

const r2 = (n: number) => Math.round(n * 100) / 100
export const lineBase = (l: BillLine) => r2(l.qty * l.rate)
/** GST on a line: the amount typed in, or worked out from the GST %. */
export const lineGst = (l: BillLine) => (l.gstAmt != null ? r2(l.gstAmt) : r2(l.qty * l.rate * (l.gst / 100)))

/** Subtotal, tax, round off and total. Tax printed on the bill wins over tax worked out from the lines. */
export function billSums(b: Bill) {
  const subtotal = r2(b.lines.reduce((s, l) => s + lineBase(l), 0))
  const fromLines = r2(b.lines.reduce((s, l) => s + lineGst(l), 0))
  const cgst = b.cgst ?? (b.igst ? 0 : r2(fromLines / 2))
  const sgst = b.sgst ?? (b.igst ? 0 : r2(fromLines - r2(fromLines / 2)))
  const igst = b.igst ?? 0
  const worked = r2(subtotal + cgst + sgst + igst)
  // Small differences against the printed total (paise, rounding to the rupee) go to Round Off.
  const diff = b.billTotal != null ? r2(b.billTotal - worked) : 0
  const roundOff = Math.abs(diff) <= 5 ? diff : 0
  return { subtotal, cgst, sgst, igst, gst: r2(cgst + sgst + igst), roundOff, total: r2(worked + roundOff), mismatch: Math.abs(diff) > 5 ? diff : 0 }
}

/** Who the bill is owed to: the vendor (credit bill) or the branch cash (paid on the spot). */
export const partyOf = (b: Bill) => (b.type === 'credit' ? b.vendor.trim() : imprestLedger(b.branch))

/** The purchase voucher lines: each item ledger debited, GST debited, the vendor or branch cash credited. */
/** TDS on a credit bill for services (repairs, housekeeping, rent, professional fees…). Goods bills have none. */
export function billTds(b: Bill, custom: CustomLedger[]): TdsResult {
  const typed = partyOf(b)
  const party = custom.find((c) => ledgerKey(c.name) === ledgerKey(typed))?.name ?? typed
  // A new vendor on a credit bill becomes a supplier ledger when posted, so treat it as one already.
  const asIf = b.type === 'credit' && !custom.some((c) => ledgerKey(c.name) === ledgerKey(party))
    ? [...custom, { name: party, group: 'creditors' as const, opening: 0, addedBy: '', addedAt: '' }] : custom
  const items = billPostings(b).filter((l) => l.dr).map((l) => ({ ledger: l.ledger, amount: l.dr }))
  return workTds({ party, date: b.date, items, custom: asIf, vouchers: manualVouchersNow(), selfId: b.voucherId })
}

export function billPostings(b: Bill, fallbackLedger = 'Groceries Purchased', tds?: TdsResult): VoucherLine[] {
  if (tds?.lines.length) return withTds(billPostings(b, fallbackLedger), partyOf(b), tds.lines)
  const s = billSums(b)
  const byLedger = new Map<string, number>()
  for (const l of b.lines) {
    const name = l.ledger?.trim() || fallbackLedger
    byLedger.set(name, r2((byLedger.get(name) ?? 0) + lineBase(l)))
  }
  const out: VoucherLine[] = [...byLedger].map(([ledger, v]) => ({ ledger, dr: v, cr: 0 }))
  // All GST (CGST, SGST, IGST) goes together as one Input GST line.
  if (s.gst) out.push({ ledger: 'Input GST', dr: s.gst, cr: 0 })
  if (s.roundOff) out.push(s.roundOff > 0 ? { ledger: 'Round Off', dr: s.roundOff, cr: 0 } : { ledger: 'Round Off', dr: 0, cr: -s.roundOff })
  out.push({ ledger: partyOf(b), dr: 0, cr: s.total })
  return out.filter((l) => l.dr || l.cr)
}

/** Post a checked bill to Account Books as a Purchase voucher. Returns an error message, or null when done. */
export function postBill(b: Bill, by: string, custom: CustomLedger[]): string | null {
  // A vendor already in Account Books is credited under its existing name, however this bill spells it.
  const typed = partyOf(b)
  const party = custom.find((c) => ledgerKey(c.name) === ledgerKey(typed))?.name ?? typed
  if (!party) return 'Type the vendor name first.'
  if (!b.lines.length) return 'Add at least one item.'
  if (!b.date) return 'Enter the bill date.'
  if (b.dateCheck) return 'Check the bill date: it was filled in by the app. Change it, or click “It’s right” under it.'
  const empty = b.lines.findIndex((l) => !l.item.trim())
  if (empty >= 0) return `Line ${empty + 1} has no item name. Type it, or remove the line.`
  const noAmount = b.lines.findIndex((l) => lineBase(l) <= 0)
  if (noAmount >= 0) return `“${b.lines[noAmount].item}” has no amount. Type the quantity and rate (or the amount), or remove the line.`
  // The same bill (same vendor and bill number) posted twice would count the purchase twice.
  const inv = (b.invoiceNo ?? '').trim().toLowerCase().replace(/\s+/g, '')
  const twin = inv && bills.get().find((x) => x.id !== b.id && x.voucherId && ledgerKey(x.vendor) === ledgerKey(b.vendor)
    && (x.invoiceNo ?? '').trim().toLowerCase().replace(/\s+/g, '') === inv)
  if (twin) return `Bill no. ${b.invoiceNo} from ${b.vendor} is already posted as ${twin.id} (${twin.date}). If this is a different bill, check the bill number.`
  const s = billSums(b)
  if (s.mismatch) return `Items and tax come to ₹${s.total.toLocaleString('en-IN')}, but the bill total is ₹${(b.billTotal ?? 0).toLocaleString('en-IN')}. Fix the lines or the bill total first.`
  if (s.total <= 0) return 'The bill total is zero.'
  const now = new Date().toISOString()
  // A credit bill's vendor gets its own ledger under Sundry Creditors, like in Tally.
  if (b.type === 'credit' && !custom.some((c) => ledgerKey(c.name) === ledgerKey(party))) {
    addLedger({ name: party, group: 'creditors', opening: 0, addedBy: by, addedAt: now })
  }
  // Services: TDS held back from the vendor (goods: none).
  const tds = billTds(b, custom)
  for (const t of tds.lines) if (!custom.some((c) => ledgerKey(c.name) === ledgerKey(t.ledger))) addLedger({ name: t.ledger, group: 'duties', opening: 0, addedBy: by, addedAt: now })
  const lines = billPostings(b, undefined, tds).map((l) => (l.cr && l.ledger === typed ? { ...l, ledger: party } : l))
  const id = 'bill-' + b.id + '-' + Date.now().toString(36)
  const ok = addManualVoucher({
    id, type: 'Purchase', date: b.date, branch: b.branch, amount: s.total, lines, billId: b.id, tds: tds.lines.length ? tds.lines : undefined,
    drLedger: lines.find((l) => l.dr)?.ledger, crLedger: party,
    narration: `Bill${b.invoiceNo ? ' no. ' + b.invoiceNo : ''} from ${b.vendor} (${b.id})`,
    receipt: b.file ? { name: b.file.name, type: b.file.type, size: b.file.size, key: b.file.key } : undefined,
    addedBy: by, addedAt: now,
  })
  if (!ok) return 'The browser had no room to save this. Delete some old bills and try again.'
  saveBill({ ...b, status: 'verified', voucherId: id })
  return null
}

/** Take a bill back out of Account Books so it can be changed. */
export function unpostBill(b: Bill) {
  if (b.voucherId) deleteManualVoucher(b.voucherId)
  saveBill({ ...b, status: 'extracted', voucherId: undefined })
}
