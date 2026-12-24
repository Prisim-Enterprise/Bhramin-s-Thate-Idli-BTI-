import { Suspense, lazy, type ComponentType, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import Layout, { HUBS, type HubId } from './components/Layout'
import { NoAccess } from './components/ui'
import { DashboardsOffScreen, HotelBlockedScreen } from './components/DashboardsOff'
import { hotelHas, hotelOpens } from './data/hotel'
import { useSystem } from './data/systemStore'
import { useApp } from './context/AppContext'
import { seesTakings, takingsPage } from './data/access'
import { useAuth } from './context/AuthContext'
import { ACCOUNTING_HOME, MODULES, accountingOnly, type ModuleId } from './data/mock'
import { controlUrl } from './config'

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
import PurchaseOrders from './pages/admin/PurchaseOrders'
import CentreKitchen from './pages/admin/kitchen/CentreKitchen'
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

// The hotels/plans/billing screen is still a prototype: on in local development only, left out of the live build.
// A glob, not an import, so the app still builds where the prototype's folder isn't checked in.
const platformPage = import.meta.env.DEV ? Object.values(import.meta.glob<{ default: ComponentType }>('./pages/platform/PlatformApp.tsx'))[0] : undefined
const PlatformApp = platformPage ? lazy(platformPage) : null

function Guard({ module, anyOf, children }: { module: ModuleId; anyOf?: ModuleId[]; children: ReactNode }) {
  const { can } = useApp()
  if (!(anyOf ?? [module]).some((m) => hotelHas(m))) return <NotInPlan />
  if (!(anyOf ?? [module]).some((m) => can(m))) return <NoAccess module={MODULES.find((m) => m.id === module)?.name ?? module} />
  return <>{children}</>
}

/** A page from a module the hotel doesn't have (switched off by PRISIM in the Control Panel). */
function NotInPlan() {
  const { hotel } = useApp()
  return (
    <div className="mx-auto mt-20 max-w-md rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <p className="text-base font-semibold text-slate-800">Not switched on</p>
      <p className="mt-1 text-sm text-slate-500">This part of PRISIM isn't switched on for {hotel?.name ?? 'your hotel'}. To add it, please contact PRISIM.</p>
    </div>
  )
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
  // A hub opens for whoever can open at least one of its tiles, as in the side menu.
  { path: 'accounting', module: 'accounts', anyOf: HUBS.accounting.items.map((i) => i.module), el: <AccountingHub /> },
  { path: 'kitchen', module: 'indent', anyOf: HUBS.kitchen.items.map((i) => i.module), el: <KitchenHub /> },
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
  { path: 'pos/food-cost', module: 'sales', anyOf: ['sales', 'indent'], central: true, el: <PosFoodCost /> },
  { path: 'pos/gstr1', module: 'accounts', central: true, el: <PosGstr1 /> },
  { path: 'live-orders', module: 'sales', el: <LiveOrders /> },
  { path: 'online-orders', module: 'sales', el: <OnlineOrders /> },
  { path: 'store-actions', module: 'sales', el: <StoreActions /> },
  { path: 'petty-expenses', module: 'expenses', el: <PettyExpenses /> },
  { path: 'misk', module: 'expenses', anyOf: ['expenses', 'sales'], el: <Misk /> },
  { path: 'menu', module: 'sales', el: <MenuPage /> },
  // Same rules as the side menu (AdminNav): stock is for kitchen and purchase logins, not cashiers.
  { path: 'inventory/items', module: 'indent', anyOf: ['indent', 'purchase'], el: <InventoryItems /> },
  { path: 'inventory/stock', module: 'indent', anyOf: ['indent', 'purchase'], el: <StockSummary /> },
  { path: 'inventory/closing', module: 'indent', anyOf: ['indent', 'purchase'], el: <ClosingStock /> },
  { path: 'inventory/po-approval', module: 'purchase', el: <PoApproval /> },
  { path: 'inventory/pending-purchases', module: 'ocr', anyOf: ['ocr', 'purchase'], el: <PendingPurchases /> },
  { path: 'marketing', module: 'sales', el: <MarketingPage /> },
  { path: 'reports', module: 'dashboard', el: <ReportsCentre /> },
  { path: 'management', module: 'dashboard', el: <ManagementPage /> },
  { path: 'crm', module: 'sales', el: <CrmPage /> },
]

// Which big-button group a page belongs to, so it can show a "← back" link.
function hubFor(path: string): HubId | null {
  if (path.startsWith('accounting/entry')) return 'accounting'
  const full = '/admin/' + path
  return (Object.keys(HUBS) as HubId[]).find((id) => HUBS[id].items.some((i) => i.to === full)) ?? null
}

function BackLink({ hub }: { hub: HubId }) {
  return (
    <Link to={HUBS[hub].to} className="mx-auto mb-3 flex max-w-7xl items-center gap-1.5 text-sm font-medium text-[#7a5232] hover:underline print:hidden">
      <ArrowLeft size={16} /> {HUBS[hub].label}
    </Link>
  )
}

function Portal({ routes }: { routes: R[] }) {
  const auth = useAuth()
  const { role, outlet, can } = useApp()
  const system = useSystem(!!auth.session)
  // With Supabase on, only signed-in users can open a portal.
  if (auth.enabled && auth.loading) return null
  if (auth.enabled && !auth.session) return <Navigate to="/" replace />
  // An admin turned the dashboards off: everyone else sees a notice until it's turned back on.
  // PRISIM paused this hotel, or it is still being set up.
  if (auth.blocked) return <HotelBlockedScreen message={auth.blocked} />
  if (system?.off && role !== 'admin') return <DashboardsOffScreen message={system.message} at={system.at} />
  return (
    <Layout>
      <Routes>
        {routes.map((r) => (
          <Route key={r.path} path={r.path} element={
            // An accounting-only login is sent back to Accounting from any other page.
            accountingOnly(role) && !(r.path === 'accounting' || r.path.startsWith('accounting/') || HUBS.accounting.items.some((i) => i.to === '/admin/' + r.path)) ? <Navigate to={ACCOUNTING_HOME} replace /> :
            r.central && outlet ? <NoAccess module="this page (Central Kitchen only)" /> :
            // Cashiers count their cash blind, so pages with sales totals are for managers and the books.
            takingsPage('/admin/' + r.path) && !seesTakings(can) ? <NoAccess module="sales totals (managers and accounts only)" /> :
            !hotelOpens('/admin/' + r.path) ? <NotInPlan /> :
            <Guard module={r.module} anyOf={r.anyOf}>
              {hubFor(r.path) && <BackLink hub={hubFor(r.path)!} />}
              {r.el}
            </Guard>
          } />
        ))}
        <Route path="*" element={<p className="text-slate-500">Page not found.</p>} />
      </Routes>
    </Layout>
  )
}

function ToControlPanel() {
  const { pathname, search } = useLocation()
  const to = controlUrl(pathname + search)
  if (to) { window.location.replace(to); return null }
  return <Navigate to="/admin" replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/admin/*" element={<Portal routes={adminRoutes} />} />
      {/* The Control Panel is its own app now: old /control links open it there. */}
      <Route path="/control/*" element={<ToControlPanel />} />
      {PlatformApp && <Route path="/platform/*" element={<Suspense fallback={null}><PlatformApp /></Suspense>} />}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
