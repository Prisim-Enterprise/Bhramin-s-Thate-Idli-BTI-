import type { ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import Layout, { HUBS, type HubId } from './components/Layout'
import { NoAccess } from './components/ui'
import { DashboardsOffScreen } from './components/DashboardPower'
import { useSystem } from './data/systemStore'
import { useApp } from './context/AppContext'
import { useAuth } from './context/AuthContext'
import { ACCOUNTING_HOME, MODULES, accountingOnly, type ModuleId } from './data/mock'

import Login from './pages/Login'
import Overview from './pages/admin/Overview'
import Branches from './pages/admin/Branches'
import OcrBills from './pages/admin/OcrBills'
import FoodCostReport from './pages/admin/reports/FoodCostReport'
import SalesReport from './pages/admin/reports/SalesReport'
import ExpensesReport from './pages/admin/reports/ExpensesReport'
import PurchasesReport from './pages/admin/reports/PurchasesReport'
import Vendors from './pages/admin/Vendors'
import SalaryReport from './pages/admin/reports/SalaryReport'
import DeductionsReport from './pages/admin/reports/DeductionsReport'
import ProfitLoss from './pages/admin/ProfitLoss'
import AccountingHub from './pages/admin/AccountingHub'
import DayEntry from './pages/admin/DayEntry'
import AccountBooks from './pages/admin/AccountBooks'
import Gateway from './pages/admin/tally/Gateway'
import KitchenHub from './pages/admin/KitchenHub'
import BranchesIntegrations from './pages/admin/BranchesIntegrations'
import PurchaseOrders from './pages/admin/PurchaseOrders'
import CentreKitchen from './pages/admin/kitchen/CentreKitchen'
import CentreKitchenControl from './pages/control/CentreKitchenControl'
import LiveOrders from './pages/admin/ops/LiveOrders'
import OnlineOrders from './pages/admin/ops/OnlineOrders'
import StoreActions from './pages/admin/ops/StoreActions'
import PettyExpenses from './pages/admin/ops/PettyExpenses'
import Misk from './pages/admin/ops/Misk'
import StockSummary from './pages/admin/inventory/StockSummary'
import MobikwikPayments from './pages/admin/reports/MobikwikPayments'
import WeeklyStatement from './pages/admin/reports/WeeklyStatement'
import Documents from './pages/admin/Documents'
import PartnerPayouts from './pages/admin/reports/PartnerPayouts'
import ContainerCharges from './pages/admin/reports/ContainerCharges'
import OdcEntries from './pages/admin/OdcEntries'
import CkCashBook from './pages/admin/reports/CkCashBook'
import Provisions from './pages/admin/reports/Provisions'
import SalesEntry from './pages/admin/reports/SalesEntry'
import AggregatorRecon from './pages/admin/aggregator/AggregatorRecon'
import InventoryItems from './pages/admin/inventory/InventoryItems'
import ClosingStock from './pages/admin/inventory/ClosingStock'
import { PendingPurchases, PoApproval } from './pages/admin/inventory/Approvals'
import ReportsCentre from './pages/admin/ReportsCentre'
import Pos from './pages/admin/pos/Pos'
import PosSetup from './pages/admin/pos/PosSetup'
import PosFoodCost from './pages/admin/pos/PosFoodCost'
import PosGstr1 from './pages/admin/pos/PosGstr1'
import { CrmPage, ManagementPage, MarketingPage, MenuPage } from './pages/admin/MoreTabs'

import ControlHome from './pages/control/ControlHome'
import Restaurants from './pages/control/Restaurants'
import Sales from './pages/control/Sales'
import Expenses from './pages/control/Expenses'
import OcrStatus from './pages/control/OcrStatus'
import Purchases from './pages/control/Purchases'
import Deductions from './pages/control/Deductions'
import Salary from './pages/control/Salary'
import UsersPage from './pages/control/Users'
import Roles from './pages/control/Roles'
import Integrations from './pages/control/Integrations'
import ActivityLog from './pages/control/ActivityLog'
import DataFlow from './pages/control/DataFlow'
import WholeApp from './pages/control/WholeApp'

function Guard({ module, anyOf, children }: { module: ModuleId; anyOf?: ModuleId[]; children: ReactNode }) {
  const { can } = useApp()
  if (!(anyOf ?? [module]).some((m) => can(m))) return <NoAccess module={MODULES.find((m) => m.id === module)?.name ?? module} />
  return <>{children}</>
}

// central: company-wide pages, for Central Kitchen logins only.
type R = { path: string; module: ModuleId; anyOf?: ModuleId[]; el: ReactNode; central?: boolean }

// Re-mount the entry screen when moving between saved entries.
function DayEntryKeyed() {
  const { id } = useParams()
  return <DayEntry key={id} />
}

// Centre Kitchen Dashboard portal — accounts and kitchen.
const adminRoutes: R[] = [
  { path: '', module: 'dashboard', el: <Overview /> },
  { path: 'branches', module: 'dashboard', el: <Branches /> },
  { path: 'accounting', module: 'dashboard', el: <AccountingHub /> },
  { path: 'kitchen', module: 'dashboard', el: <KitchenHub /> },
  { path: 'accounting/bills', module: 'ocr', el: <OcrBills /> },
  { path: 'accounting/entry', module: 'accounts', el: <DayEntry /> },
  { path: 'accounting/entry/:id', module: 'accounts', el: <DayEntryKeyed /> },
  { path: 'accounting/costing', module: 'accounts', el: <FoodCostReport /> },
  { path: 'accounting/sales', module: 'sales', el: <SalesReport /> },
  { path: 'accounting/expenses', module: 'expenses', el: <ExpensesReport /> },
  { path: 'accounting/purchases', module: 'purchase', el: <PurchasesReport /> },
  { path: 'accounting/vendors', module: 'purchase', el: <Vendors /> },
  { path: 'accounting/salary', module: 'salary', el: <SalaryReport /> },
  { path: 'accounting/deductions', module: 'deductions', el: <DeductionsReport /> },
  { path: 'accounting/books', module: 'accounts', el: <AccountBooks /> }, // Display More Reports → Account Books
  { path: 'accounting/tally', module: 'accounts', el: <Gateway /> },
  { path: 'accounting/mobikwik', module: 'sales', el: <MobikwikPayments /> },
  { path: 'accounting/swiggy', module: 'accounts', el: <PartnerPayouts key="swiggy" partner="swiggy" /> },
  { path: 'accounting/zomato', module: 'accounts', el: <PartnerPayouts key="zomato" partner="zomato" /> },
  { path: 'accounting/rapido', module: 'accounts', el: <PartnerPayouts key="rapido" partner="rapido" /> },
  { path: 'accounting/reconcile', module: 'accounts', el: <WeeklyStatement /> },
  { path: 'accounting/documents', module: 'accounts', el: <Documents /> },
  { path: 'accounting/containers', module: 'accounts', el: <ContainerCharges /> },
  { path: 'accounting/odc', module: 'accounts', el: <OdcEntries /> },
  { path: 'accounting/pos-books', module: 'accounts', el: <Navigate to="/admin/accounting/sales-entry" replace /> }, // old address: POS in Books is now part of Sales Entry
  { path: 'accounting/ck-cash', module: 'accounts', central: true, el: <CkCashBook /> },
  { path: 'accounting/provisions', module: 'accounts', el: <Provisions /> },
  { path: 'accounting/sales-entry', module: 'accounts', el: <SalesEntry /> },
  { path: 'accounting/aggregator', module: 'accounts', central: true, el: <AggregatorRecon /> },
  { path: 'accounting/weekly-statement', module: 'accounts', el: <Navigate to="/admin/accounting/reconcile" replace /> }, // old address
  { path: 'accounting/pnl', module: 'accounts', el: <ProfitLoss /> },
  { path: 'kitchen/centre', module: 'indent', central: true, el: <CentreKitchen /> },
  { path: 'kitchen/indents', module: 'indent', el: <CentreKitchen key="indents" initial="indents" /> },
  { path: 'kitchen/storage', module: 'indent', central: true, el: <CentreKitchen key="stock" initial="stock" /> },
  { path: 'kitchen/purchase-orders', module: 'purchase', el: <PurchaseOrders /> },
  { path: 'pos', module: 'sales', el: <Pos /> },
  { path: 'pos/setup', module: 'settings', central: true, el: <PosSetup /> },
  { path: 'pos/food-cost', module: 'sales', central: true, el: <PosFoodCost /> },
  { path: 'pos/gstr1', module: 'accounts', central: true, el: <PosGstr1 /> },
  { path: 'live-orders', module: 'sales', el: <LiveOrders /> },
  { path: 'online-orders', module: 'sales', el: <OnlineOrders /> },
  { path: 'store-actions', module: 'sales', el: <StoreActions /> },
  { path: 'petty-expenses', module: 'expenses', el: <PettyExpenses /> },
  { path: 'misk', module: 'expenses', anyOf: ['expenses', 'sales'], el: <Misk /> },
  { path: 'menu', module: 'sales', el: <MenuPage /> },
  { path: 'inventory/items', module: 'dashboard', el: <InventoryItems /> },
  { path: 'inventory/stock', module: 'dashboard', el: <StockSummary /> },
  { path: 'inventory/closing', module: 'dashboard', el: <ClosingStock /> },
  { path: 'inventory/po-approval', module: 'purchase', el: <PoApproval /> },
  { path: 'inventory/pending-purchases', module: 'dashboard', el: <PendingPurchases /> },
  { path: 'marketing', module: 'sales', el: <MarketingPage /> },
  { path: 'reports', module: 'dashboard', el: <ReportsCentre /> },
  { path: 'management', module: 'dashboard', el: <ManagementPage /> },
  { path: 'crm', module: 'sales', el: <CrmPage /> },
]

// Prisim Control Panel portal — settings, money and access.
const controlRoutes: R[] = [
  { path: '', module: 'settings', el: <ControlHome /> },
  { path: 'restaurants', module: 'settings', el: <Restaurants /> },
  { path: 'branches', module: 'settings', el: <BranchesIntegrations /> },
  { path: 'kitchen', module: 'settings', el: <CentreKitchenControl /> },
  { path: 'sales', module: 'sales', el: <Sales /> },
  { path: 'expenses', module: 'expenses', el: <Expenses /> },
  { path: 'ocr', module: 'ocr', el: <OcrStatus /> },
  { path: 'purchases', module: 'purchase', el: <Purchases /> },
  { path: 'deductions', module: 'deductions', el: <Deductions /> },
  { path: 'salary', module: 'salary', el: <Salary /> },
  { path: 'users', module: 'users', el: <UsersPage /> },
  { path: 'roles', module: 'users', el: <Roles /> },
  { path: 'activity', module: 'users', el: <ActivityLog /> },
  { path: 'flow', module: 'settings', el: <DataFlow /> },
  { path: 'app', module: 'settings', el: <WholeApp /> },
  { path: 'integrations', module: 'settings', el: <Integrations /> },
]

// Which big-button group a page belongs to, so it can show a "← back" link.
function hubFor(path: string): HubId | null {
  if (path.startsWith('accounting/entry')) return 'accounting'
  const full = '/admin/' + path
  return (Object.keys(HUBS) as HubId[]).find((id) => HUBS[id].items.some((i) => i.to === full)) ?? null
}

function BackLink({ hub }: { hub: HubId }) {
  return (
    <Link to={HUBS[hub].to} className="mx-auto mb-3 flex max-w-7xl items-center gap-1.5 text-sm font-medium text-[#7a2228] hover:underline print:hidden">
      <ArrowLeft size={16} /> {HUBS[hub].label}
    </Link>
  )
}

function Portal({ portal, routes }: { portal: 'admin' | 'control'; routes: R[] }) {
  const auth = useAuth()
  const { role, outlet } = useApp()
  const system = useSystem(!!auth.session)
  // With Supabase on, only signed-in users can open a portal.
  if (auth.enabled && auth.loading) return null
  if (auth.enabled && !auth.session) return <Navigate to="/" replace />
  // An admin turned the dashboards off: everyone else sees a notice until it's turned back on.
  if (system?.off && role !== 'admin') return <DashboardsOffScreen message={system.message} at={system.at} />
  // The Control Panel (settings, users, roles, money rules) is for admins only.
  if (portal === 'control' && role !== 'admin') {
    return (
      <Layout portal="admin">
        <NoAccess module="Prisim Control Panel (admins only)" />
      </Layout>
    )
  }
  return (
    <Layout portal={portal}>
      <Routes>
        {routes.map((r) => (
          <Route key={r.path} path={r.path} element={
            // An accounting-only login is sent back to Accounting from any other page.
            portal === 'admin' && accountingOnly(role) && !(r.path === 'accounting' || r.path.startsWith('accounting/')) ? <Navigate to={ACCOUNTING_HOME} replace /> :
            r.central && outlet ? <NoAccess module="this page (Central Kitchen only)" /> :
            <Guard module={r.module} anyOf={r.anyOf}>
              {portal === 'admin' && hubFor(r.path) && <BackLink hub={hubFor(r.path)!} />}
              {r.el}
            </Guard>
          } />
        ))}
        <Route path="*" element={<p className="text-slate-500">Page not found.</p>} />
      </Routes>
    </Layout>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/admin/*" element={<Portal portal="admin" routes={adminRoutes} />} />
      <Route path="/control/*" element={<Portal portal="control" routes={controlRoutes} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
