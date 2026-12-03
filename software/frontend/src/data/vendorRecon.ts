import type { Voucher } from './books'
import { groupOf, ledgerKey, type CustomLedger } from './ledgerStore'

// Vendor ledger reconciliation: each vendor's bills (credited to the vendor) and payments (debited to the vendor),
// with the running balance, which bills are still open (payments settle the oldest bills first) and how long
// each has been due. Every vendor ledger counts, including vendors paid without an uploaded bill.

export type VendorLine = { date: string; type: string; ref: string; narration: string; bill: number; paid: number; balance: number; voucherId: string; branch: string }
export type OpenBill = { date: string; ref: string; amount: number; open: number; days: number }
export type VendorStatement = {
  ledger: string; opening: number; lines: VendorLine[]; billed: number; paid: number; balance: number
  open: OpenBill[]; ageing: { d30: number; d60: number; d90: number; over90: number }; advance: number; last: string
}

const r2 = (n: number) => Math.round(n * 100) / 100
const daysBetween = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000))

export function vendorStatements(vouchers: Voucher[], custom: CustomLedger[], asOn: string): VendorStatement[] {
  const by = new Map<string, { ledger: string; moves: { v: Voucher; bill: number; paid: number }[] }>()
  for (const c of custom) if (c.group === 'creditors') by.set(ledgerKey(c.name), { ledger: c.name, moves: [] })
  for (const v of vouchers) {
    if (v.cancelled || v.date > asOn) continue
    for (const p of v.postings) {
      if (p.group !== 'creditors' && groupOf(p.ledger, custom) !== 'creditors') continue
      const k = ledgerKey(p.ledger)
      const s = by.get(k) ?? { ledger: p.ledger, moves: [] }
      s.moves.push({ v, bill: p.cr, paid: p.dr })
      by.set(k, s)
    }
  }
  const out: VendorStatement[] = []
  for (const [k, s] of by) {
    const opening = r2(-(custom.find((c) => ledgerKey(c.name) === k)?.opening ?? 0)) // a credit opening is what we owe
    let bal = opening
    const moves = s.moves.sort((a, b) => a.v.date.localeCompare(b.v.date) || a.v.no - b.v.no)
    const lines: VendorLine[] = moves.map((m) => {
      bal = r2(bal + m.bill - m.paid)
      return { date: m.v.date, type: m.v.type, ref: m.v.refNo ?? '', narration: m.v.narration ?? '', bill: r2(m.bill), paid: r2(m.paid), balance: bal, voucherId: m.v.id, branch: m.v.branch }
    })
    // Payments settle the oldest bills first (the opening balance counts as the oldest bill).
    const bills: OpenBill[] = [...(opening > 0 ? [{ date: '', ref: 'Opening balance', amount: opening, open: opening, days: 0 }] : []),
      ...lines.filter((l) => l.bill > 0).map((l) => ({ date: l.date, ref: l.ref || l.type, amount: l.bill, open: l.bill, days: daysBetween(l.date, asOn) }))]
    let pay = r2(lines.reduce((t, l) => t + l.paid, 0) + (opening < 0 ? -opening : 0))
    for (const b of bills) { const use = Math.min(b.open, pay); b.open = r2(b.open - use); pay = r2(pay - use) }
    const open = bills.filter((b) => b.open > 0.004)
    const age = (lo: number, hi: number) => r2(open.filter((b) => b.days >= lo && b.days <= hi).reduce((t, b) => t + b.open, 0))
    out.push({
      ledger: s.ledger, opening, lines, billed: r2(lines.reduce((t, l) => t + l.bill, 0)), paid: r2(lines.reduce((t, l) => t + l.paid, 0)), balance: bal,
      open, ageing: { d30: age(0, 30), d60: age(31, 60), d90: age(61, 90), over90: age(91, 1e9) }, advance: pay > 0.004 ? pay : 0,
      last: lines[lines.length - 1]?.date ?? '',
    })
  }
  return out.filter((s) => s.lines.length || s.opening).sort((a, b) => b.balance - a.balance)
}
