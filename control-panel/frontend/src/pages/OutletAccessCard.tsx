import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { Button, Card, inputCls } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { OUTLET_MODULES, type OutletAccess, type OutletLimit } from '@bti/data/access'
import { ALL_BRANCHES, type ModuleId } from '@bti/data/mock'
import { API_ON } from '@bti/lib/api'
import { getPermissions, putOutletAccess } from '../lib/controlApi'

const outlets = () => ALL_BRANCHES.filter((b) => b.id !== 'CK') // read while drawing: the hotel's outlets
const TONE = { role: 'bg-emerald-50 text-emerald-800', view: 'bg-amber-50 text-amber-800', none: 'bg-slate-100 text-slate-500' }

// What each outlet may open. Works together with the role: an outlet's setting can only take away from it.
export default function OutletAccessCard() {
  const { outletAccess, setOutletAccess, can } = useApp()
  const edit = can('users', 'edit')
  const [draft, setDraft] = useState<OutletAccess>(outletAccess)
  // Until the saved settings have arrived, saving could wipe them. ready also means the API knows about outlets.
  const [ready, setReady] = useState(!API_ON)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const at = (a: OutletAccess, branch: string, m: ModuleId) => a[branch]?.[m] ?? 'role'
  const dirty = outlets().some((b) => OUTLET_MODULES.some((m) => at(draft, b.id, m.id) !== at(outletAccess, b.id, m.id)))

  useEffect(() => {
    if (!API_ON) return
    getPermissions<unknown>().then((r) => {
      if (!r.outlets) return setMsg({ ok: false, text: 'The server needs its update before outlet access can be set.' })
      setOutletAccess(r.outlets)
      setDraft(r.outlets)
      setReady(true)
    }).catch((e: Error) => setMsg({ ok: false, text: `Couldn't load outlet access: ${e.message}` }))
  }, [setOutletAccess])

  const set = (branch: string, m: ModuleId, v: string) => {
    const row = { ...draft[branch] }
    if (v === 'role') delete row[m]
    else row[m] = v as OutletLimit
    setDraft({ ...draft, [branch]: row })
    setMsg(null)
  }

  const save = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const saved = API_ON ? (await putOutletAccess(draft)).outlets : draft
      setOutletAccess(saved)
      setDraft(saved)
      setMsg({ ok: true, text: 'Saved. Each outlet sees the change when it next opens or returns to the dashboard.' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Outlet access" className="mt-4" pad={false}
      actions={edit && <Button size="sm" icon={Save} disabled={!ready || !dirty || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save outlet access'}</Button>}>
      <p className="px-4 py-3 text-sm text-slate-600">
        The Central Kitchen always has every outlet. For each outlet, choose <b>As role</b> (whatever the person's role allows), <b>View only</b> or <b>Hidden</b>.
        This never gives a person more than their role does.
      </p>
      {msg && <p role="status" className={`mx-4 mb-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="sticky left-0 bg-slate-50 px-4 py-2.5 text-left font-medium">Outlet</th>
              {OUTLET_MODULES.map((m) => <th key={m.id} className="whitespace-nowrap px-2 text-left font-medium">{m.name}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {outlets().map((b) => (
              <tr key={b.id}>
                <td className="sticky left-0 whitespace-nowrap bg-white px-4 py-2 font-medium">{b.name}</td>
                {OUTLET_MODULES.map((m) => {
                  const v = at(draft, b.id, m.id)
                  return (
                    <td key={m.id} className="px-2 py-2">
                      <select aria-label={`${b.name}: ${m.name}`} disabled={!edit || !ready} value={v} onChange={(e) => set(b.id, m.id, e.target.value)}
                        className={`${inputCls} !w-auto !py-1 text-xs ${TONE[v]}`}>
                        <option value="role">As role</option>
                        <option value="view">View only</option>
                        <option value="none">Hidden</option>
                      </select>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
