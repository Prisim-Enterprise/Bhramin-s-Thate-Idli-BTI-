import { useEffect } from 'react'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { useBankLines } from './banking'
import { useSalesEntries } from './posDays'
import { payoutCredit, saveSettlement, statementRow, usePartnerTerms, useSettlements } from './settlements'

/**
 * Swiggy / Zomato / Rapido payouts in the bank: a credit from the partner for a statement's net receipts (or with its UTR)
 * fills "received" by itself. Runs wherever the two meet (Reconcile, the partner pages, Bank Reconciliation), so it
 * doesn't matter whether the statement or the bank statement was uploaded first.
 */
export function useMatchPartnerPayouts() {
  const { can } = useApp()
  const by = useAuth().email ?? 'Demo user'
  const canEdit = can('accounts', 'create') || can('accounts', 'edit')
  const entries = useSalesEntries().entries
  const all = useSettlements()
  const terms = usePartnerTerms()
  const bankLines = useBankLines()
  useEffect(() => {
    if (!canEdit) return
    const taken = new Set(all.map((s) => s.bankLineId).filter(Boolean) as string[])
    for (const s of all) {
      if (s.received != null || s.bankLineId) continue
      const net = statementRow(s.partner, s.branch, s.date, entries, s, terms).net
      const l = payoutCredit(s, net, bankLines, taken)
      if (!l) continue
      taken.add(l.id)
      saveSettlement({ ...s, received: l.deposit, receivedOn: l.date, utr: s.utr ?? (l.ref || undefined), bankLineId: l.id, receivedFrom: l.ledger, updatedBy: by, updatedAt: new Date().toISOString() }, by)
    }
  }, [bankLines.length, all.length, canEdit]) // eslint-disable-line react-hooks/exhaustive-deps
}
