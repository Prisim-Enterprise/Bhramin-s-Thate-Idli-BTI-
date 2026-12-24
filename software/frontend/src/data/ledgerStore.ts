import { cloudStore } from './cloudStore'
import { API_ON, dataUrlToBlob, fileBlob, uploadFile } from '../lib/api'
import { guessType, type PayoutType } from './entries'
import type { GroupId } from './books'
import type { TdsLine, TdsNatureId } from './tds'

// Ledgers added by hand, and payments posted from an uploaded receipt.
// Saved in this browser until the backend (Cloudflare) is ready.

export type CustomLedger = {
  name: string
  group: GroupId
  opening: number // + Dr, - Cr
  addedBy: string
  addedAt: string
  // Tally's ledger details (all optional)
  alias?: string
  mailingName?: string
  address?: string
  state?: string
  pincode?: string
  phone?: string
  email?: string
  gstRegType?: 'Regular' | 'Composition' | 'Unregistered' | 'Consumer'
  gstin?: string
  pan?: string
  billWise?: boolean // maintain balances bill-by-bill (parties)
  creditDays?: number // default credit period
  gstRate?: number // GST % on sales / purchase / expense ledgers
  bankAcNo?: string
  ifsc?: string
  tdsNature?: TdsNatureId | 'none' // service ledgers: which TDS applies (unset = guessed from the name)
  tdsExempt?: boolean // party: don't deduct TDS (lower / nil deduction certificate, transporter declaration)
  updatedBy?: string
  updatedAt?: string
}

// key = where the file is kept in R2 (cloud). dataUrl = the file kept in this browser (before the cloud, or offline).
export type ReceiptFile = { name: string; type: string; size: number; dataUrl?: string; key?: string }

/** Move a file kept in the browser to R2. Returns the same object if there's nothing to move. */
export async function fileToCloud<F extends ReceiptFile>(f: F | undefined): Promise<F | undefined> {
  if (!API_ON || !f?.dataUrl || f.key) return f
  const key = await uploadFile(await dataUrlToBlob(f.dataUrl), f.name)
  return { ...f, key, dataUrl: undefined }
}

/** Save a newly picked file: to R2 when the cloud is on, otherwise in the browser if it's small. */
export async function keepFile(file: File, maxInBrowser = 1024 * 1024): Promise<ReceiptFile> {
  const f: ReceiptFile = { name: file.name, type: file.type, size: file.size }
  if (API_ON) {
    // Two tries: a dropped connection shouldn't lose the file.
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return { ...f, key: await uploadFile(file, file.name) } } catch { /* try again, then fall back to the browser */ }
    }
  }
  if (file.size <= maxInBrowser) f.dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(file) })
  return f
}

/** ODC (outdoor catering / outsourced food) entry, as typed, so it can be altered on its page. */
export type OdcInfo = {
  kind: 'catering' | 'outsourced' // catering: a service we sell · outsourced: food an outside kitchen / cook makes for us
  withGst: boolean // 5% GST on top of the amount, or no GST
  party: string // customer (catering) or outside cook / kitchen (outsourced)
  items: string // what was supplied, e.g. "Idli, vada, chutney for 150 guests"
  persons?: number // plates / guests, for catering
  via: 'cash' | 'bank' | 'credit' // cash = the outlet's Imprest, bank = a bank ledger, credit = owed by / to the party
  bank?: string
}

export type ManualType = 'Payment' | 'Receipt' | 'Journal' | 'Contra' | 'Purchase' | 'Sales' | 'Debit Note' | 'Credit Note'

/** An invoice-style voucher as it was typed (Sales, Purchase, Debit Note, Credit Note), so it can be altered later. */
export type InvoiceDraft = {
  party: string // party A/c name (customer, supplier, cash or bank)
  items: { ledger: string; amount: number; gst: number; gstAmt?: number }[] // sales / purchase ledgers, amount before GST, GST %, GST typed in rupees (wins over the %)
  roundOff: boolean
}

/** One line of a voucher with several ledgers (e.g. a purchase bill split into vegetables, groceries, GST). */
export type VoucherLine = { ledger: string; dr: number; cr: number }

