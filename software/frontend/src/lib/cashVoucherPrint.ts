import { manualVouchersNow } from '../data/ledgerStore'
// Cash Payment Voucher: the paper slip the manager and the person paid sign, printed in the
// restaurant's own format (Date · Paid to · Account Head Dr. · Particulars | Rs. Ps. · Total ·
// Rupees in Words · Manager / Received by).

export type CashVoucher = {
  no?: string
  date: string // yyyy-mm-dd
  paidTo: string
  head: string // the account debited
  lines: { particulars: string; amount: number }[]
  outlet?: string
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function upTo99(n: number): string {
  return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '')
}
function upTo999(n: number): string {
  const h = Math.floor(n / 100), r = n % 100
  return [h ? ONES[h] + ' Hundred' : '', r ? upTo99(r) : ''].filter(Boolean).join(' ')
}
/** Whole number in the Indian system: crore, lakh, thousand, hundred. */
function intWords(n: number): string {
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 10000000)
  if (crore) parts.push(intWords(crore) + ' Crore')
  n %= 10000000
  const lakh = Math.floor(n / 100000); n %= 100000
  const thousand = Math.floor(n / 1000); n %= 1000
  if (lakh) parts.push(upTo99(lakh) + ' Lakh')
  if (thousand) parts.push(upTo99(thousand) + ' Thousand')
  if (n) parts.push(upTo999(n))
  return parts.join(' ')
}

/** 3000 → "Rupees Three Thousand Only"; 1250.5 → "Rupees One Thousand Two Hundred Fifty and Fifty Paise Only". */
export function rupeesInWords(amount: number): string {
  const paiseAll = Math.round(Math.abs(amount) * 100)
  const rupees = Math.floor(paiseAll / 100), paise = paiseAll % 100
  if (!rupees && !paise) return 'Rupees Zero Only'
  const r = rupees ? `Rupees ${intWords(rupees)}` : ''
  const p = paise ? `${upTo99(paise)} Paise` : ''
  return [r, p].filter(Boolean).join(' and ') + ' Only'
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const rs = (n: number) => Math.floor(Math.round(n * 100) / 100).toLocaleString('en-IN')
const ps = (n: number) => String(Math.round(n * 100) % 100).padStart(2, '0')
const ddmmyy = (d: string) => { const [y, m, dd] = d.split('-'); return `${dd}-${m}-${y.slice(2)}` }

export function cashVoucherHtml(v: CashVoucher): string {
  const total = Math.round(v.lines.reduce((t, l) => t + l.amount, 0) * 100) / 100
  const rows = v.lines.map((l) => `<tr><td class="p">${esc(l.particulars)}</td><td class="rs">${rs(l.amount)}</td><td class="ps">${ps(l.amount)}</td></tr>`)
  while (rows.length < 6) rows.push('<tr><td class="p">&nbsp;</td><td class="rs"></td><td class="ps"></td></tr>')
  return `<!doctype html><html><head><meta charset="utf-8"><title>Cash Payment Voucher</title><style>
    @page { size: A5 landscape; margin: 8mm }
    * { box-sizing: border-box }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 13px }
    .slip { border: 1.5px solid #000; padding: 10px 14px }
    h1 { margin: 0; text-align: center; font-size: 20px; letter-spacing: 1px }
    h2 { margin: 2px 0 8px; text-align: center; font-size: 14px; font-weight: 700 }
    h2 span { border: 1.5px solid #000; padding: 2px 10px }
    .top { display: flex; justify-content: space-between; margin: 6px 0 }
    .field { display: flex; gap: 6px; align-items: flex-end; margin: 7px 0 }
    .field b { white-space: nowrap } .field .v { flex: 1; border-bottom: 1px dotted #000; padding: 0 4px; min-height: 17px }
    table { width: 100%; border-collapse: collapse; margin-top: 8px }
    th, td { border: 1px solid #000; padding: 3px 6px }
    th { font-size: 12px } td { height: 22px }
    .p { text-align: left } .rs { width: 18%; text-align: right; white-space: nowrap } .ps { width: 7%; text-align: center }
    tr.tot td { font-weight: 700 } tr.tot td.p { text-align: right }
    .sign { display: flex; justify-content: space-between; margin-top: 38px }
    .sign div { width: 38%; border-top: 1px solid #000; text-align: center; padding-top: 3px; font-weight: 700 }
    .no { font-size: 10px; color: #333; margin-top: 6px; text-align: right }
  </style></head><body><div class="slip">
    <h1>BRAHMINS THATTE IDLI</h1>
    <h2><span>CASH PAYMENT VOUCHER</span></h2>
    <div class="top"><div>${v.outlet ? `<b>Outlet:</b> ${esc(v.outlet)}` : ''}</div><div><b>Date:</b> ${ddmmyy(v.date)}</div></div>
    <div class="field"><b>Paid to Mr./Mrs.</b><span class="v">${esc(v.paidTo)}</span></div>
    <div class="field"><b>Account Head</b><span class="v">${esc(v.head)}</span><b>Dr.</b></div>
    <table>
      <thead><tr><th rowspan="2" class="p" style="text-align:center">PARTICULARS</th><th colspan="2">AMOUNT</th></tr><tr><th>Rs.</th><th>Ps.</th></tr></thead>
      <tbody>${rows.join('')}<tr class="tot"><td class="p">TOTAL</td><td class="rs">${rs(total)}</td><td class="ps">${ps(total)}</td></tr></tbody>
    </table>
    <div class="field"><b>Rupees in Words</b><span class="v">${esc(rupeesInWords(total))}</span></div>
    <div class="sign"><div>Manager</div><div>Received by</div></div>
    ${v.no ? `<div class="no">Ref: ${esc(v.no)}</div>` : ''}
  </div></body></html>`
}

export function printCashVoucher(v: CashVoucher) {
  const frame = document.createElement('iframe')
  frame.title = 'Cash Payment Voucher'
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.onload = () => {
    const w = frame.contentWindow
    if (!w) return frame.remove()
    w.onafterprint = () => setTimeout(() => frame.remove(), 500)
    w.focus()
    w.print()
  }
  frame.srcdoc = cashVoucherHtml(v)
  document.body.append(frame)
}

/** A saved cash payment (manual voucher) as a printable voucher. */
export function voucherFromEntry(v: { id: string; date: string; amount: number; drLedger?: string; narration?: string; paidTo?: string; cashReg?: { particulars: string; remark?: string } }, outlet?: string): CashVoucher {
  const particulars = v.cashReg?.particulars ?? (v.narration || v.drLedger || '').replace(/ \((entered at the POS|Central Kitchen cash[^)]*)\)$/, '').replace(/^Petty expense: /, '')
  return {
    no: v.id, date: v.date, outlet, head: v.drLedger ?? '',
    paidTo: v.paidTo ?? '',
    lines: [{ particulars: particulars + (v.cashReg?.remark ? ` · ${v.cashReg.remark}` : ''), amount: v.amount }],
  }
}

/** Print the voucher for a saved cash payment, by its id. Returns false if it is not found. */
export function printSavedVoucher(id: string, outlet?: string): boolean {
  const v = manualVouchersNow().find((m) => m.id === id)
  if (!v) return false
  printCashVoucher(voucherFromEntry(v, outlet))
  return true
}
