import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  Boxes, Briefcase, Calculator, ChefHat, ChevronDown, ChevronRight, Clock, ClipboardCheck, Contact, FileBarChart, Globe, LayoutDashboard,
  LayoutGrid, ListChecks, Wallet, Megaphone, PackageSearch, Receipt, Store, UtensilsCrossed, type LucideIcon,
  PackageCheck, Settings2, Mic, ShoppingBag, Truck, CookingPot, ScanLine,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { accountingOnly, type ModuleId } from '../data/mock'
import { HUBS } from './Layout'
import { hotelOpens } from '../data/hotel'
import { seesTakings, takingsPage } from '../data/access'
import type { Action } from '../data/mock'

// Sidebar of the Centre Kitchen Dashboard: single tabs, sections and groups that fold open.
export type SideLink = { to: string; label: string; icon: LucideIcon; module: ModuleId; anyOf?: ModuleId[]; central?: boolean; badge?: string }
export type SideEntry =
  | ({ kind: 'link' } & SideLink)
  | { kind: 'heading'; label: string } // a section title, shown only when something under it is
  | { kind: 'group'; label: string; icon: LucideIcon; items: SideLink[] }

const hubItems = (id: 'accounting' | 'kitchen', overview: string): SideLink[] => [
  { to: HUBS[id].to, label: overview, icon: LayoutGrid, module: HUBS[id].items[0].module, anyOf: HUBS[id].items.map((i) => i.module) },
  ...HUBS[id].items.map((i) => ({ to: i.to, label: i.label, icon: i.icon, module: i.module, central: i.central })),
]

// Built on first use: this file and Layout import each other, so HUBS isn't ready while files are still loading.
// Sections: Operations (selling), Inventory & Supply (buying and stock), Finance (money and reports), Growth.
let cached: SideEntry[] | null = null
export const adminSidebar = (): SideEntry[] => (cached ??= [
  { kind: 'link', to: '/admin', label: 'Dashboard', icon: LayoutDashboard, module: 'dashboard' },
  { kind: 'link', to: '/admin/branches', label: 'Branch Dashboards', icon: Store, module: 'dashboard' },
  { kind: 'heading', label: 'Operations' },
  { kind: 'link', to: '/admin/pos', label: 'POS Billing', icon: Calculator, module: 'sales' },
  { kind: 'link', to: '/admin/pos/setup', label: 'POS Setup', icon: Settings2, module: 'settings', central: true },
  { kind: 'link', to: '/admin/pos/food-cost', label: 'POS Food Cost', icon: CookingPot, module: 'sales', anyOf: ['sales', 'indent'], central: true },
  { kind: 'link', to: '/admin/live-orders', label: 'Live Orders', icon: Clock, module: 'sales' },
  { kind: 'link', to: '/admin/online-orders', label: 'Online Orders', icon: Globe, module: 'sales' },
  { kind: 'heading', label: 'Inventory & Supply' },
  { kind: 'link', to: '/admin/store-actions', label: 'Menu & Store Actions', icon: Receipt, module: 'sales' },
  { kind: 'link', to: '/admin/menu', label: 'Menu', icon: UtensilsCrossed, module: 'sales' },
  { kind: 'group', label: 'Indents & Kitchen', icon: ChefHat, items: hubItems('kitchen', 'Kitchen overview') },
  { kind: 'link', to: '/admin/accounting/bills', label: 'Vendor Bills', icon: ScanLine, module: 'ocr' },
  { kind: 'group', label: 'Inventory', icon: Boxes, items: [
    { to: '/admin/inventory/items', label: 'Inventory Items', icon: PackageCheck, module: 'indent', anyOf: ['indent', 'purchase'] },
    { to: '/admin/inventory/stock', label: 'Stock Summary', icon: PackageSearch, module: 'indent', anyOf: ['indent', 'purchase'] },
    { to: '/admin/inventory/closing', label: 'Closing Stock Tracker', icon: ListChecks, module: 'indent', anyOf: ['indent', 'purchase'] },
    { to: '/admin/inventory/po-approval', label: 'Purchase Order Approval', icon: ClipboardCheck, module: 'purchase' },
    { to: '/admin/inventory/pending-purchases', label: 'Pending Purchases', icon: Receipt, module: 'ocr', anyOf: ['ocr', 'purchase'] },
  ] },
  { kind: 'heading', label: 'Finance' },
  { kind: 'group', label: 'Expenses', icon: Wallet, items: [
    { to: '/admin/petty-expenses', label: 'Petty Expenses', icon: Receipt, module: 'expenses' },
    { to: '/admin/misk', label: 'Misk (voice messages)', icon: Mic, module: 'expenses', anyOf: ['expenses', 'sales'] },
    { to: '/admin/accounting/purchases', label: 'Purchases', icon: ShoppingBag, module: 'purchase' },
    { to: '/admin/accounting/vendors', label: 'Vendors', icon: Truck, module: 'purchase' },
  ] },
  // Purchases, Vendors (under Expenses) and Vendor Bills (above) are left out of the Accounting group here.
  { kind: 'group', label: 'Accounting', icon: Calculator, items: hubItems('accounting', 'All accounting').filter((i) => !/\/accounting\/(purchases|vendors|bills)$/.test(i.to)) },
  { kind: 'group', label: 'Reports & Analysis', icon: FileBarChart, items: [
    { to: '/admin/reports', label: 'Reports', icon: FileBarChart, module: 'dashboard' },
    { to: '/admin/management', label: 'Management', icon: Briefcase, module: 'dashboard' },
  ] },
  { kind: 'heading', label: 'Growth' },
  { kind: 'link', to: '/admin/marketing', label: 'Marketing Automation', icon: Megaphone, module: 'sales', badge: 'New' },
  { kind: 'link', to: '/admin/crm', label: 'CRM', icon: Contact, module: 'sales' },
])

