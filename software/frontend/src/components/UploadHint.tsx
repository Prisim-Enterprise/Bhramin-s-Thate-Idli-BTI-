import { Link } from 'react-router-dom'
import { Info } from 'lucide-react'

// A small note beside each upload button: what to upload here, and where the other files go.
// All the wording lives here, so every page says the same thing.

type Place = { what: string; page: string; to: string }
const PAGES = {
  accounting: { page: 'Accounting', to: '/admin/accounting' },
  bills: { page: 'OCR Bill Inbox', to: '/admin/accounting/bills' },
  reconcile: { page: 'Reconcile', to: '/admin/accounting/reconcile' },
  mobikwik: { page: 'Mobikwik', to: '/admin/accounting/mobikwik' },
  bank: { page: 'Gateway of Tally → Banking (N) → the bank → Alt+O', to: '/admin/accounting/tally' },
  odc: { page: 'ODC Entries', to: '/admin/accounting/odc' },
} as const
const go = (what: string, p: keyof typeof PAGES): Place => ({ what, ...PAGES[p] })

export const UPLOAD_GUIDE = {
  accounting: {
    here: 'Imprest Book (one per outlet, per day) and the Cash Book, saved from Tally as PDF or Excel. You can pick several at once.',
    not: [go('Supplier bills', 'bills'), go('Swiggy / Zomato statements', 'reconcile'), go('Mobikwik reports', 'mobikwik'), go('Bank statements', 'bank')],
  },
  billPhoto: {
    here: 'A photo or scan of a handwritten supplier bill (English or Kannada). 10 a day. A printed PDF or an Excel bill: use “Upload PDF / Excel bill” instead.',
    not: [go('Imprest Book / Cash Book', 'accounting'), go('Catering or outside-cook bills', 'odc')],
  },
  billPdf: {
    here: 'A printed supplier bill as PDF, or a bill sent as Excel / CSV. Swiggy and Zomato tax invoices: upload, but don’t post.',
    not: [go('Imprest Book / Cash Book', 'accounting'), go('Swiggy / Zomato payout statements', 'reconcile'), go('Catering or outside-cook bills', 'odc')],
  },
  reconcile: {
    here: 'The weekly payout statement: Swiggy annexure (Excel), Zomato settlement report (Excel) or Rapido statement. For Swiggy, pick the outlet first.',
    not: [go('Swiggy / Zomato tax invoices', 'bills'), go('Mobikwik reports', 'mobikwik'), go('Bank statements', 'bank')],
  },
  mobikwik: {
    here: 'The Mobikwik Settlement report (best: it also matches the bank) or Transactions report, as Excel. CSV or PDF also work.',
    not: [go('Bank statements', 'bank'), go('Imprest Book', 'accounting')],
  },
  bank: {
    here: 'The bank statement for this bank account only (PDF or Excel). Overlapping dates are fine: lines already uploaded are skipped.',
    not: [go('Mobikwik reports', 'mobikwik'), go('Swiggy / Zomato statements', 'reconcile')],
  },
  zomato: {
    here: 'Zomato’s weekly Settlement Report exactly as downloaded (Excel; CSV or PDF also work). Don’t open and save it first.',
    not: [go('Swiggy annexures', 'reconcile'), go('Zomato tax invoices', 'bills')],
  },
  odc: {
    here: 'A catering invoice you raised, or a bill from an outside cook or kitchen (PDF or Excel). It fills the entry for you to check.',
    not: [go('Regular supplier bills', 'bills')],
  },
} satisfies Record<string, { here: string; not: Place[] }>

export default function UploadHint({ kind, className = '' }: { kind: keyof typeof UPLOAD_GUIDE; className?: string }) {
  const g = UPLOAD_GUIDE[kind]
  return (
    <div data-testid="upload-hint" className={`flex gap-2 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-left text-xs leading-relaxed text-sky-900 ${className}`}>
      <Info size={14} className="mt-0.5 shrink-0 text-sky-600" />
      <div className="min-w-0">
        <p><b>Upload here:</b> {g.here}</p>
        {g.not.length > 0 && (
          <p className="mt-0.5 text-sky-800">
            <b>Not here:</b>{' '}
            {g.not.map((n, i) => (
              <span key={n.what}>{i ? ' · ' : ''}{n.what} → <Link to={n.to} className="font-semibold underline underline-offset-2 hover:text-sky-950">{n.page}</Link></span>
            ))}
          </p>
        )}
      </div>
    </div>
  )
}
