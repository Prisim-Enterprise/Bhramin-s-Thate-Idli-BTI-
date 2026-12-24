import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Mic, Paperclip, Plus, RotateCcw, Trash2, Wallet, X, Printer } from 'lucide-react'
import { Badge, Button, Card, Table, inputCls } from '../../../components/ui'
import { ScopePicker, Tile, downloadCsv, money } from '../../../components/report'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { BRANCHES, branchName, inr } from '../../../data/mock'
import { fmtDateTime, niceDate } from '../../../data/entries'
import { deleteManualVoucher, keepFile, openReceipt, type ReceiptFile } from '../../../data/ledgerStore'
import { imprestLedger } from '../../../data/books'
import { monthName, useReportData } from '../../../data/analytics'
import { printSavedVoucher } from '../../../lib/cashVoucherPrint'
import { pettyLedgers, pettyLines, savePettyExpense } from '../../../data/petty'
import { deleteVoiceNote, markVoiceNote, reopenVoiceNote, useVoiceNotes, type VoiceNote, saveOutletExpenseVoice } from '../../../data/voiceNotes'
import VoiceRecorder, { VoiceClip, type Recording } from '../../../components/VoiceRecorder'
import { API_ON, listLogins, type Login } from '../../../lib/api'
import { OpsHeader } from './shared'

const today = () => new Date().toLocaleDateString('en-CA')

