import { Hotel, Settings2, LayoutGrid, Building2, Store, ChefHat, IndianRupee, Receipt, Cpu, PackagePlus, MinusCircle, Wallet, Users, ShieldCheck, Activity, Network, Plug } from 'lucide-react'
import type { NavGroup, NavItem } from '@bti/components/Layout'

// The Control Panel's own sidebar (shown on /control pages): PRISIM's hotels, then three sections for the hotel picked.
export const HOTELS_NAV: NavItem = { to: '/control/hotels', label: 'Hotels', icon: Hotel, module: 'settings' }
export const CONTROL_NAV: NavItem[] = [
  { to: '/control', label: 'Control Overview', icon: Settings2, module: 'settings' },
  { to: '/control/app', label: 'Whole App', icon: LayoutGrid, module: 'settings' },
  { to: '/control/restaurants', label: 'Restaurants & Branches', icon: Building2, module: 'settings' },
  { to: '/control/branches', label: 'Branch Integrations', icon: Store, module: 'settings' },
  { to: '/control/kitchen', label: 'Centre Kitchen', icon: ChefHat, module: 'settings' },
  { to: '/control/sales', label: 'Sales', icon: IndianRupee, module: 'sales' },
  { to: '/control/expenses', label: 'Expenses', icon: Receipt, module: 'expenses' },
  { to: '/control/ocr', label: 'Bill Reading', icon: Cpu, module: 'ocr' },
  { to: '/control/purchases', label: 'Purchases & Vendors', icon: PackagePlus, module: 'purchase' },
  { to: '/control/deductions', label: 'Deductions', icon: MinusCircle, module: 'deductions' },
  { to: '/control/salary', label: 'Salary', icon: Wallet, module: 'salary' },
  { to: '/control/users', label: 'Users & Login', icon: Users, module: 'users' },
  { to: '/control/roles', label: 'Roles & Outlet Access', icon: ShieldCheck, module: 'users' },
  { to: '/control/activity', label: 'Activity', icon: Activity, module: 'users' },
  { to: '/control/flow', label: 'Data Flow', icon: Network, module: 'settings' },
  { to: '/control/integrations', label: 'Integrations & AI', icon: Plug, module: 'settings' },
]
export const CONTROL_GROUPS: NavGroup[] = [
  { section: 'PRISIM', items: [HOTELS_NAV] },
  { section: 'Setup', items: CONTROL_NAV.slice(0, 5) },
  { section: 'Money', items: CONTROL_NAV.slice(5, 11) },
  { section: 'Access & System', items: CONTROL_NAV.slice(11) },
]
