import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import SyncBadge from './SyncBadge'
import AdminNav, { allSideLinks } from './AdminNav'
import AccountMenu from './AccountMenu'
import StockAlerts from './StockAlerts'
import { DashboardsOffBanner } from './DashboardsOff'
import {
  ScanLine, BookOpenCheck, ClipboardList, Warehouse, ShoppingCart, Store, IndianRupee, Receipt, PackagePlus, MinusCircle, Wallet, Scale, Calculator, Library, ChefHat, Menu, X, LogOut, CreditCard, FileCheck2, type LucideIcon, Truck, PanelLeftClose, PanelLeftOpen, Landmark, FolderOpen, Banknote, Package, ReceiptIndianRupee, CalendarClock, FileSpreadsheet } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { usePos, usePosSync } from '../data/posStore'
import { usePosBooksSync } from '../data/posBooks'
import { IS_DEMO } from '../config'
import Logo from './Logo'
import { hotelOpens } from '../data/hotel'
import { ALL_BRANCHES, branchName, type Action, type ModuleId } from '../data/mock'
import { seesTakings, takingsPage } from '../data/access'

export type NavItem = {
  to: string; label: string; icon: LucideIcon; module: ModuleId
  anyOf?: ModuleId[] // shown if the role can view any of these
  central?: boolean  // Central Kitchen logins only: company-wide, so never shown at an outlet
  big?: boolean      // rendered as a large button
}
/** Can this role open the nav item (and does its hotel have that part of PRISIM)? */
export const canSee = (i: NavItem, can: (m: ModuleId, a?: Action) => boolean) => hotelOpens(i.to) && (!takingsPage(i.to) || seesTakings(can)) && (i.anyOf ?? [i.module]).some((m) => can(m))
export type NavGroup = { section: string; items: NavItem[] }



