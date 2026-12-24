import { Plus, Trash2 } from 'lucide-react'
import { Badge, Button, Toggle, inputCls } from '@bti/components/ui'
import { HOTEL_MODULES, type HotelModuleId } from '@bti/data/hotelModules'
import type { Hotel, HotelStatus, Outlet } from '../lib/controlApi'

// Pieces shared by the Hotels pages: the outlet list and module switches, and how a hotel's status is shown.

export const STATUS_LABEL: Record<HotelStatus, { label: string; tone: 'amber' | 'green' | 'red' }> = {
  setup: { label: 'Being set up', tone: 'amber' },
  active: { label: 'Active', tone: 'green' },
  suspended: { label: 'Suspended', tone: 'red' },
}
export const StatusBadge = ({ status }: { status: HotelStatus }) => <Badge tone={STATUS_LABEL[status].tone}>{STATUS_LABEL[status].label}</Badge>

export const moduleCount = (h: Hotel) => (h.data.modules ?? []).length

/** A hotel code from its name: lowercase letters and digits, starting with a letter, at most 20. */
export function codeFromName(name: string) {
  const c = name.toLowerCase().replace(/^(hotel|the)\s+/, '').replace(/[^a-z0-9]/g, '').replace(/^[0-9]+/, '')
  return c.slice(0, 20)
}

/** A random first password for a new login, to pass on to its owner. */
export function tempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const a = crypto.getRandomValues(new Uint32Array(10))
  return 'Prisim-' + [...a].map((n) => chars[n % chars.length]).join('')
}

/** Outlet codes and names, one row each. The codes are what logins are tied to, so keep them short (CK, B1, …). */
export function OutletsEditor({ value, onChange, disabled }: { value: Outlet[]; onChange: (v: Outlet[]) => void; disabled?: boolean }) {
  const set = (i: number, p: Partial<Outlet>) => onChange(value.map((o, j) => (j === i ? { ...o, ...p } : o)))
  const nextCode = () => {
    for (let n = 1; n < 100; n++) if (!value.some((o) => o.id === `B${n}`)) return `B${n}`
    return ''
  }
  return (
    <div className="space-y-2">
      {value.map((o, i) => (
        <div key={i} className="flex items-center gap-2">
          <input aria-label={`Outlet ${i + 1} code`} className={inputCls + ' !w-24 font-mono uppercase'} maxLength={6} value={o.id} disabled={disabled}
            onChange={(e) => set(i, { id: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
          <input aria-label={`Outlet ${i + 1} name`} className={inputCls} maxLength={60} value={o.name} disabled={disabled} placeholder="Outlet name, e.g. Jayanagar"
            onChange={(e) => set(i, { name: e.target.value })} />
          <button type="button" aria-label={`Remove outlet ${o.id || i + 1}`} disabled={disabled || value.length === 1} onClick={() => onChange(value.filter((_, j) => j !== i))}
            className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"><Trash2 size={16} /></button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" icon={Plus} disabled={disabled || value.length >= 60} onClick={() => onChange([...value, { id: nextCode(), name: '' }])}>Add an outlet</Button>
      <p className="text-xs text-slate-500">Code: up to 6 capital letters or digits (CK for a central kitchen, B1, B2… for outlets). Staff logins are tied to a code, so don't reuse one for a different place.</p>
    </div>
  )
}

/** Outlets as the server will accept them; the first problem found, or null. */
export function outletProblem(outlets: Outlet[]): string | null {
  if (!outlets.length) return 'Add at least one outlet.'
  const seen = new Set<string>()
  for (const o of outlets) {
    if (!/^[A-Z0-9]{1,6}$/.test(o.id) || o.id === 'HO') return `Outlet code "${o.id}" won't do: use up to 6 capital letters or digits (not HO).`
    if (!o.name.trim()) return `Give outlet ${o.id} a name.`
    if (seen.has(o.id)) return `Two outlets have the code ${o.id}.`
    seen.add(o.id)
  }
  return null
}

/** The parts of PRISIM the hotel has. Accounting is always on. */
export function ModulesEditor({ value, onChange, disabled }: { value: HotelModuleId[]; onChange: (v: HotelModuleId[]) => void; disabled?: boolean }) {
  const flip = (id: HotelModuleId) => onChange(value.includes(id) ? value.filter((m) => m !== id) : [...value, id])
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {HOTEL_MODULES.map((m) => {
        const on = !!m.always || value.includes(m.id)
        return (
          <div key={m.id} className={`flex items-start gap-3 rounded-xl border p-3 ${on ? 'border-zinc-300 bg-white' : 'border-slate-200 bg-slate-50'}`}>
            <Toggle checked={on} disabled={disabled || m.always} onChange={() => flip(m.id)} label={m.name} />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">{m.name}{m.always && <span className="ml-1.5 text-xs font-normal text-slate-500">always on</span>}</p>
              <p className="text-xs text-slate-500">{m.desc}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}
