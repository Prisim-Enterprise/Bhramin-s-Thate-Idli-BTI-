import { MODULES, type Action, type ModuleId, type PermissionMatrix, type RoleId } from './mock'

// Who may see what. Keep in step with backend/src/permissions.ts (the server enforces the same rules).
//  - Central Kitchen (CK; older logins say HO, Head Office): every outlet. Admin, the main account, exists only here.
//  - Outlet: its own outlet only, with its role's permissions narrowed by what the Central Kitchen assigned to it.

/** The one outlet a login works in, or null for the Central Kitchen (every outlet). */
export const outletOf = (branch: string | null | undefined): string | null => (!branch || branch === 'CK' || branch === 'HO' ? null : branch)

/** An outlet can't hold the main account: an Admin login tied to an outlet works as its Manager. */
export const effectiveRole = (role: RoleId, outlet: string | null): RoleId => (role === 'admin' && outlet ? 'manager' : role)

/** Logins, roles and Control Panel settings never open at an outlet. */
export const CENTRAL_MODULES: readonly ModuleId[] = ['users', 'settings']
/** What the Central Kitchen can assign to an outlet. */
export const OUTLET_MODULES = MODULES.filter((m) => !CENTRAL_MODULES.includes(m.id))

/** Per outlet and module: 'none' = hidden, 'view' = look only. Anything not listed follows the login's role. */
export type OutletLimit = 'none' | 'view'
export type OutletAccess = Record<string, Partial<Record<ModuleId, OutletLimit>>>

/** What a login may really do with a module. An outlet's setting can only take away, never add. */
export function actionsFor(matrix: PermissionMatrix, access: OutletAccess, role: RoleId, outlet: string | null, module: ModuleId): Action[] {
  const acts = matrix[effectiveRole(role, outlet)]?.[module] ?? []
  if (!outlet) return acts
  const limit = CENTRAL_MODULES.includes(module) ? 'none' : access[outlet]?.[module]
  return limit === 'none' ? [] : limit === 'view' ? acts.filter((a) => a === 'view') : acts
}