// Sidebar "big buttons". Each opens a page of large tiles (see pages/admin/Hub.tsx).
export type HubItem = NavItem & { desc: string }
export type HubId = 'accounting' | 'kitchen'
export const HUBS: Record<HubId, { label: string; icon: LucideIcon; to: string; subtitle: string; items: HubItem[] }> = {
  accounting: {
    label: 'Accounting', icon: Calculator, to: '/admin/accounting', subtitle: 'Pick a report to open it',
    items: [
      { to: '/admin/accounting/tally', label: 'Gateway of Tally', icon: Library, module: 'accounts', desc: 'Company, ledgers, vouchers and Day Book, Tally style' },
      { to: '/admin/accounting/books?book=cash&cash=Cash', label: 'Cash Book', icon: Banknote, module: 'accounts', central: true, desc: 'Head-office cash from the Tally Cash Book, day by day' },
      { to: '/admin/accounting/pnl', label: 'Profit & Loss', icon: Scale, module: 'accounts', desc: 'Did we make money this month?' },
      { to: '/admin/accounting/sales', label: 'Sales Report', icon: IndianRupee, module: 'sales', desc: 'How much each outlet sold' },
      { to: '/admin/accounting/expenses', label: 'Expenses Report', icon: Receipt, module: 'expenses', desc: 'Where the money went' },
      { to: '/admin/accounting/purchases', label: 'Purchases Report', icon: PackagePlus, module: 'purchase', desc: 'What we bought and still owe' },
      { to: '/admin/accounting/vendors', label: 'Vendors', icon: Truck, module: 'purchase', desc: 'Every vendor and how much we bought from each' },
      { to: '/admin/accounting/costing', label: 'Food Cost Report', icon: BookOpenCheck, module: 'accounts', desc: 'Ingredient cost vs selling price' },
      { to: '/admin/accounting/salary', label: 'Salary Report', icon: Wallet, module: 'salary', desc: "This month's staff salaries" },
      { to: '/admin/accounting/deductions', label: 'Deductions Report', icon: MinusCircle, module: 'deductions', desc: 'PF, ESI and other cuts explained' },
      { to: '/admin/accounting/bills', label: 'OCR Bill Inbox', icon: ScanLine, module: 'ocr', desc: 'Check bills read by OCR' },
      { to: '/admin/accounting/documents', label: 'Documents', icon: FolderOpen, module: 'accounts', desc: 'Every uploaded bill and statement, by day, week or month' },
      { to: '/admin/accounting/sales-entry', label: 'Sales Entry', icon: ReceiptIndianRupee, module: 'accounts', desc: 'Every sale (Imprest Book and POS): the calculation, the books entry, and the cash and Mobikwik checks' },
      { to: '/admin/accounting/ck-cash', label: 'CK Cash Book', icon: Banknote, module: 'accounts', central: true, desc: 'Central Kitchen cash, line by line, with the outlet each payment was for' },
      { to: '/admin/accounting/provisions', label: 'Provisions', icon: CalendarClock, module: 'accounts', desc: 'Month-end provision entries by hand: book the expense now, pay it later' },
      { to: '/admin/pos/gstr1', label: 'GSTR-1 (POS)', icon: FileSpreadsheet, module: 'accounts', central: true, desc: 'POS bills for the GST return: B2C, Swiggy / Zomato orders, SAC summary, documents issued' },
      { to: '/admin/accounting/odc', label: 'ODC Entries', icon: ChefHat, module: 'accounts', desc: 'Outdoor catering sold and food from outside cooks, with or without 5% GST' },
      { to: '/admin/accounting/containers', label: 'Container Charges', icon: Package, module: 'accounts', desc: 'Parcel container charges: outlet vs Swiggy/Zomato, and the 5% GST' },
      { to: '/admin/accounting/mobikwik', label: 'Mobikwik', icon: CreditCard, module: 'sales', desc: 'Cash, UPI and card taken at the counter' },
      { to: '/admin/accounting/swiggy', label: 'Swiggy', icon: Store, module: 'accounts', desc: 'Swiggy sales, what Swiggy kept, payouts received' },
      { to: '/admin/accounting/zomato', label: 'Zomato', icon: Store, module: 'accounts', desc: 'Zomato sales, what Zomato kept, payouts received' },
      { to: '/admin/accounting/rapido', label: 'Rapido', icon: Store, module: 'accounts', desc: 'Rapido sales, what Rapido kept, payouts received' },
      { to: '/admin/accounting/reconcile', label: 'Reconcile', icon: FileCheck2, module: 'accounts', desc: 'Partner payouts: deductions approved, receipts matched' },
      { to: '/admin/accounting/aggregator', label: 'Aggregator Reconciliation', icon: Landmark, module: 'accounts', central: true, desc: 'Zomato: what is owed, what reached the bank, the difference' },
    ],
  },
  kitchen: {
    label: 'Kitchen Manager', icon: ChefHat, to: '/admin/kitchen', subtitle: 'Indents from outlets, stock in the central kitchen, and orders to vendors',
    items: [
      { to: '/admin/kitchen/centre', label: 'Centre Kitchen', icon: ChefHat, module: 'indent', central: true, desc: 'Goods in and out, indents and stock' },
      { to: '/admin/kitchen/indents', label: 'Branch Indents', icon: ClipboardList, module: 'indent', desc: 'What outlets have asked for' },
      { to: '/admin/kitchen/storage', label: 'Storage / Stock', icon: Warehouse, module: 'indent', central: true, desc: 'What we have in the kitchen' },
      { to: '/admin/kitchen/purchase-orders', label: 'Purchase Orders', icon: ShoppingCart, module: 'purchase', desc: 'Orders placed with vendors' },
    ],
  },
}

// Every page in the dashboard sidebar (see AdminNav), used to pick a role's first page after sign-in.
export const ADMIN_NAV: NavGroup[] = [{ section: '', get items() { return allSideLinks() as NavItem[] } }]

// The Centre Kitchen Dashboard's look. (The Control Panel is a separate app with its own look: control-panel/frontend.)
const PORTALS = {
  admin: {
    name: 'Centre Kitchen Dashboard', home: '/admin', nav: ADMIN_NAV,
    aside: 'bg-[#2f1f13]', logo: 'bg-[#7a5232]', active: 'bg-white/15 text-white', chip: 'bg-[#f8f1e8] text-[#7a5232]',
  },

}