/** A branch manager reports a petty expense: saved as a Journal (Dr expense, Cr the branch's cash). */
export function AddPetty({ ledgers, myBranch, onClose, onSaved, from }: { ledgers: string[]; myBranch: string | null; onClose: () => void; onSaved: (msg: string, voucherId: string) => void; from?: VoiceNote }) {
  const auth = useAuth()
  const [branch, setBranch] = useState(from?.branch ?? myBranch ?? 'B1')
  const [date, setDate] = useState(from?.date ?? today())
  const [ledger, setLedger] = useState('')
  const [amount, setAmount] = useState(from?.amount ? String(from.amount) : '')
  const [note, setNote] = useState(from?.note ?? '')
  const [paidTo, setPaidTo] = useState('')
  const [printIt, setPrintIt] = useState(true)
  const [rec, setRec] = useState<Recording | null>(null)
  const needVoice = !!myBranch && !from // an outlet's own expense comes with a voice message
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const valid = ledger.trim() && Number(amount) > 0 && date && (!needVoice || rec)

  const save = async () => {
    if (!valid) return
    setBusy(true)
    setErr(null)
    try {
      let receipt: ReceiptFile | undefined
      if (file) receipt = await keepFile(file)
      const voice = rec ? await keepFile(rec.file, 1024 * 1024) : from?.audio
      const id = savePettyExpense({ branch, date, ledger, amount: Number(amount), note, receipt, voice, paidTo, by: auth.email ?? 'Demo user', from: 'Petty Expenses' })
      if (rec && voice) await saveOutletExpenseVoice({ branch, date, ledger, amount: Number(amount), note, by: auth.email ?? 'Demo user', audio: voice, seconds: rec.seconds, voucherId: id })
      if (printIt) printSavedVoucher(id, branchName(branch))
      onSaved(`Saved ${inr(Number(amount))} for ${ledger.trim()} at ${branchName(branch)}.`, id)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-label="Add petty expense">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <p className="text-lg font-semibold">{from ? 'Expense from a voice message' : 'Add petty expense'}</p>
          <button aria-label="Close" onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
          {from && <div className="rounded-lg bg-slate-50 p-3 sm:col-span-2"><p className="mb-1.5 text-xs text-slate-500">Listen, then fill in what was spent · {branchName(from.branch)}, {fmtDateTime(from.at)}</p><VoiceClip file={from.audio} seconds={from.seconds} /></div>}
          <label className="text-xs font-medium text-slate-600">Branch
            <select className={inputCls + ' mt-1'} value={branch} disabled={!!myBranch} onChange={(e) => setBranch(e.target.value)}>
              {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></label>
          <label className="text-xs font-medium text-slate-600">Date<input type="date" className={inputCls + ' mt-1'} value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">What for (ledger)
            <input list="petty-ledgers" className={inputCls + ' mt-1'} placeholder="e.g. Conveyance, Transportation, Cleaning" value={ledger} onChange={(e) => setLedger(e.target.value)} />
            <datalist id="petty-ledgers">{ledgers.map((l) => <option key={l} value={l} />)}</datalist></label>
          <label className="text-xs font-medium text-slate-600">Amount (₹)<input type="number" min="0" step="0.01" className={inputCls + ' mt-1 text-right'} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="text-xs font-medium text-slate-600">Bill / receipt (optional)<input type="file" accept="image/*,application/pdf" className="mt-1 block w-full text-xs" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Note (optional)<input className={inputCls + ' mt-1'} value={note} placeholder="e.g. auto to market for vegetables" onChange={(e) => setNote(e.target.value)} /></label>
          {needVoice && <div className="sm:col-span-2"><VoiceRecorder value={rec} onChange={setRec} label="Voice message (required): what was bought, for how much, and why" optional={false} /></div>}
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Paid to Mr./Mrs. (name on the voucher)<input aria-label="Paid to" className={inputCls + ' mt-1'} value={paidTo} placeholder="e.g. Sudha Traders" onChange={(e) => setPaidTo(e.target.value)} /></label>
          <div className="sm:col-span-2"><label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" aria-label="Print the voucher" checked={printIt} onChange={(e) => setPrintIt(e.target.checked)} /> Print the Cash Payment Voucher</label></div>
          <p className="text-xs text-slate-500 sm:col-span-2">Saved as a Journal in Account Books: <b>Dr {ledger.trim() || 'expense'}</b>, <b>Cr {imprestLedger(branch)}</b>.</p>
          {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 sm:col-span-2">{err}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button icon={CheckCircle2} disabled={!valid || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save petty expense'}</Button>
        </div>
      </div>
    </div>
  )
}

// Petty expenses from every branch: totals per branch, per manager, and each entry with who entered it and when.
export default function PettyExpenses() {
  const { can, role } = useApp()
  const auth = useAuth()
  const R = useReportData()
  const [manager, setManager] = useState('')
  const [adding, setAdding] = useState(false)
  const [fromVoice, setFromVoice] = useState<VoiceNote | null>(null)
  const voices = useVoiceNotes()
  const [notice, setNotice] = useState<string | null>(null)
  const [logins, setLogins] = useState<Login[]>([])
  useEffect(() => { if (API_ON && role === 'admin') listLogins().then(setLogins).catch(() => setLogins([])) }, [role])
  const { outlet: myBranch } = useApp()

  const all = pettyLines(R.d, R.scope)
  const lines = all.filter((l) => !manager || l.by === manager)
  const total = lines.reduce((t, l) => t + l.amount, 0)
  const nameOf = (email: string) => logins.find((l) => l.email === email)?.name || email || 'unknown'
  const ledgers = useMemo(() => pettyLedgers(R.d), [R.d])

  const branches = BRANCHES.map((b) => {
    const mine = lines.filter((l) => l.branch === b.id)
    const last = mine.reduce<(typeof mine)[number] | null>((a, l) => (!a || (l.at ?? '') > (a.at ?? '') ? l : a), null)
    return { b, total: mine.reduce((t, l) => t + l.amount, 0), n: mine.length, last }
  })
  const reporting = branches.filter((x) => x.n)
  const managers = [...new Set(all.map((l) => l.by))].map((by) => {
    const mine = lines.filter((l) => l.by === by)
    return { by, branches: [...new Set(mine.map((l) => l.branch))], n: mine.length, total: mine.reduce((t, l) => t + l.amount, 0), last: mine.map((l) => l.at).sort().pop() ?? '' }
  }).filter((m) => m.n).sort((a, b) => b.total - a.total)

  const csv = () => downloadCsv(`PRISIM-Petty-Expenses-${R.month || 'all'}.csv`, [
    ['Date', 'Branch', 'Ledger', 'Amount', 'Note', 'Entered by', 'Entered at', 'From'],
    ...lines.map((l) => [l.date, branchName(l.branch), l.ledger, l.amount, l.note, nameOf(l.by), l.at ? fmtDateTime(l.at) : '', l.from]),
  ])

  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="Petty Expenses">
        {R.hasData && <ScopePicker months={R.months} month={R.month} setMonth={R.setMonth} branch={R.branch} setBranch={R.setBranch} monthName={monthName} branches={BRANCHES} />}
        <select aria-label="Manager" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700" value={manager} onChange={(e) => setManager(e.target.value)}>
          <option value="">All managers</option>
          {[...new Set(all.map((l) => l.by))].map((m) => <option key={m} value={m}>{nameOf(m)}</option>)}
        </select>
        <button onClick={csv} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Export</button>
        {can('expenses', 'create') && <Button icon={Plus} onClick={() => { setAdding(true); setNotice(null) }}>Add petty expense</Button>}
      </OpsHeader>
      <p className="-mt-2 mb-4 text-sm text-slate-500">Small expenses paid from each branch's cash, as reported by the branch managers. {myBranch && <>You report for <b>{branchName(myBranch)}</b>.</>}</p>
      {notice && <p className="mb-4 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CheckCircle2 size={16} />{notice}</p>}
      {!all.length && R.month && (() => {
        // Nothing this month: point to the months that do have petty expenses.
        const other = R.months.filter((m) => m !== R.month).map((m) => {
          const ls = pettyLines(R.d, { month: m, branch: R.scope.branch })
          return { m, n: ls.length, v: ls.reduce((t, l) => t + l.amount, 0) }
        }).filter((x) => x.n)
        if (!other.length) return null
        return (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-medium">No petty expenses in {monthName(R.month)}{R.branch ? ` for ${branchName(R.branch)}` : ''}. They are in:</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {other.map((x) => (
                <button key={x.m} onClick={() => R.setMonth(x.m)} className="rounded-lg bg-[#18181b] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#000000]">
                  {monthName(x.m)} · {money(x.v)} · {x.n} entr{x.n === 1 ? 'y' : 'ies'}
                </button>
              ))}
              {other.length > 1 && <button onClick={() => R.setMonth('')} className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Show all months</button>}
            </div>
          </div>
        )
      })()}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Total petty expenses" value={money(total)} note={R.label} />
        <Tile label="Entries" value={String(lines.length)} />
        <Tile label="Branches reporting" value={`${reporting.length} / ${BRANCHES.length}`} />
        <Tile label="Highest branch" value={reporting.length ? money(Math.max(...reporting.map((x) => x.total))) : '—'} note={reporting.length ? [...reporting].sort((a, b) => b.total - a.total)[0].b.name : 'none yet'} />
      </div>

      {/* Voice messages are on Misk; a pointer when some are waiting. */}
      {(() => { const n = voices.filter((v) => v.status === 'new' && (!myBranch || v.branch === myBranch)).length; return n ? (
        <Link to="/admin/misk" data-testid="misk-waiting" className="mt-5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 hover:bg-amber-100">
          <Mic size={15} className="text-[#18181b]" /><b>{n} voice message{n === 1 ? '' : 's'}</b> from the outlets waiting in <b className="underline">Misk</b>
        </Link>) : null })()}

      {/* Each branch */}
      <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-800">By branch</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {branches.filter((x) => !R.branch || x.b.id === R.branch).map(({ b, total: t, n, last }) => (
          <button key={b.id} onClick={() => R.setBranch(R.branch === b.id ? '' : b.id)}
            className={`rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-[#a1a1aa] ${R.branch === b.id ? 'border-[#18181b] ring-2 ring-[#18181b]/15' : 'border-slate-200'}`}>
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Wallet size={15} className="text-[#18181b]" />{b.name}</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{n ? money(t) : '—'}</p>
            <p className="mt-1 text-xs text-slate-500">{n ? `${n} entr${n === 1 ? 'y' : 'ies'}` : 'nothing reported'}</p>
            {last && <p className="mt-1 truncate text-xs text-slate-500">Last: {nameOf(last.by)} · {fmtDateTime(last.at)}</p>}
          </button>
        ))}
      </div>

      {/* Each manager */}
      <Card title="By manager" className="mt-6" pad={false}>
        <Table head={['Manager', 'Branch', 'Entries', 'Total', 'Last entry']}>
          {managers.map((m) => (
            <tr key={m.by} className="cursor-pointer hover:bg-slate-50" onClick={() => setManager(manager === m.by ? '' : m.by)}>
              <td><p className="font-medium text-slate-900">{nameOf(m.by)}</p>{nameOf(m.by) !== m.by && <p className="text-xs text-slate-500">{m.by}</p>}</td>
              <td>{m.branches.map(branchName).join(', ')}</td>
              <td className="tabular-nums">{m.n}</td>
              <td className="font-semibold tabular-nums">{inr(m.total)}</td>
              <td className="text-slate-500">{m.last ? fmtDateTime(m.last) : '—'}</td>
            </tr>
          ))}
          {!managers.length && <tr><td colSpan={5} className="!py-6 text-center text-slate-500">No petty expenses in this period.</td></tr>}
        </Table>
      </Card>

      {/* Every entry */}
      <Card title={`Every entry${manager ? ` · ${nameOf(manager)}` : ''} · ${inr(total)}`} className="mt-4" pad={false}>
        <Table head={['Date', 'Branch', 'What for', 'Amount', 'Entered by', 'Entered at', 'From', '']}>
          {lines.map((l) => (
            <tr key={l.key}>
              <td>{niceDate(l.date)}</td>
              <td className="font-medium text-slate-900">{branchName(l.branch)}</td>
              <td>{l.ledger}{l.note && l.from === 'Petty journal' && !l.note.startsWith('Petty expense:') && <span className="block text-xs text-slate-500">{l.note}</span>}</td>
              <td className="font-semibold tabular-nums">{inr(l.amount)}</td>
              <td>{nameOf(l.by)}</td>
              <td className="text-slate-500">{l.at ? fmtDateTime(l.at) : '—'}</td>
              <td><Badge tone={l.from === 'Petty journal' ? 'violet' : 'slate'}>{l.from === 'Petty journal' ? 'journal' : 'imprest book'}</Badge></td>
              <td className="whitespace-nowrap text-right">
                {l.voice && <span className="mr-2 inline-block align-middle"><VoiceClip file={l.voice} /></span>}
                {l.receipt && (l.receipt.key || l.receipt.dataUrl) && <button aria-label="View receipt" className="mr-2 text-[#18181b]" onClick={() => openReceipt(l.receipt!)}><Paperclip size={15} /></button>}
                {l.voucherId && <button aria-label="Print voucher" title="Print Cash Payment Voucher" className="mr-2 text-slate-400 hover:text-[#18181b]" onClick={() => printSavedVoucher(l.voucherId!, branchName(l.branch))}><Printer size={15} /></button>}
                {l.voucherId && (can('accounts', 'delete') || (l.by === auth.email && can('expenses', 'edit'))) && (
                  <button aria-label="Delete entry" className="text-slate-400 hover:text-rose-600" onClick={() => { if (confirm(`Delete ${inr(l.amount)} for ${l.ledger}?`)) deleteManualVoucher(l.voucherId!) }}><Trash2 size={15} /></button>
                )}
              </td>
            </tr>
          ))}
          {!lines.length && <tr><td colSpan={8} className="!py-6 text-center text-slate-500">Nothing yet. Branch managers use “Add petty expense”; expense lines from uploaded Imprest Books also show here.</td></tr>}
          {lines.length > 0 && <tr className="bg-slate-50 font-semibold"><td colSpan={3}>Total</td><td className="tabular-nums">{inr(total)}</td><td colSpan={4} /></tr>}
        </Table>
      </Card>

      {adding && <AddPetty ledgers={ledgers} myBranch={myBranch} onClose={() => setAdding(false)} onSaved={(msg) => { setAdding(false); setNotice(msg) }} />}
      {fromVoice && <AddPetty key={fromVoice.id} from={fromVoice} ledgers={ledgers} myBranch={myBranch} onClose={() => setFromVoice(null)}
        onSaved={(msg, id) => { markVoiceNote(fromVoice.id, auth.email ?? 'Demo user', id); setFromVoice(null); setNotice(msg + ' The voice message is marked as entered.') }} />}
    </div>
  )
}

