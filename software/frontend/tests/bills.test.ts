// Reading handwritten / scanned bills: what Sarvam returns -> bill lines, checks, and copies of one invoice.
// Run: npm run test:bills
// The figures are from a real 4-page scan from Jateen & Co. (Dec 2026): pages 1 and 2 are the Original and the
// APMC copy of invoice CrOnAA0002117; page 3 is CrOnAA0002115; page 4 is the tax invoice CrOnAA0002116.
// Each item's rate is given as Sarvam read it: the Net Rate (with taxes and levies), not the Basic Price.
import './setup'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromSarvam } from '../src/lib/readBill'
import { billSums, invoiceKey, repeatCopies } from '../src/data/billStore'
import type { SarvamBill } from '../src/lib/api'
import type { Bill } from '../src/data/mock'

const LORRY = 'Lorry No : BANGALORE'

// Page 1: three goods lines, market cess, no GST.
const page1: SarvamBill = {
  vendor: 'Jateen & Co.', bill_no: 'CrOnAA0002117', date: '01/Dec/2026',
  items: [
    { item: 'URIDALL', description: '50KG INDH', qty: 1, unit: 'Bags', rate: 8400, amount: 8349.9 },
    { item: 'RICE', description: '30KG DOSA', qty: 2, unit: 'Bags', rate: 1440, amount: 2880 },
    { item: 'RICE', description: '26KGS ORF', qty: 6, unit: 'Bags', rate: 1350, amount: 8051.69 },
    { item: 'RMC @ 0.6%', description: LORRY, amount: 98.41 },
  ],
  cgst: 0, sgst: 0, total: 19380,
}

// Page 3: seven lines, market cess; total ₹60,420.
const page3: SarvamBill = {
  vendor: 'Jateen & Co.', bill_no: 'CrOnAA0002115', date: '14/Dec/2026',
  items: [
    { item: 'TOORDALL', description: '50KG BOLD', qty: 1, unit: 'Bags', rate: 7600, amount: 7554.67 },
    { item: 'URIDALL', description: '50KG INDH', qty: 1, unit: 'Bags', rate: 8400, amount: 8349.9 },
    { item: 'PARCHAD GRAM', description: '30KGS MNS', qty: 5, unit: 'Bags', rate: 3500, amount: 17500 },
    { item: 'RICE', description: '30KG DOSA', qty: 3, unit: 'Bags', rate: 1440, amount: 4320 },
    { item: 'RICE', description: '26KGS DOUBLEOLDUTTAM', qty: 5, unit: 'Bags', rate: 2400, amount: 12000 },
    { item: 'GRAMDALL', description: '50KG POLISH', qty: 1, unit: 'Bags', rate: 5200, amount: 5168.99 },
    { item: 'GRAMDALL', description: '50KG KT', qty: 1, unit: 'Bags', rate: 5400, amount: 5367.79 },
    { item: 'RMC @ 0.6%', description: LORRY, amount: 158.65 },
  ],
  cgst: 0, sgst: 0, total: 60420,
}

// Page 4: 5% GST, printed as CGST and SGST rows under the items.
const page4: SarvamBill = {
  vendor: 'Jateen & Co.', bill_no: 'CrOnAA0002116', date: '14/Dec/2026',
  items: [
    { item: 'SUGAR 25KGS GST', description: '5X5', qty: 2, unit: 'Bags', rate: 1600, gst_rate: 5, amount: 3047.62 },
    { item: 'RICE 20KG RMC PAID G', description: 'KH1X20', qty: 1, unit: 'Bags', rate: 3200, gst_rate: 5, amount: 3047.62 },
    { item: 'CGST', amount: 152.38 },
    { item: 'SGST', amount: 152.38 },
    { item: LORRY },
  ],
  cgst: 152.38, sgst: 152.38, total: 6400,
}

/** The bill as it would be saved and posted. */
const asBill = (r: ReturnType<typeof fromSarvam>): Bill => ({
  id: 'BL-T', vendor: r.vendor ?? '', branch: 'B1', uploadedBy: 't', uploadedAt: '', date: r.date ?? '', status: 'extracted',
  confidence: r.confidence, type: 'credit', script: 'en-hand', cgst: r.cgst, sgst: r.sgst, igst: r.igst, billTotal: r.total,
  lines: r.lines.map((l) => ({ ...l, desc: l.desc })),
})