export default function Layout({ children }: { children: ReactNode }) {
  const { can, role, outlet, hotel } = useApp()
  const auth = useAuth()
  usePosSync(auth.email, outlet, can('sales'))
  // POS sales into the books: company-wide, so only a Central Kitchen login with accounts rights keeps them posted.
  const pos = usePos()
  usePosBooksSync(!outlet && can('accounts', 'edit') && can('sales'), pos.config, auth.email ?? (pos.loaded ? 'Demo user' : null))
  const [open, setOpen] = useState(false)
  // Desktop only: tuck the sidebar away to a slim strip of icons, for more room (e.g. Tally screens). Remembered per browser.
  const [slim, setSlimState] = useState(() => { try { return localStorage.getItem('prisim.sidebarSlim') === '1' } catch { return false } })
  const setSlim = (v: boolean) => { setSlimState(v); try { localStorage.setItem('prisim.sidebarSlim', v ? '1' : '0') } catch { /* ignore */ } }
  const navigate = useNavigate()
  // An outlet login sees its own outlet's name; the Central Kitchen sees the full dashboard's.
  const p = outlet ? { ...PORTALS.admin, name: `${branchName(outlet)} Dashboard` } : PORTALS.admin
  const close = () => setOpen(false)
  // The hotel's short name (a long one shows as its code, e.g. BTI) and where this login works.
  const shortName = hotel ? (hotel.name.length <= 14 ? hotel.name : hotel.id.toUpperCase()) : 'BTI'
  const place = outlet ? branchName(outlet) : ALL_BRANCHES.some((b) => b.id === 'CK') ? 'Centre Kitchen' : 'Head Office'

  return (
    <div className="flex min-h-screen">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 transform flex-col overflow-y-auto px-3 py-4 transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${slim ? 'lg:w-[76px] lg:px-2' : ''} ${p.aside} ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        {/* Logo, the hotel and the place, and the button that slides the panel in or out (desktop). */}
        <div className={`mb-5 flex items-center gap-2.5 border-b border-white/10 pb-4 ${slim ? 'lg:flex-col lg:gap-3' : ''}`}>
          <Link to={p.home} className="flex min-w-0 flex-1 items-center gap-2.5" title={hotel?.name ?? p.name}>
            <Logo size={slim ? 40 : 44} />
            <span className={`min-w-0 ${slim ? 'lg:hidden' : ''}`}>
              <span className="block truncate text-lg font-bold leading-tight text-white">{shortName}</span>
              <span className="block truncate text-xs text-zinc-400">{place}</span>
            </span>
          </Link>
          <button onClick={() => setSlim(!slim)} aria-label={slim ? 'Show the side panel' : 'Hide the side panel'} title={slim ? 'Show the side panel' : 'Hide the side panel'}
            className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-300 ring-1 ring-white/15 hover:bg-white/10 hover:text-white lg:grid">
            {slim ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
          <button className="text-slate-400 lg:hidden" onClick={close} aria-label="Close menu"><X size={18} /></button>
        </div>

        <AdminNav slim={slim} onPick={close} />

        <div className="mt-4 space-y-1 border-t border-white/10 pt-3">
          <button onClick={async () => { if (await auth.signOut()) navigate('/') }} title="Sign out"
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white ${slim ? 'lg:justify-center lg:px-0' : ''}`}>
            <LogOut size={16} className="shrink-0" /> <span className={slim ? 'lg:hidden' : ''}>Sign out</span>
          </button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={close} />}

      <div className="flex min-w-0 flex-1 flex-col">
        {role === 'admin' && <DashboardsOffBanner />}
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur lg:px-6">
          <button className="text-slate-600 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <span className={`hidden rounded-md px-2 py-0.5 text-xs font-semibold sm:inline ${p.chip}`}>{p.name}</span>
          <span className="hidden text-sm text-slate-500 md:inline">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
          {IS_DEMO && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Demo · sample data</span>}
          <div className="ml-auto flex items-center gap-3">
            <SyncBadge />
            <StockAlerts />
            <AccountMenu />
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  )
}
