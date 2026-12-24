import type { PosShiftRow } from '../lib/api'

// Cashier shifts, checked: what each cashier's drawer should hold at the close against what they counted.
// Kept free of stores so it can be tested on its own. Money is in paise.
//
// The cash stays in the drawer between shifts, so a shift starts from the count at the previous close on the same
// device that day; only the day's first shift has its opening cash typed. For each shift:
//   expected  = opening + cash taken on its POS bills − counter expenses paid out of the drawer during it
//   collected = counted − opening + paid out   (the cash this cashier took in, by their count)
//   difference = counted − expected            (below 0: short; above 0: excess)

export const SHIFT_TOL = 100 // ₹1: a rupee either way counts as agreeing

export type ShiftCheck = {
  shift: PosShiftRow
  opening: number | null // null: the count it carries on from is missing (that shift is still open, or not sent yet)
  cashIn: number; paidOut: number
  expected: number | null
  collected: number | null
  diff: number | null
  status: 'open' | 'agrees' | 'short' | 'excess' | 'unknown'
}

/** paidOut: paise paid out of the drawer during a shift (counter expenses tagged with it). */
export function shiftChecks(rows: PosShiftRow[], paidOut: (shiftId: string) => number): ShiftCheck[] {
  const sorted = [...rows].sort((a, b) => a.openedAt.localeCompare(b.openedAt))
  const lastCount = new Map<string, number | null>() // per outlet, device and day: the count at the latest close
  return sorted.map((shift) => {
    const device = `${shift.branch} ${shift.register} ${shift.date}`
    const opening = shift.opening ?? (lastCount.has(device) ? lastCount.get(device)! : null)
    lastCount.set(device, shift.closedAt ? shift.counted : null)
    const cashIn = shift.sums?.cash ?? 0
    const out = paidOut(shift.id)
    const expected = opening === null ? null : opening + cashIn - out
    if (!shift.closedAt || shift.counted === null) return { shift, opening, cashIn, paidOut: out, expected, collected: null, diff: null, status: 'open' }
    if (expected === null || opening === null) return { shift, opening, cashIn, paidOut: out, expected, collected: null, diff: null, status: 'unknown' }
    const diff = shift.counted - expected
    return {
      shift, opening, cashIn, paidOut: out, expected, collected: shift.counted - opening + out, diff,
      status: Math.abs(diff) <= SHIFT_TOL ? 'agrees' : diff < 0 ? 'short' : 'excess',
    }
  })
}
