import { useState } from 'react'
import { Power, PowerOff } from 'lucide-react'
import { Button, Card } from '@bti/components/ui'
import { setSystemState, useSystem } from '@bti/data/systemStore'
import { fmtDateTime } from '@bti/data/entries'
import { API_ON } from '@bti/lib/api'
import { setSystem } from '../lib/controlApi'

/** Switch the dashboards through the Control Panel API, and show the new state here at once. */
async function switchDashboards(off: boolean, message = '') {
  setSystemState(await setSystem(off, message))
}

/** Control Panel card: turn every dashboard off (for everyone except admins) or back on. */
export function DashboardPowerCard() {
  const sys = useSystem(true)
  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const off = !!sys?.off

  const flip = async (turnOff: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await switchDashboards(turnOff, turnOff ? message.trim() : '')
      setAsking(false)
      setMessage('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={`mb-4 border-2 ${off ? 'border-rose-300 bg-rose-50' : 'border-emerald-200'}`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className={`grid h-11 w-11 place-items-center rounded-full ${off ? 'bg-rose-600 text-white' : 'bg-emerald-100 text-emerald-700'}`}>
            {off ? <PowerOff size={22} /> : <Power size={22} />}
          </span>
          <div>
            <p className="font-semibold text-slate-900">Dashboards are {off ? 'OFF' : 'ON'}</p>
            <p className="text-sm text-slate-600">
              {off
                ? <>Turned off{sys?.by && <> by {sys.by}</>}{sys?.at && <> on {fmtDateTime(sys.at)}</>}. Only admins can use the system.</>
                : 'Everyone with a login can use the Centre Kitchen and branch dashboards.'}
            </p>
            {off && sys?.message && <p className="mt-0.5 text-sm text-rose-700">Message shown to staff: “{sys.message}”</p>}
          </div>
        </div>
        {!API_ON ? (
          <p className="text-xs text-slate-500">Available when signed in to the cloud.</p>
        ) : off ? (
          <Button icon={Power} disabled={busy} onClick={() => void flip(false)}>Turn on</Button>
        ) : (
          <button onClick={() => setAsking(true)} className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700">
            <PowerOff size={16} /> Turn off
          </button>
        )}
      </div>

      {asking && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-white p-4">
          <p className="font-medium text-slate-900">Turn off all dashboards?</p>
          <p className="mt-1 text-sm text-slate-600">
            Everyone except admins is locked out within about 20 seconds, on every device: no viewing, saving, uploading or bill reading.
            Nothing is deleted. Turn it back on here at any time.
          </p>
          <label className="mt-3 block text-xs text-slate-500">Message for staff (optional)
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" maxLength={300} value={message}
              placeholder="e.g. Month-end closing, back by 6 pm" onChange={(e) => setMessage(e.target.value)} />
          </label>
          {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
            <button disabled={busy} onClick={() => void flip(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">
              <PowerOff size={16} /> {busy ? 'Turning off…' : 'Yes, turn off'}
            </button>
          </div>
        </div>
      )}
      {!asking && error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
    </Card>
  )
}