export type ManualVoucher = {
  id: string
  type: ManualType
  date: string // yyyy-mm-dd
  branch: string
  drLedger?: string // debited (newer vouchers)
  crLedger?: string // credited (newer vouchers)
  ledger?: string // older vouchers: debited
  paidFrom?: 'imprest' | 'bank' // older vouchers: credited
  amount: number
  lines?: VoucherLine[] // several ledgers; when set, drLedger/crLedger are just the main ones
  billId?: string // posted from the OCR Bill Inbox
  inv?: InvoiceDraft // invoice-style voucher, as typed
  refNo?: string // supplier invoice no. / reference
  cancelled?: boolean // Tally's "Cancel voucher": number kept, nothing posted
  tds?: TdsLine[] // TDS held back from the supplier on this voucher (services only)
  tdsOff?: boolean // TDS was due but turned off on this voucher
  settlementId?: string // posted from an approved Swiggy / Zomato / Rapido / Mobikwik weekly statement
  pos?: { bills: number; cancelled: number; total: number; posOnly: boolean } // one outlet-day of POS sales (id pos-<outlet>-<date>); posOnly: that day's Imprest sale entry is not posted
  shift?: string // paid out of the POS drawer during this cashier shift (counter expenses)
  odc?: OdcInfo // entered on ODC Entries (outdoor catering sold, or food made by an outside cook)
  updatedBy?: string
  updatedAt?: string
  narration: string
  receipt?: ReceiptFile
  voice?: ReceiptFile // a voice note recorded with the expense (at the POS or on Petty Expenses)
  provision?: { head: string; status: 'open' | 'paid'; paidBy?: string; paidAt?: string } // a month-end provision (Provisions page); paidBy = the payment voucher
  paidTo?: string // cash payments: the person or shop the cash was handed to (printed on the Cash Payment Voucher)
  cashReg?: { particulars: string; remark?: string } // entered in the Central Kitchen Cash Book register
  addedBy: string
  addedAt: string
}

const ledgers = cloudStore<CustomLedger>('prisim.ledgers', { kind: 'ledgers', idOf: (l) => l.name })
const vouchers = cloudStore<ManualVoucher>('prisim.manualVouchers', {
  kind: 'manualVouchers',
  idOf: (v) => v.id,
  prepare: async (v) => {
    const r = await fileToCloud(v.receipt), a = await fileToCloud(v.voice)
    return r === v.receipt && a === v.voice ? v : { ...v, receipt: r, voice: a }
  },
})

export const useCustomLedgers = ledgers.use
export const useManualVouchers = vouchers.use
/** Every voucher entered by hand or posted from a bill, as it stands now. */
export const manualVouchersNow = () => vouchers.get()
/** Every ledger created by hand (or by a posting), as it stands now. */
export const customLedgersNow = () => ledgers.get()

export function addLedger(l: CustomLedger) {
  return ledgers.set([...ledgers.get(), l])
}

/** Returns false if the browser had no room to save it (usually a large receipt file). */
export function addManualVoucher(v: ManualVoucher) {
  return vouchers.set([...vouchers.get(), v])
}

/** Debit lines of a voucher, whether it has two ledgers or many. */
export function debitLines(m: ManualVoucher, imprestOf: (branch: string) => string): VoucherLine[] {
  if (m.lines?.length) return m.lines.filter((l) => l.dr)
  return [{ ledger: sides(m, imprestOf).dr, dr: m.amount, cr: 0 }]
}

export function deleteManualVoucher(id: string) {
  vouchers.set(vouchers.get().filter((v) => v.id !== id))
}

/** Alter a voucher in place (same id, so it keeps its place and number). */
export function updateManualVoucher(v: ManualVoucher) {
  return vouchers.set(vouchers.get().map((x) => (x.id === v.id ? v : x)))
}

