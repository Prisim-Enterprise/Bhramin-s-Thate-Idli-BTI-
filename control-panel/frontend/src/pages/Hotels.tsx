import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Plus, RefreshCw } from 'lucide-react'
import { Button, Card, EmptyState, PageHeader, Table } from '@bti/components/ui'
import { HOTEL_MODULES } from '@bti/data/hotelModules'
import { pickHotel, useHotels } from '../hotelContext'
import { StatusBadge, moduleCount } from './hotelParts'

// Every hotel on PRISIM. Each has its own database and files; the PRISIM team adds them here and looks after them.
export default function Hotels() {
  const { hotels, reloadHotels, me } = useHotels()
  useEffect(() => { void reloadHotels() }, [reloadHotels])
  const working = me?.hotel

  return (
    <div className="space-y-4">
      <PageHeader title="Hotels" subtitle="Every hotel on PRISIM. Each one has its own database and files, and never sees another hotel's."
        actions={<>
          <Button variant="secondary" icon={RefreshCw} onClick={() => void reloadHotels()}>Refresh</Button>
          <Link to="/control/hotels/new"><Button icon={Plus}>Add a hotel</Button></Link>
        </>} />
      <Card pad={false}>
        {hotels === null ? <p className="p-6 text-sm text-slate-500">Loading…</p>
          : !hotels.length ? <EmptyState icon={Building2} title="No hotels yet" text="Add the first hotel to get started." />
          : (
            <Table head={['Hotel', 'City', 'Outlets', 'Modules', 'Status', '']}>
              {hotels.map((h) => (
                <tr key={h.id} className="hover:bg-slate-50">
                  <td>
                    <Link to={`/control/hotels/${h.id}`} className="font-semibold text-slate-900 hover:underline">{h.name}</Link>
                    <span className="ml-2 font-mono text-xs text-slate-400">{h.id}</span>
                    {working === h.id && <span className="ml-2 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">working in</span>}
                  </td>
                  <td className="text-slate-600">{h.data.city || '—'}</td>
                  <td>{h.data.outlets?.length ?? 0}</td>
                  <td>{moduleCount(h)} of {HOTEL_MODULES.length}</td>
                  <td><StatusBadge status={h.status} />{h.status === 'setup' && h.connected && <span className="ml-1.5 text-xs text-slate-500">database connected</span>}</td>
                  <td className="text-right">
                    <Link to={`/control/hotels/${h.id}`}><Button variant="ghost" size="sm">Open</Button></Link>
                    {h.status !== 'setup' && working !== h.id && <Button variant="secondary" size="sm" onClick={() => pickHotel(h.id)}>Work in this hotel</Button>}
                  </td>
                </tr>
              ))}
            </Table>
          )}
      </Card>
    </div>
  )
}
