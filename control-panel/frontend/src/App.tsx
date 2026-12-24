import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { NoAccess } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { MODULES, type ModuleId } from '@bti/data/mock'
import { LogOut } from 'lucide-react'
import { API_ON } from '@bti/lib/api'
import ControlLayout from './ControlLayout'
import { HotelProvider, useHotels } from './hotelContext'
import Hotels from './pages/Hotels'
import NewHotelPage from './pages/NewHotel'
import HotelDetail from './pages/HotelDetail'
import Login from './Login'
import { APP_URL } from './config'
import ControlHome from './pages/ControlHome'
import Restaurants from './pages/Restaurants'
import BranchesIntegrations from './pages/BranchesIntegrations'
import CentreKitchenControl from './pages/CentreKitchenControl'
import Sales from './pages/Sales'
import Expenses from './pages/Expenses'
import OcrStatus from './pages/OcrStatus'
import Purchases from './pages/Purchases'
import Deductions from './pages/Deductions'
import Salary from './pages/Salary'
import UsersPage from './pages/Users'
import Roles from './pages/Roles'
import Integrations from './pages/Integrations'
import ActivityLog from './pages/ActivityLog'
import DataFlow from './pages/DataFlow'
import WholeApp from './pages/WholeApp'

// PRISIM Control Panel: the hotels on PRISIM, and each hotel's settings, money rules and access. Its own app,
// for the PRISIM team only (the server's PRISIM_STAFF list), who work in one hotel at a time (picked at the top).
const routes: { path: string; module: ModuleId; el: ReactNode }[] = [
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

function Guard({ module, children }: { module: ModuleId; children: ReactNode }) {
  const { can } = useApp()
  if (!can(module)) return <NoAccess module={MODULES.find((m) => m.id === module)?.name ?? module} />
  return <>{children}</>
}

function Panel() {
  const auth = useAuth()
  if (auth.enabled && auth.loading) return null
  if (auth.enabled && !auth.session) return <Navigate to="/" replace />
  return (
    <HotelProvider>
      <StaffOnly>
        <ControlLayout>
          <Routes>
            {/* The hotel list is PRISIM's own: open to the team whichever hotel is picked. */}
            <Route path="hotels" element={<Hotels />} />
            <Route path="hotels/new" element={<NewHotelPage />} />
            <Route path="hotels/:id" element={<HotelDetail />} />
            {routes.map((r) => <Route key={r.path} path={r.path} element={<Guard module={r.module}>{r.el}</Guard>} />)}
            <Route path="*" element={<p className="text-slate-500">Page not found.</p>} />
          </Routes>
        </ControlLayout>
      </StaffOnly>
    </HotelProvider>
  )
}

/** The PRISIM team only: the server says who that is. (Demo copies without a server open as the admin.) */
function StaffOnly({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const { role } = useApp()
  const { me, error } = useHotels()
  if (!API_ON) return role === 'admin' ? <>{children}</> : <Navigate to="/" replace />
  if (error) {
    return (
      <div className="grid min-h-screen place-items-center bg-gradient-to-br from-zinc-900 via-ink-900 to-black p-4">
        <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 text-center shadow-2xl">
          <h1 className="text-lg font-semibold text-slate-900">PRISIM Control Panel</h1>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"><b>{auth.email}</b> can't open the Control Panel. {error}</p>
          <a href={APP_URL} className="block text-sm font-medium text-[#18181b] hover:underline">Open the PRISIM app instead</a>
          <button onClick={() => auth.signOut()} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><LogOut size={14} /> Sign out</button>
        </div>
      </div>
    )
  }
  if (!me) return <p className="p-6 text-sm text-slate-500">Checking your access…</p>
  return <>{children}</>
}

/** Links to BTI app pages (/admin/...) open the app at its own address. */
function ToApp() {
  const { pathname, search } = useLocation()
  window.location.replace(APP_URL + pathname + search)
  return null
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/control/*" element={<Panel />} />
      <Route path="/admin/*" element={<ToApp />} />
      <Route path="*" element={<Navigate to="/control" replace />} />
    </Routes>
  )
}