/** Alter a ledger. A new name is carried into every voucher that uses it, as Tally does. */
export function alterLedger(oldName: string, next: CustomLedger) {
  const k = ledgerKey(oldName)
  const renamed = ledgerKey(next.name) !== k || next.name !== oldName
  const list = ledgers.get()
  const has = list.some((l) => ledgerKey(l.name) === k)
  ledgers.set(has ? list.map((l) => (ledgerKey(l.name) === k ? next : l)) : [...list, next])
  if (!renamed) return
  const fix = (n?: string) => (n && ledgerKey(n) === k ? next.name : n)
  const changed = (v: ManualVoucher) =>
    [v.drLedger, v.crLedger, v.ledger, v.inv?.party, ...(v.lines ?? []).map((l) => l.ledger), ...(v.inv?.items ?? []).map((i) => i.ledger)].some((n) => n && ledgerKey(n) === k)
  vouchers.set(vouchers.get().map((v) => !changed(v) ? v : {
    ...v, drLedger: fix(v.drLedger), crLedger: fix(v.crLedger), ledger: fix(v.ledger),
    lines: v.lines?.map((l) => ({ ...l, ledger: fix(l.ledger)! })),
    inv: v.inv && { ...v.inv, party: fix(v.inv.party)!, items: v.inv.items.map((i) => ({ ...i, ledger: fix(i.ledger)! })) },
  }))
}

/** Delete a ledger created by hand. The screen only offers this when no voucher uses it (Tally's rule). */
export function deleteLedger(name: string) {
  ledgers.set(ledgers.get().filter((l) => ledgerKey(l.name) !== ledgerKey(name)))
}

/** Debit and credit ledgers of a voucher (older vouchers stored only the debit side). */
export function sides(m: ManualVoucher, imprestOf: (branch: string) => string) {
  return {
    dr: m.drLedger ?? m.ledger ?? '',
    cr: m.crLedger ?? (m.paidFrom === 'bank' ? 'Bank Account' : imprestOf(m.branch)),
  }
}

/** The same ledger however it was typed: capitals, extra spaces, dashes and dots don't matter
 *  ("SRI HANUMAN TRADERS", "Sri Hanuman  Traders", "Staff-Lunch Exp" = "Staff - Lunch Exp"). */
export const ledgerKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Group for a ledger name: the one it was created under, or a best guess. */
export function groupOf(name: string, custom: CustomLedger[]): GroupId {
  const c = custom.find((l) => ledgerKey(l.name) === ledgerKey(name))
  if (c) return c.group
  if (/ - imprest$|^cash$/i.test(name)) return 'cash'
  if (/^provision for|provision$|outstanding expenses|interest payable|expenses payable/i.test(name)) return 'provisions'
  if (/^(unsecured loans?|loan from (director|partner))/i.test(name)) return 'unsecuredLoans'
  if (/interest (received|income)|^bank interest/i.test(name)) return 'indirectInc'
  if (/bank charge|interest|finance charge/i.test(name)) return 'indirectExp'
  if (/bank|o\/d a\/c|\bod a\/c/i.test(name)) return 'bank'
  if (/^(mobikwik|swiggy|zomato|rapido)/i.test(name)) return 'debtors'
  if (/^sales/i.test(name)) return 'sales'
  if (/(output|input) (c|s|i)?gst/i.test(name) || /^tds payable/i.test(name)) return 'duties'
  if (/^round off$|^container charges$/i.test(name)) return 'indirectInc'
  if (/traders|suppliers|enterprises|agencies|stores/i.test(name)) return 'creditors'
  return ({ expense: 'indirectExp', purchase: 'purchase', salary: 'liabilities' } as const)[guessType(name)]
}

/** Which report a group's payments belong to, if any. */
export function reportOf(group: GroupId): PayoutType | null {
  if (group === 'indirectExp' || group === 'directExp') return 'expense'
  if (group === 'purchase') return 'purchase'
  if (group === 'liabilities') return 'salary'
  return null
}

/** Open a saved receipt or bill in a new tab (from R2, or from this browser). */
export function openReceipt(r: ReceiptFile) {
  if (!r.key && !r.dataUrl) return
  const w = window.open('', '_blank') // opened now so the browser doesn't block it as a pop-up
  const blob = r.key ? fileBlob(r.key) : fetch(r.dataUrl!).then((res) => res.blob())
  blob
    .then((b) => { if (w) { w.opener = null; w.location.href = URL.createObjectURL(b) } })
    .catch(() => { w?.close(); alert('Could not open the file. Check your connection and try again.') })
}
