import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { actionsFor, effectiveRole, type OutletAccess } from '../data/access'
import { ALL_BRANCHES, DEFAULT_DEDUCTIONS, DEFAULT_PERMISSIONS, setBranchScope, type Action, type DeductionRules, type ModuleId, type PermissionMatrix, type RoleId } from '../data/mock'

type Ctx = {
  role: RoleId
  setRole: (r: RoleId) => void
  /** The one outlet this login works in, or null for the Central Kitchen (every outlet). */
  outlet: string | null
  setOutlet: (outlet: string | null) => void
  /** What the Central Kitchen lets each outlet open. */
  outletAccess: OutletAccess
  setOutletAccess: (a: OutletAccess) => void
  permissions: PermissionMatrix
  setPermissions: (p: PermissionMatrix) => void
  /** May this login do this? Its role, narrowed by its outlet. */
  can: (module: ModuleId, action?: Action) => boolean
  ocrEnabled: Record<string, boolean>
  toggleOcr: (branchId: string) => void
  deductions: DeductionRules
  setDeductions: (d: DeductionRules) => void
}

const AppContext = createContext<Ctx | null>(null)

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable – keep in memory only */
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [givenRole, setRole] = useState<RoleId>(() => load('prisim.role', 'admin'))
  const [outlet, setOutlet] = useState<string | null>(() => load<string | null>('prisim.outlet', null))
  const [outletAccess, setOutletAccess] = useState<OutletAccess>(() => load('prisim.outletAccess', {}))
  const role = effectiveRole(givenRole, outlet)
  // Set before any screen is drawn, so every list and picker shows only this login's locations.
  setBranchScope(outlet)
  const [permissions, setPermissions] = useState<PermissionMatrix>(() => load('prisim.permissions', DEFAULT_PERMISSIONS))
  const [ocrEnabled, setOcrEnabled] = useState<Record<string, boolean>>(() =>
    // Merge with defaults so newly added branches get their default OCR setting.
    ({ ...Object.fromEntries(ALL_BRANCHES.map((b) => [b.id, b.ocr])), ...load<Record<string, boolean>>('prisim.ocr', {}) }),
  )

  const [deductions, setDeductions] = useState<DeductionRules>(() => load('prisim.deductions', DEFAULT_DEDUCTIONS))

  useEffect(() => save('prisim.role', givenRole), [givenRole])
  useEffect(() => save('prisim.outlet', outlet), [outlet])
  useEffect(() => save('prisim.outletAccess', outletAccess), [outletAccess])
  useEffect(() => save('prisim.deductions', deductions), [deductions])
  useEffect(() => save('prisim.permissions', permissions), [permissions])
  useEffect(() => save('prisim.ocr', ocrEnabled), [ocrEnabled])

  const can = (module: ModuleId, action: Action = 'view') =>
    actionsFor(permissions, outletAccess, role, outlet, module).includes(action)
  const toggleOcr = (id: string) => setOcrEnabled((s) => ({ ...s, [id]: !s[id] }))

  return (
    <AppContext.Provider value={{ role, setRole, outlet, setOutlet, outletAccess, setOutletAccess, permissions, setPermissions, can, ocrEnabled, toggleOcr, deductions, setDeductions }}>
      {children}
    </AppContext.Provider>
  )
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}