test('page 1: Net Rate read as the rate is replaced by the Basic Price, and nothing is flagged', () => {
  const r = fromSarvam(page1)
  assert.equal(r.lines.length, 4)
  assert.deepEqual(r.lines.map((l) => l.rate), [8349.9, 1440, 1341.95, 98.41])
  assert.deepEqual(r.unsure, [false, false, false, false])
  assert.equal(r.date, '2026-12-01')
  assert.match(r.note, /add up to the bill total/)
  assert.equal(r.confidence, 98)
  // Posted, it comes to the bill's own total (6 × 1,341.95 is a paisa off the printed 8,051.69: round off).
  assert.ok(Math.abs(billSums(asBill(r)).total - 19380) <= 1)
})

test('market cess is its own charge line, without the lorry number', () => {
  const rmc = fromSarvam(page1).lines[3]
  assert.equal(rmc.item, 'Market cess (RMC)')
  assert.equal(rmc.ledger, 'Freight & Hamali Charges')
  assert.equal(rmc.desc, undefined)
  assert.deepEqual(rmc.unread, ['qty', 'rate'])
})

test('page 3: seven goods lines and the cess add up to ₹60,420', () => {
  const r = fromSarvam(page3)
  assert.equal(r.lines.length, 8)
  assert.equal(r.lines[0].rate, 7554.67)
  assert.ok(r.unsure!.every((u) => !u))
  assert.ok(Math.abs(billSums(asBill(r)).total - 60420) <= 1)
})

test('page 4: GST % per line, tax rows and the lorry row left out, total ₹6,400', () => {
  const r = fromSarvam(page4)
  assert.deepEqual(r.lines.map((l) => l.item), ['SUGAR 25KGS GST', 'RICE 20KG RMC PAID G'])
  assert.deepEqual(r.lines.map((l) => [l.qty, l.rate, l.gst]), [[2, 1523.81, 5], [1, 3047.62, 5]])
  // "RMC paid" rice is a grocery, not the market cess.
  assert.deepEqual(r.lines.map((l) => l.ledger), ['Groceries Purchased', 'Groceries Purchased'])
  assert.ok(Math.abs(billSums(asBill(r)).total - 6400) <= 1)
  assert.match(r.note, /add up to the bill total/)
})

test('a line that really was misread is still flagged (qty × rate kept), and the note gives both totals', () => {
  const bad = { ...page1, items: page1.items!.map((it, i) => (i === 2 ? { ...it, amount: 5051.69 } : it)) }
  const r = fromSarvam(bad)
  assert.deepEqual(r.unsure, [false, false, true, false])
  assert.match(r.note, /add up to ₹19,428\.31, but the bill total is ₹19,380/)
  assert.ok(r.confidence < 90)
})

test('without a GST % from Sarvam the printed CGST and SGST still give the right total', () => {
  const r = fromSarvam({ ...page4, items: page4.items!.map(({ gst_rate: _, ...it }) => it) })
  assert.ok(Math.abs(billSums(asBill(r)).total - 6400) <= 1)
})

test('the APMC copy of an invoice is found as a repeat; different invoices are not', () => {
  const bill = (id: string, vendor: string, invoiceNo: string) => ({ ...asBill(fromSarvam(page1)), id, vendor, invoiceNo })
  const pages = [bill('p1', 'Jateen & Co.', 'CrOnAA0002117'), bill('p2', 'Co.', 'CrOnAA0002117'), bill('p3', 'Jateen & Co.', 'CrOnAA0002115'), bill('p4', 'Jateen & Co.', 'CrOnAA0002116')]
  assert.deepEqual(repeatCopies(pages).map((b) => b.id), ['p2'])
  // A short bill-book number is only the same bill from the same vendor.
  assert.notEqual(invoiceKey({ vendor: 'A Traders', invoiceNo: '253' }), invoiceKey({ vendor: 'B Stores', invoiceNo: '253' }))
  assert.equal(invoiceKey({ vendor: 'X', invoiceNo: '7' }), '')
})