/** Voice messages from the outlets, newest first: listen, turn into an expense, or mark done. */
export function VoiceMessages({ notes, show, setShow, canMake, canEdit, canDelete, nameOf, onMake, by }: {
  notes: VoiceNote[]; show: 'new' | 'done' | 'all'; setShow: (s: 'new' | 'done' | 'all') => void
  canMake: boolean; canEdit: boolean; canDelete: boolean; nameOf: (email: string) => string; onMake: (v: VoiceNote) => void; by: string
}) {
  const waiting = notes.filter((v) => v.status === 'new').length
  const list = notes.filter((v) => show === 'all' || v.status === show).sort((a, b) => b.at.localeCompare(a.at))
  const chip = (id: typeof show, label: string) => (
    <button onClick={() => setShow(id)} className={`rounded-full px-3 py-1 text-xs font-medium ${show === id ? 'bg-[#18181b] text-white' : 'bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50'}`}>{label}</button>
  )
  return (
    <section id="voice" className="mt-6 scroll-mt-20" data-testid="voice-messages">
      <Card pad={false} title={<span className="inline-flex items-center gap-2"><Mic size={15} className="text-[#18181b]" />Voice messages from the outlets {waiting > 0 && <Badge tone="amber">{`${waiting} waiting`}</Badge>}</span>}
        actions={<div className="flex gap-1.5">{chip('new', 'Waiting')}{chip('done', 'Entered')}{chip('all', 'All')}</div>}>
        <Table head={['Outlet', 'When', 'From', 'Message', 'Note / amount', 'Status', '']}>
          {list.map((v) => (
            <tr key={v.id} data-testid="voice-row">
              <td className="font-medium text-slate-900">{branchName(v.branch)}</td>
              <td className="whitespace-nowrap text-slate-500">{fmtDateTime(v.at)}</td>
              <td>{nameOf(v.by)}</td>
              <td><VoiceClip file={v.audio} seconds={v.seconds} /></td>
              <td className="min-w-[12rem] max-w-[20rem] whitespace-normal break-words text-slate-600">{v.ledger && <span className="block font-medium text-slate-800">{v.ledger}</span>}{v.note}{v.amount ? <span className="block font-semibold tabular-nums text-slate-800">{inr(v.amount)}</span> : ''}</td>
              <td>{v.status === 'done' ? <Badge tone="green">{v.ledger ? 'Entered at outlet' : 'Entered'}</Badge> : <Badge tone="amber">Waiting</Badge>}{v.doneBy && <span className="block text-xs text-slate-400">{nameOf(v.doneBy)}</span>}</td>
              <td className="whitespace-nowrap text-right">
                {v.status === 'new' && canMake && <Button size="sm" onClick={() => onMake(v)}>Make expense</Button>}
                {v.status === 'new' && canEdit && <button className="ml-2 text-xs font-medium text-slate-500 hover:text-slate-800" onClick={() => markVoiceNote(v.id, by)}>Mark done</button>}
                {v.status === 'done' && canEdit && <button aria-label="Reopen" className="text-slate-400 hover:text-slate-700" onClick={() => reopenVoiceNote(v.id)}><RotateCcw size={15} /></button>}
                {canDelete && <button aria-label="Delete voice message" className="ml-2 text-slate-400 hover:text-rose-600" onClick={() => { if (confirm('Delete this voice message?')) deleteVoiceNote(v.id) }}><Trash2 size={15} /></button>}
              </td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={7} className="!py-6 text-center text-slate-500">{show === 'new' ? 'No voice messages waiting.' : 'No voice messages.'} Outlets send them from Misk, or with an expense at POS → Expenses.</td></tr>}
        </Table>
      </Card>
    </section>
  )
}
