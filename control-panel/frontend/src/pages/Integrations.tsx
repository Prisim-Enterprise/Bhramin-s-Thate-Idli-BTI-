import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Brain, Network, Plug } from 'lucide-react'
import { Badge, Button, Card, PageHeader, Table, Toggle } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { ALL_BRANCHES, INTEGRATIONS } from '@bti/data/mock'
import { flip, isOn, saveSetting, useOutletInfo, useSetting } from '@bti/data/controlData'
import { usePosDays } from '@bti/data/posDays'
import { niceDate } from '@bti/data/entries'
import { ConnectionStatus } from './DataFlow'

const CONNECTIONS = [
  { id: 'petpooja', name: 'POS (Petpooja)', desc: 'Pulls bills and item sales every 5 min' },
  { id: 'swiggy', name: 'Swiggy', desc: 'Orders, payouts and commission' },
  { id: 'zomato', name: 'Zomato', desc: 'Orders, payouts and commission' },
  { id: 'tally', name: 'Tally Prime export', desc: 'Push vouchers and ledgers nightly' },
  { id: 'bank', name: 'Bank feed', desc: 'Match payments to bills' },
  { id: 'whatsapp', name: 'WhatsApp alerts', desc: 'Low stock and approval alerts to managers' },
]
const MODELS = [
  { id: 'ocr', name: 'Bill OCR', model: 'Sarvam', note: 'Reads handwritten and scanned vendor bills (10 a day)' },
  { id: 'forecast', name: 'Demand forecast', model: 'Prisim Forecast', note: 'Suggests tomorrow’s indent per branch' },
  { id: 'costwatch', name: 'Food cost anomaly', model: 'Prisim Watch', note: 'Flags dishes whose cost jumps suddenly' },
  { id: 'askai', name: 'Ask Prisim (chat)', model: 'Claude', note: 'Ask questions about sales and costs in plain English' },
]

// Connections and AI switches are saved for every admin (controlSettings "connections" and "ai-models").
// They record what the business has decided to use; the ones marked "planned" are not built yet.
export default function Integrations() {
  const { can } = useApp()
  const auth = useAuth()
  const edit = can('settings', 'edit')
  const conns = useSetting('connections')
  const models = useSetting('ai-models')
  const info = useOutletInfo()
  const posDays = usePosDays()
  const [msg, setMsg] = useState<string | null>(null)
  const done = (ok: boolean) => setMsg(ok ? 'Saved for everyone.' : 'Could not save. Check your connection and try again.')

  const lastPos = (id: string) => posDays.filter((d) => d.branch === id).map((d) => d.date).sort().pop()
  const appsOn = (id: string) => INTEGRATIONS.filter((i) => info[id]?.integrations[i.id]?.on).map((i) => i.name)

  return (
    <>
      <PageHeader title="Integrations & AI" subtitle="Connections, AI models and the branch network. Saved for every admin." />
      {msg && <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{msg}</p>}
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-800">Running now</h2>
        <Link to="/control/flow" className="text-xs font-medium text-[#7a2228] hover:underline">See the data flow →</Link>
      </div>
      <ConnectionStatus />
      <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-800">Planned connections</h2>
      <p className="mb-3 text-xs text-slate-500">Switching one on records that the business wants it. It starts working once that connection is built.</p>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><Plug size={16} /> Connections</span>} pad={false}>
          <ul className="divide-y divide-slate-100">
            {CONNECTIONS.map((c) => {
              const on = isOn(conns.list, c.id)
              return (
                <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1">
                    <p className="text-sm font-medium">{c.name}</p>
                    <p className="text-xs text-slate-500">{c.desc}</p>
                  </div>
                  <Badge>{on ? 'wanted' : 'off'}</Badge>
                  <Button size="sm" variant={on ? 'secondary' : 'primary'} disabled={!edit}
                    onClick={() => done(saveSetting({ id: 'connections', list: flip(conns.list, c.id) }, auth.email ?? ''))}>
                    {on ? 'Turn off' : 'Turn on'}
                  </Button>
                </li>
              )
            })}
          </ul>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Brain size={16} /> AI models</span>} pad={false}>
          <ul className="divide-y divide-slate-100">
            {MODELS.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                <div className="flex-1">
                  <p className="text-sm font-medium">{m.name} <span className="font-normal text-slate-400">· {m.model}</span></p>
                  <p className="text-xs text-slate-500">{m.note}{m.id === 'ocr' && <> · <Link to="/control/ocr" className="text-[#7a2228] hover:underline">Bill Reading</Link></>}</p>
                </div>
                <Toggle checked={isOn(models.list, m.id)} disabled={!edit} label={m.name}
                  onChange={() => done(saveSetting({ id: 'ai-models', list: flip(models.list, m.id) }, auth.email ?? ''))} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title={<span className="flex items-center gap-2"><Network size={16} /> Branch network</span>} className="mt-4" pad={false}>
        <Table head={['Branch', 'Last POS sale', 'Bill reading', 'Apps switched on', 'Phone']}>
          {ALL_BRANCHES.map((b) => {
            const last = lastPos(b.id)
            const apps = appsOn(b.id)
            return (
              <tr key={b.id}>
                <td className="font-medium">{b.name}</td>
                <td className={last ? '' : 'text-slate-400'}>{last ? niceDate(last) : b.id === 'CK' ? '—' : 'No POS sales yet'}</td>
                <td>{info[b.id]?.ocr ? 'On' : 'Off'}</td>
                <td className="text-slate-600">{apps.length ? apps.join(', ') : '—'}</td>
                <td className="text-slate-600">{info[b.id]?.phone || '—'}</td>
              </tr>
            )
          })}
        </Table>
        <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Apps and details per branch are set under <Link to="/control/branches" className="font-medium text-[#7a2228] hover:underline">Branches &amp; Integrations</Link>.</p>
      </Card>
    </>
  )
}
