import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { actionsFor, effectiveRole, type OutletAccess } from '../data/access'
import { saveDeductionRules, saveOutletInfo, useDeductionRules, useOutletInfo } from '../data/controlData'
import { applyHotel, hotelHas, type HotelInfo } from '../data/hotel'
import { DEFAULT_PERMISSIONS, setBranchScope, type Action, type DeductionRules, type ModuleId, type PermissionMatrix, type RoleId } from '../data/mock'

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
  /** May this login do this? Its role, narrowed by its outlet, and only in modules its hotel has. */
  can: (module: ModuleId, action?: Action) => boolean
  /** The hotel this login works in (null: the built-in BTI setup, every module). Its outlets fill the branch lists. */
  hotel: HotelInfo | null
  setHotel: (h: HotelInfo | null) => void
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
  // Bill reading per location and the payroll deduction rules live in the database (Control Panel), shared by every login.
  const outlets = useOutletInfo()
  const ocrEnabled = Object.fromEntries(Object.values(outlets).map((o) => [o.id, o.ocr]))
  const deductions = useDeductionRules()
  const setDeductions = (d: DeductionRules) => { saveDeductionRules(d, '') }

  useEffect(() => save('prisim.role', givenRole), [givenRole])
  useEffect(() => save('prisim.outlet', outlet), [outlet])
  useEffect(() => save('prisim.outletAccess', outletAccess), [outletAccess])
  useEffect(() => save('prisim.permissions', permissions), [permissions])

  const [hotel, setHotelState] = useState<HotelInfo | null>(null)
  const setHotel = (h: HotelInfo | null) => { applyHotel(h); setHotelState(h) }

  const can = (module: ModuleId, action: Action = 'view') =>
    hotelHas(module) && actionsFor(permissions, outletAccess, role, outlet, module).includes(action)
  const toggleOcr = (id: string) => { const o = outlets[id]; if (o) saveOutletInfo({ ...o, ocr: !o.ocr }, '') }

  return (
    <AppContext.Provider value={{ role, setRole, outlet, setOutlet, outletAccess, setOutletAccess, permissions, setPermissions, can, hotel, setHotel, ocrEnabled, toggleOcr, deductions, setDeductions }}>
      {children}
    </AppContext.Provider>
  )
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}
