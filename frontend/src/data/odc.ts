import { imprestLedger } from './books'
import { branchName } from './mock'
import { addLedger, customLedgersNow, deleteManualVoucher, ledgerKey, manualVouchersNow, updateManualVoucher, addManualVoucher, type ManualVoucher, type OdcInfo, type ReceiptFile } from './ledgerStore'
import { invoiceLines } from './tally'
import type { GroupId } from './books'

// ODC entries, typed by hand:
//  - Catering (outdoor catering we sell):  Sales voucher
//      Dr Imprest / Bank / Customer      Cr ODC Catering Sales      Cr Output CGST @ 2.5% + Output SGST @ 2.5% (when with GST)
//  - Outsourced food (an outside kitchen or cook makes items for us):  Purchase voucher
//      Dr Outsourced Food (ODC)          Dr Input GST (when with GST)          Cr Imprest / Bank / Cook
// GST is 5% on the amount (before GST), or none. Each entry is one voucher in the books (id odc-…).

export const ODC_GST = 5
export const ODC_SALES = 'ODC Catering Sales'
export const ODC_FOOD = 'Outsourced Food (ODC)'
const r2 = (n: number) => Math.round(n * 100) / 100

export type OdcInput = OdcInfo & { id?: string; date: string; branch: string; amount: number; refNo?: string; note?: string; receipt?: ReceiptFile }

/** The ledger the money comes from or goes to. */
export function moneyLedger(o: Pick<OdcInfo, 'via' | 'bank' | 'party' | 'kind'>, branch: string) {
  if (o.via === 'cash') return imprestLedger(branch)
  if (o.via === 'bank') return o.bank?.trim() || ''
  return o.party.trim()
}

/** Dr / Cr lines and totals for an ODC entry. */
export function odcLines(o: OdcInput) {
  const type = o.kind === 'catering' ? 'Sales' as const : 'Purchase' as const
  const inv = { party: moneyLedger(o, o.branch), items: [{ ledger: o.kind === 'catering' ? ODC_SALES : ODC_FOOD, amount: r2(o.amount), gst: o.withGst ? ODC_GST : 0 }], roundOff: false }
  return { type, inv, ...invoiceLines(type, inv) }
}

/** Every ODC entry in the books. */
export const isOdc = (v: ManualVoucher) => !!v.odc && v.id.startsWith('odc-')

export function saveOdc(o: OdcInput, by: string): ManualVoucher {
  const { type, inv, lines, total, gst } = odcLines(o)
  if (!inv.party) throw new Error(o.via === 'bank' ? 'Pick the bank account.' : 'Enter the party name.')
  if (!(o.amount > 0)) throw new Error('Enter the amount.')
  const now = new Date().toISOString()
  // Ledgers the entry needs, created once.
  const have = new Set(customLedgersNow().map((l) => ledgerKey(l.name)))
  const need: [string, GroupId][] = [[inv.items[0].ledger, o.kind === 'catering' ? 'sales' : 'purchase']]
  if (gst && o.kind === 'catering') need.push([`Output CGST @ ${ODC_GST / 2}%`, 'duties'], [`Output SGST @ ${ODC_GST / 2}%`, 'duties'])
  if (gst && o.kind === 'outsourced') need.push(['Input GST', 'duties'])
  if (o.via === 'credit') need.push([inv.party, o.kind === 'catering' ? 'debtors' : 'creditors'])
  for (const [name, group] of need) if (!have.has(ledgerKey(name))) { addLedger({ name, group, opening: 0, addedBy: by, addedAt: now }); have.add(ledgerKey(name)) }

  const had = o.id ? manualVouchersNow().find((v) => v.id === o.id) : undefined
  const odc: OdcInfo = { kind: o.kind, withGst: o.withGst, party: o.party.trim(), items: o.items.trim(), persons: o.persons || undefined, via: o.via, bank: o.via === 'bank' ? o.bank : undefined }
  const what = o.kind === 'catering' ? `ODC catering for ${odc.party}` : `Outsourced food from ${odc.party}`
  const v: ManualVoucher = {
    id: had?.id ?? `odc-${o.date}-${Date.now().toString(36) + Math.random().toString(36).slice(2, 6)}`, type, date: o.date, branch: o.branch, amount: total, lines, inv,
    drLedger: lines.find((l) => l.dr)?.ledger, crLedger: lines.find((l) => l.cr)?.ledger, refNo: o.refNo?.trim() || undefined,
    narration: `${what}${odc.items ? `: ${odc.items}` : ''}${odc.persons ? ` (${odc.persons} persons)` : ''}, ${branchName(o.branch)}, ${o.withGst ? `with GST ${ODC_GST}%` : 'without GST'}${o.note ? `. ${o.note}` : ''}`,
    receipt: o.receipt ?? had?.receipt, odc,
    addedBy: had?.addedBy ?? by, addedAt: had?.addedAt ?? now, ...(had ? { updatedBy: by, updatedAt: now } : {}),
  }
  if (had) updateManualVoucher(v); else addManualVoucher(v)
  return v
}

export const deleteOdc = (id: string) => deleteManualVoucher(id)

/** Amount before GST and the GST of a saved ODC entry. */
export function odcFigures(v: ManualVoucher) {
  const base = r2(v.inv?.items.reduce((t, i) => t + i.amount, 0) ?? 0)
  return { base, gst: r2(v.amount - base), total: v.amount }
}
