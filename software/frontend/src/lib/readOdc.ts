import { parseBillLines } from './readBill'
import { pdfLines } from './readImprestPdf'
import { isPdfFile, isSheetFile, sheetFileLines } from './sheetFile'

// Reads an ODC bill (a catering invoice we raised, or an outside cook's / kitchen's bill) from PDF or Excel,
// to fill the ODC entry: party, date, bill no., items, persons, amount before GST and whether GST is charged.
// Everything read is shown in the form to check before saving; nothing is saved by itself.

export type OdcRead = {
  ok: true
  party?: string
  date?: string
  refNo?: string
  items: string
  persons?: number
  amount?: number // before GST
  gst: number // GST on the bill (CGST + SGST + IGST)
  withGst: boolean
  total?: number
  note: string // what was found, and what to check
} | { ok: false; reason: string }

const r2 = (n: number) => Math.round(n * 100) / 100
const BUYER = /brahmin|bti\b|thatte|pep hospitality/i

export async function readOdcFile(file: File, kind: 'catering' | 'outsourced'): Promise<OdcRead> {
  let lines: string[]
  try {
    if (isSheetFile(file)) lines = await sheetFileLines(file)
    else if (isPdfFile(file)) lines = await pdfLines(file)
    else return { ok: false, reason: 'Upload the bill as PDF or Excel (.xlsx, .csv).' }
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) }
  }
  if (lines.join('').replace(/\s/g, '').length < 15) {
    return { ok: false, reason: isPdfFile(file) ? 'This PDF has no text inside (it is a scan or photo). Type the figures in, and attach the file as the bill copy.' : 'This file is empty.' }
  }
  return parseOdcLines(lines, kind)
}

export function parseOdcLines(lines: string[], kind: 'catering' | 'outsourced'): OdcRead {
  const b = parseBillLines(lines, kind === 'catering')
  const text = lines.join('\n')
  let gst = r2((b.cgst ?? 0) + (b.sgst ?? 0) + (b.igst ?? 0))
  const itemsTotal = r2(b.lines.reduce((t, l) => t + l.qty * l.rate, 0))
  // The sub total (before GST): the first figure on a "Sub Total" / "Taxable value" line.
  const subLine = lines.find((l) => /sub\s*-?\s*total|taxable\s*(value|amount)/i.test(l))
  const sub = subLine ? Number(subLine.match(/[\d,]+\.\d+|\d{2,}/)?.[0]?.replace(/,/g, '')) || undefined : undefined
  // GST printed in table columns (CGST | SGST | IGST under one heading): the total less the sub total.
  if (!gst && sub && b.total != null && b.total - sub > 0.5) gst = r2(b.total - sub)
  // Amount before GST: the bill total less its GST; else the sub total; else the items added up.
  const amount = b.total != null ? r2(b.total - gst) : sub ?? (itemsTotal || undefined)
  // Catering: our own invoice, so the party is the customer it is billed to. Outsourced: the cook / kitchen who billed us.
  const billedTo = text.match(/(?:bill(?:ed)?\s*to|customer(?:\s*name)?|party(?:\s*name)?|client|m\/s\.?)\s*[:\-]?\s*([^\n]{3,60})/i)?.[1]?.replace(/\s+(gstin|ph|phone|mob|date)\b.*$/i, '').trim()
  const party = kind === 'catering' ? (billedTo && !BUYER.test(billedTo) ? billedTo : undefined) : (b.vendor && !BUYER.test(b.vendor) ? b.vendor : billedTo)
  const persons = Number(text.match(/(\d{1,5})\s*(?:pax|persons?|people|plates?|guests?|covers?|members?)\b/i)?.[1] ?? text.match(/(?:pax|persons?|plates?|guests?|covers?)\s*[:\-]?\s*(\d{1,5})\b/i)?.[1]) || undefined
  const items = b.lines.map((l) => l.item).filter(Boolean).slice(0, 8).join(', ')
  // GST charged: a GST line on the bill, or a GST % on its items.
  const gstPct = b.lines.find((l) => l.gst)?.gst
  const withGst = gst > 0 || !!gstPct
  const found = [party && 'party', b.date && 'date', b.invoiceNo && 'bill no.', items && `${b.lines.length} item(s)`, amount != null && 'amount', withGst ? `GST ₹${gst || '?'}` : 'no GST'].filter(Boolean)
  const check: string[] = []
  if (amount == null) check.push('the amount was not found')
  if (withGst && gst && amount && Math.abs(gst - amount * 0.05) > Math.max(1, amount * 0.002)) check.push(`the GST on the bill (₹${gst}, ${r2(gst / amount * 100)}%) is not 5% of ₹${amount}: check the rate, or choose Without GST and add it to the amount`)
  if (!party) check.push(kind === 'catering' ? 'the customer name was not found' : 'the cook / kitchen name was not found')
  return {
    ok: true, party, date: b.date, refNo: b.invoiceNo, items, persons, amount, gst, withGst, total: b.total,
    note: `Read from the ${'file'}: ${found.join(', ')}.${check.length ? ` Check: ${check.join('; ')}.` : ' Check the figures, then save.'}`,
  }
}
