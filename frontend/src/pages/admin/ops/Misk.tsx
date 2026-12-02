import { useMemo, useState } from 'react'
import { CheckCircle2, Mic, Send } from 'lucide-react'
import VoiceRecorder, { VoiceClip, type Recording } from '../../../components/VoiceRecorder'
import { Badge, Button, Card } from '../../../components/ui'
import { Tile } from '../../../components/report'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { useReportData } from '../../../data/analytics'
import { BRANCHES, branchName } from '../../../data/mock'
import { keepFile } from '../../../data/ledgerStore'
import { pettyLedgers } from '../../../data/petty'
import { indiaDate } from '../../../data/posRules'
import { addVoiceNote, markVoiceNote, useVoiceNotes, type VoiceNote } from '../../../data/voiceNotes'
import { AddPetty, VoiceMessages } from './PettyExpenses'
import { OpsHeader, selCls } from './shared'

// Misk: voice messages about money spent, from each outlet to the Central Kitchen.
//  - At an outlet: only the recorder. Record, listen, send to the Central Kitchen. The day's sent messages below.
//  - At the Central Kitchen: the inbox from every outlet. Listen, turn a message into an expense, or mark it done.

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

export default function Misk() {
  const { outlet } = useApp()
  return outlet ? <MiskSend branch={outlet} /> : <MiskInbox />
}

/** An outlet: record a voice message and send it to the Central Kitchen. */
function MiskSend({ branch }: { branch: string }) {
  const auth = useAuth()
  const voices = useVoiceNotes()
  const [rec, setRec] = useState<Recording | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const today = indiaDate(new Date())
  const send = async () => {
    if (!rec) return
    setBusy(true); setMsg(null)
    try {
      const audio = await keepFile(rec.file, 1024 * 1024)
      addVoiceNote({ branch, date: today, at: new Date().toISOString(), by: auth.email ?? 'Demo user', audio, seconds: rec.seconds })
      setRec(null)
      setMsg({ ok: true, text: 'Sent to the Central Kitchen.' })
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) }
    setBusy(false)
  }
  const sent = voices.filter((v) => v.branch === branch && v.date === today).sort((a, b) => b.at.localeCompare(a.at))
  return (
    <div className="mx-auto max-w-2xl" data-testid="misk-send">
      <OpsHeader title={`Misk · ${branchName(branch)}`} />
      <Card>
        <p className="mb-3 text-sm text-slate-600">Record a voice message about money spent (what, how much, and why) and send it to the <b>Central Kitchen</b>.</p>
        <VoiceRecorder value={rec} onChange={(r) => { setRec(r); setMsg(null) }} label="Your voice message" optional={false} />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button icon={Send} disabled={!rec || busy} onClick={() => void send()}>{busy ? 'Sending…' : 'Send to Central Kitchen'}</Button>
          {msg && <span role="status" className={`flex items-center gap-1.5 text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.ok && <CheckCircle2 size={15} />}{msg.text}</span>}
        </div>
      </Card>
      <Card title="Sent today" className="mt-4" pad={false}>
        {sent.length ? (
          <ul className="divide-y divide-slate-100 text-sm" data-testid="misk-sent">
            {sent.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="w-16 text-xs tabular-nums text-slate-500">{time(v.at)}</span>
                <VoiceClip file={v.audio} seconds={v.seconds} />
                <span className="ml-auto">{v.status === 'done' ? <Badge tone="green">Seen by Central Kitchen</Badge> : <Badge tone="amber">Sent</Badge>}</span>
              </li>
            ))}
          </ul>
        ) : <p className="px-4 py-4 text-sm text-slate-500">No voice messages sent today.</p>}
      </Card>
    </div>
  )
}

/** The Central Kitchen: every outlet's voice messages. */
function MiskInbox() {
  const { can } = useApp()
  const auth = useAuth()
  const R = useReportData()
  const voices = useVoiceNotes()
  const ledgers = useMemo(() => pettyLedgers(R.d), [R.d])
  const [branch, setBranch] = useState('')
  const [show, setShow] = useState<'new' | 'done' | 'all'>('all')
  const [making, setMaking] = useState<VoiceNote | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const outlets = BRANCHES.filter((b) => b.id !== 'CK')
  const waiting = (b?: string) => voices.filter((v) => v.status === 'new' && (!b || v.branch === b)).length
  const today = indiaDate(new Date())
  return (
    <div className="mx-auto max-w-7xl" data-testid="misk-inbox">
      <OpsHeader title="Misk · voice messages from the outlets">
        <select aria-label="Outlet" className={selCls} value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">All outlets</option>{outlets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </OpsHeader>
      <p className="-mt-2 mb-4 text-sm text-slate-500">Every voice message from every outlet comes here: the ones sent from Misk, and the ones recorded with an expense at the outlet (already in the books, marked <b>Entered at outlet</b>). For a waiting one, listen, then <b>Make expense</b> or <b>Mark done</b>.</p>
      {notice && <p className="mb-4 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CheckCircle2 size={16} />{notice}</p>}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Tile label="Waiting" value={String(waiting(branch || undefined))} note="not yet entered" tone={waiting(branch || undefined) ? 'amber' : 'green'} />
        <Tile label="Received today" value={String(voices.filter((v) => v.date === today && (!branch || v.branch === branch)).length)} />
        <Tile label="Outlets with messages waiting" value={String(outlets.filter((b) => waiting(b.id)).length)} note={outlets.filter((b) => waiting(b.id)).map((b) => b.name).join(', ') || 'none'} />
      </div>
      <VoiceMessages notes={voices.filter((v) => !branch || v.branch === branch)} show={show} setShow={setShow}
        canMake={can('expenses', 'create')} canEdit={can('expenses', 'edit') || can('accounts', 'edit')} canDelete={can('accounts', 'delete')}
        nameOf={(e) => e} onMake={(v) => { setMaking(v); setNotice(null) }} by={auth.email ?? 'Demo user'} />
      {!voices.length && <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><Mic size={15} />Outlet logins see only the recorder here; their messages arrive in this list.</p>}
      {making && <AddPetty key={making.id} from={making} ledgers={ledgers} myBranch={null} onClose={() => setMaking(null)}
        onSaved={(m, id) => { markVoiceNote(making.id, auth.email ?? 'Demo user', id); setMaking(null); setNotice(m + ' The voice message is marked as entered.') }} />}
    </div>
  )
}
