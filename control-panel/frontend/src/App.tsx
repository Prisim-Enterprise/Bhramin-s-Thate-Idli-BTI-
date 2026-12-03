import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { NoAccess } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { MODULES, type ModuleId } from '@bti/data/mock'
import ControlLayout from './ControlLayout'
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

// Prisim Control Panel: settings, money rules and access for the BTI app. Its own app, for admins only.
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
  const { role } = useApp()
  if (auth.enabled && auth.loading) return null
  if (auth.enabled && !auth.session) return <Navigate to="/" replace />
  // Admins only. (An admin login tied to an outlet works as that outlet's manager, so it is refused too.)
  if (role !== 'admin') return <Navigate to="/" replace />
  return (
    <ControlLayout>
      <Routes>
        {routes.map((r) => <Route key={r.path} path={r.path} element={<Guard module={r.module}>{r.el}</Guard>} />)}
        <Route path="*" element={<p className="text-slate-500">Page not found.</p>} />
      </Routes>
    </ControlLayout>
  )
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
