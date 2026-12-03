import type { Data } from '@bti/data/analytics'
import { BRANCHES } from '@bti/data/mock'
import { pettyLines } from '@bti/data/petty'
import type { VoiceNote } from '@bti/data/voiceNotes'
import type { Settlement } from '@bti/data/settlements'

// What every part of the app holds right now, worked out from the saved data itself (works with or without the cloud).
// Used by the Control Panel: "Data from each branch" and "Whole app".

const latest = (xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort().pop() ?? null

export type BranchPulse = {
  b: (typeof BRANCHES)[number]
  books: number; lastBook: string | null
  posDays: number; lastPos: string | null
  bills: number; lastBill: string | null
  petty: number; lastPetty: string | null
  misk: number; miskWaiting: number; lastMisk: string | null
  odc: number; ckCash: number
  lastAny: string | null
}

export function branchPulse(d: Data, voices: VoiceNote[]): BranchPulse[] {
  return BRANCHES.map((b) => {
    const days = d.entries.filter((e) => e.branch === b.id)
    const pos = d.manual.filter((m) => m.pos && !m.cancelled && m.branch === b.id)
    const bills = d.bills.filter((x) => x.branch === b.id)
    const petty = pettyLines(d, { branch: b.id }).filter((l) => !l.voucherId || !d.manual.find((m) => m.id === l.voucherId)?.cashReg)
    const misk = voices.filter((v) => v.branch === b.id)
    const odc = d.manual.filter((m) => m.odc && !m.cancelled && m.branch === b.id)
    const ck = d.manual.filter((m) => m.cashReg && !m.cancelled && m.branch === b.id)
    const lastBook = latest(days.map((e) => e.date)), lastPos = latest(pos.map((m) => m.date)), lastBill = latest(bills.map((x) => x.uploadedAt || x.date))
    const lastPetty = latest(petty.map((l) => l.at || l.date)), lastMisk = latest(misk.map((v) => v.at))
    return {
      b, books: days.length, lastBook, posDays: pos.length, lastPos, bills: bills.length, lastBill, petty: petty.length, lastPetty,
      misk: misk.length, miskWaiting: misk.filter((v) => v.status === 'new').length, lastMisk, odc: odc.length, ckCash: ck.length,
      lastAny: latest([lastBook, lastPos, lastBill, lastPetty, lastMisk, latest(odc.map((m) => m.addedAt)), latest(ck.map((m) => m.addedAt))]),
    }
  })
}

/** Records behind each page of the app: how many, and when the last one was added. */
export function pageRecords(d: Data, voices: VoiceNote[], settlements: Settlement[]): Record<string, { n: number; what: string; last: string | null; alert?: string }> {
  const m = d.manual.filter((v) => !v.cancelled)
  const set = (xs: { addedAt?: string; date?: string }[], what: string, alert?: string) => ({ n: xs.length, what, last: latest(xs.map((x) => x.addedAt ?? x.date)), alert })
  const partner = (p: string) => settlements.filter((s) => s.partner === p).map((s) => ({ addedAt: s.addedAt }))
  const pos = m.filter((v) => v.pos)
  const petty = pettyLines(d)
  const waiting = voices.filter((v) => v.status === 'new').length
  const billsWaiting = d.bills.filter((b) => !b.voucherId || !d.manual.some((x) => x.id === b.voucherId)).length
  return {
    '/admin/pos': set(pos, 'outlet-days of POS sales in the books'),
    '/admin/petty-expenses': { n: petty.length, what: 'petty expenses', last: latest(petty.map((l) => l.at || l.date)) },
    '/admin/misk': { n: voices.length, what: 'voice messages', last: latest(voices.map((v) => v.at)), alert: waiting ? `${waiting} waiting` : undefined },
    '/admin/accounting/purchases': set(m.filter((v) => v.type === 'Purchase'), 'purchase vouchers'),
    '/admin/accounting/tally': set(m, 'vouchers, ' + d.custom.length + ' ledgers'),
    '/admin/accounting/sales-entry': { n: d.entries.length + pos.length, what: 'sales days (Imprest Book + POS)', last: latest([...d.entries.map((e) => e.savedAt), ...pos.map((v) => v.addedAt)]) },
    '/admin/accounting/ck-cash': set(m.filter((v) => v.cashReg), 'cash lines entered'),
    '/admin/accounting/odc': set(m.filter((v) => v.odc), 'ODC entries'),
    '/admin/accounting/provisions': { ...set(m.filter((v) => v.provision), 'provisions'), alert: (() => { const n = m.filter((v) => v.provision?.status === 'open').length; return n ? `${n} open` : undefined })() },
    '/admin/accounting/bills': { ...set(d.bills.map((b) => ({ addedAt: b.uploadedAt || b.date })), 'bills uploaded'), alert: billsWaiting ? `${billsWaiting} not posted` : undefined },
    '/admin/accounting/swiggy': { ...set(partner('swiggy'), 'statements') },
    '/admin/accounting/zomato': { ...set(partner('zomato'), 'statements') },
    '/admin/accounting/rapido': { ...set(partner('rapido'), 'statements') },
    '/admin/accounting/mobikwik': { ...set(partner('mobikwik'), 'statements') },
  }
}