/** Every link in the sidebar, in order (used to find a role's first page after sign-in). */
export const allSideLinks = (): SideLink[] => adminSidebar().flatMap((e) => (e.kind === 'link' ? [e] : e.kind === 'group' ? e.items : []))

/** May this login open the link? Company-wide pages stay with the Central Kitchen. */
export const canOpen = (l: SideLink, can: (m: ModuleId, a?: Action) => boolean, outlet: string | null) =>
  !(l.central && outlet) && hotelOpens(l.to) && (!takingsPage(l.to) || seesTakings(can)) && (l.anyOf ?? [l.module]).some((m) => can(m))

export default function AdminNav({ slim, onPick }: { slim: boolean; onPick: () => void }) {
  const { can: allowed, role, outlet } = useApp()
  const { pathname } = useLocation()
  const inGroup = (items: SideLink[]) => items.some((i) => pathname === i.to || (i.to !== '/admin' && pathname.startsWith(i.to + '/')))
  // Groups start open when you're on one of their pages; you can open or close the rest.
  const [open, setOpen] = useState<Record<string, boolean>>({})
  useEffect(() => {
    for (const e of adminSidebar()) if (e.kind === 'group' && inGroup(e.items)) setOpen((o) => (o[e.label] ? o : { ...o, [e.label]: true }))
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  const row = (active: boolean) =>
    `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition ${slim ? 'lg:justify-center lg:px-0' : ''} ${
      active ? 'bg-white font-semibold text-black shadow' : 'font-medium text-zinc-300 hover:bg-white/10 hover:text-white'}`
  const label = (text: string) => <span className={`min-w-0 flex-1 truncate text-left ${slim ? 'lg:hidden' : ''}`}>{text}</span>
  const link = (l: SideLink, child = false) => (
    <NavLink key={l.to} to={l.to} end={l.to === '/admin' || l.to === '/admin/pos' || l.to === HUBS.accounting.to || l.to === HUBS.kitchen.to} onClick={onPick} title={l.label}
      className={({ isActive }) => `${row(isActive)} ${child && !slim ? 'pl-9' : ''}`}>
      <l.icon size={child ? 15 : 17} strokeWidth={2.25} className="shrink-0" />{label(l.label)}
      {l.badge && <span className={`rounded bg-white/15 px-1.5 text-[10px] font-semibold text-zinc-200 ${slim ? 'lg:hidden' : ''}`}>{l.badge}</span>}
    </NavLink>
  )

  // An accounting-only login sees the Accounting group, and the bill inbox it works from.
  const entries = adminSidebar().filter((e) => !accountingOnly(role) || (e.kind === 'group' && e.label === 'Accounting') || (e.kind === 'link' && e.to === '/admin/accounting/bills'))
  const shown = entries.map((e) => (e.kind === 'group' ? { ...e, items: e.items.filter((i) => canOpen(i, allowed, outlet)) } : e))
    .filter((e) => (e.kind === 'link' ? canOpen(e, allowed, outlet) : e.kind === 'group' ? e.items.length > 0 : true))
    // A heading stays only when something under it is shown.
    .filter((e, i, all) => e.kind !== 'heading' || (all[i + 1] && all[i + 1].kind !== 'heading'))

  return (
    <nav className="flex-1 space-y-0.5" aria-label="Dashboard">
      {shown.map((e) => {
        if (e.kind === 'link') return link(e)
        if (e.kind === 'heading') {
          return (
            <div key={'h-' + e.label} className="pt-4">
              <p className={`px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#cfae8a]/80 ${slim ? 'lg:hidden' : ''}`}>{e.label}</p>
              {slim && <div className="mx-3 mb-1 hidden border-t border-white/10 lg:block" />}
            </div>
          )
        }
        const items = e.items
        const isOpen = !!open[e.label]
        const here = inGroup(items)
        return (
          <div key={e.label}>
            {/* Slim sidebar: the group icon opens its first page. Full sidebar: it folds the group open or shut. */}
            {slim && <NavLink to={items[0].to} title={e.label} onClick={onPick} className={`${row(here)} hidden lg:flex`}><e.icon size={17} strokeWidth={2.25} /></NavLink>}
            <button onClick={() => setOpen((o) => ({ ...o, [e.label]: !isOpen }))} aria-expanded={isOpen}
              className={`${row(false)} ${here && !isOpen ? 'text-white' : ''} ${slim ? 'lg:hidden' : ''}`}>
              <e.icon size={17} strokeWidth={2.25} className="shrink-0" />{label(e.label)}
              {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
            {isOpen && <div className={`space-y-0.5 pb-1 ${slim ? 'lg:hidden' : ''}`}>{items.map((i) => link(i, true))}</div>}
          </div>
        )
      })}
    </nav>
  )
}
