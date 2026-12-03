import type { LocalBill } from '../data/posStore'
import { branchName } from '../data/mock'
import { CHANNEL_NAME, exclAmounts } from '../data/posRules'

// Prints a bill on a receipt printer (58 or 80 mm) through the browser's own print window.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const rupees = (paise: number) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pct = (hundredths: number) => `${hundredths / 100}%`

export type PrintOptions = { paper: 58 | 80; kitchenSlip: boolean; copy: boolean; demo: boolean }

export function receiptHtml({ bill, cancel }: LocalBill, o: PrintOptions): string {
  const t = bill.totals, s = bill.seller
  const excl = exclAmounts(bill.lines, t)
  const unit = bill.gstMode === 'included' ? ' incl. GST' : '' // the menu price, beside an amount without GST
  const row = (a: string, b: string, cls = '') => `<tr class="${cls}"><td>${esc(a)}</td><td class="r">${esc(b)}</td></tr>`
  const when = new Date(bill.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  const app = bill.channel && bill.channel !== 'counter' ? CHANNEL_NAME[bill.channel] : ''
  const type = app ? `${app} order${bill.orderRef ? ` #${bill.orderRef}` : ''}` : bill.type === 'dinein' ? 'Dine in' : 'Takeaway'
  const mark = `${o.demo ? '<p class="mark">DEMO – NOT A BILL</p>' : ''}${cancel ? '<p class="mark">CANCELLED</p>' : ''}`
  const modes = { cash: 'Cash', upi: 'UPI', card: 'Card' } as const

  const receipt = `<section>${mark}
    <h1>${esc(s.business)}</h1>
    <p class="c">${esc(branchName(bill.branch))}<br>${esc(s.address)}${s.phone ? `<br>Ph: ${esc(s.phone)}` : ''}</p>
    <p class="c">GSTIN: ${esc(s.gstin)}${s.fssai ? `<br>FSSAI: ${esc(s.fssai)}` : ''}</p>
    <p class="c b">TAX INVOICE${o.copy ? ' (REPRINT)' : ''}</p>
    <p class="token">Token ${esc(bill.token)}</p>
    <p>Bill: ${esc(bill.no)}<br>${esc(when)}<br>${type}${s.sac ? `<br>SAC: ${esc(s.sac)}` : ''}</p>
    <table><tr class="line b"><td>Item</td><td class="r">Item Amount (excl)</td></tr>
      ${bill.lines.map((l, i) => `<tr><td>${esc(l.name)}<br><small>${l.qty} × ${rupees(l.price)}${unit}</small></td><td class="r">${rupees(excl[i])}</td></tr>`).join('')}
    </table>
    <table class="line">
      ${row('Item Amount (excl)', rupees(t.taxable - (t.container ?? 0) + (t.discountExcl ?? 0)), 'b')}
      ${t.discountExcl ? row(`Less discount (excl)${bill.discountNote ? ` · ${bill.discountNote}` : ''}`, '-' + rupees(t.discountExcl)) : ''}
      ${t.container ? row('Container charges (parcel, excl)', rupees(t.container)) : ''}
      ${row(`CGST ${pct(bill.gstRate / 2)}`, rupees(t.cgst))}${row(`SGST ${pct(bill.gstRate / 2)}`, rupees(t.sgst))}
      ${t.roundOff ? row('Round off', rupees(t.roundOff)) : ''}
      ${row('TOTAL', '₹' + rupees(t.total), 'total')}
    </table>
    <table class="line">
      ${(['cash', 'upi', 'card'] as const).filter((m) => bill.pay[m]).map((m) => row(modes[m], rupees(bill.pay[m]))).join('')}
      ${bill.given > bill.pay.cash ? row('Cash received', rupees(bill.given)) + row('Change', rupees(bill.given - bill.pay.cash)) : ''}
      ${app ? row(`Paid to ${app}`, rupees(t.total)) : ''}
    </table>
    ${cancel ? `<p>Cancelled: ${esc(cancel.reason)}</p>` : ''}
    <p class="c">${esc(s.footer)}</p>${mark}</section>`

  const slip = o.kitchenSlip && !cancel && !o.copy ? `<section class="next">${o.demo ? '<p class="mark">DEMO</p>' : ''}
    <p class="c b">KITCHEN · ${type}</p><p class="token">Token ${esc(bill.token)}</p><p class="c">${esc(when)}</p>
    <table class="line big">${bill.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="r b">× ${l.qty}</td></tr>`).join('')}</table></section>` : ''

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(bill.no)}</title><style>
    @page { size: ${o.paper}mm auto; margin: 0 }
    * { box-sizing: border-box } body { margin: 0; color: #000; font: 12px/1.35 Arial, sans-serif }
    section { width: ${o.paper}mm; padding: 3mm ${o.paper === 58 ? 2 : 4}mm } .next { break-before: page }
    h1 { margin: 0; text-align: center; font-size: 15px } p { margin: 4px 0; overflow-wrap: anywhere }
    table { width: 100%; border-collapse: collapse } td { padding: 1px 0; vertical-align: top } .line, .line td { border-top: 1px dashed #000 }
    table.line td { border-top: 0 } .r { padding-left: 6px; text-align: right; white-space: nowrap } .c { text-align: center } .b { font-weight: 700 }
    .token { margin: 6px 0; text-align: center; font-size: 22px; font-weight: 700 } .total td { font-size: 15px; font-weight: 700; padding: 3px 0 }
    .mark { border: 2px solid #000; padding: 3px; text-align: center; font-weight: 700 } .big td { padding: 3px 0; font-size: 15px }
  </style></head><body>${receipt}${slip}</body></html>`
}

export function printBill(bill: LocalBill, options: PrintOptions) {
  const frame = document.createElement('iframe')
  frame.title = 'Receipt'
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.onload = () => {
    const w = frame.contentWindow
    if (!w) return frame.remove()
    w.onafterprint = () => setTimeout(() => frame.remove(), 500)
    w.focus()
    w.print()
  }
  frame.srcdoc = receiptHtml(bill, options)
  document.body.append(frame)
}
