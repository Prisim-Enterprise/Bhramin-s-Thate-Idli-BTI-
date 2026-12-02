import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Camera, Mic, Paperclip, Save } from 'lucide-react'
import { VoiceClip } from '../../../components/VoiceRecorder'
import { Button, Card, inputCls } from '../../../components/ui'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { useReportData } from '../../../data/analytics'
import { branchName, inr } from '../../../data/mock'
import { keepFile, openReceipt } from '../../../data/ledgerStore'
import { pettyLedgers, pettyLines, savePettyExpense } from '../../../data/petty'
import { indiaDate } from '../../../data/posRules'

// Expenses at the counter: money paid out of the outlet's cash (water tanker, conveyance, a small purchase …).
// Saving posts it straight to the books (Dr the expense, Cr the outlet's Imprest).
// Voice messages to the Central Kitchen are on their own page, Misk.

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

export default function PosExpenses({ branch }: { branch: string }) {
  const { can } = useApp()
  const auth = useAuth()
  const by = auth.email ?? 'Demo user'
  const R = useReportData()
  const ledgers = useMemo(() => pettyLedgers(R.d), [R.d])
  const today = indiaDate(new Date())
  const canSpend = can('expenses', 'create')

  const [ledger, setLedger] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [formKey, setFormKey] = useState(0) // resets the file input after saving

  const clear = () => { setLedger(''); setAmount(''); setNote(''); setPhoto(null); setFormKey((k) => k + 1) }
  const amt = Number(amount)

  const saveExpense = async () => {
    setMsg(null); setBusy(true)
    try {
      const receipt = photo ? await keepFile(photo, 1024 * 1024) : undefined
      savePettyExpense({ branch, date: today, ledger, amount: amt, note, receipt, by, from: 'POS' })
      setMsg({ ok: true, text: `Saved: ${inr(amt)} for ${ledger.trim()} at ${branchName(branch)}, paid from the counter cash. It is in the books now.` })
      clear()
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) }
    setBusy(false)
  }
  const spent = pettyLines(R.d, { branch }).filter((l) => l.date === today && l.from === 'Petty journal')
  const total = spent.reduce((t, l) => t + l.amount, 0)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" data-testid="pos-expenses">
      <Card title={`Spend from the counter cash · ${branchName(branch)}`}>
        <div className="space-y-3" key={formKey}>
          {canSpend && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-600">What was it for?
                <input aria-label="Expense for" list="pos-expense-ledgers" className={inputCls + ' mt-1'} placeholder="e.g. Water Tanker" value={ledger} onChange={(e) => setLedger(e.target.value)} />
                <datalist id="pos-expense-ledgers">{ledgers.map((l) => <option key={l} value={l} />)}</datalist>
              </label>
              <label className="block text-xs font-medium text-slate-600">Amount paid ₹
                <input aria-label="Amount paid" type="number" min="0" step="0.01" inputMode="decimal" className={inputCls + ' mt-1 text-right'} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
            </div>
          )}
          <label className="block text-xs font-medium text-slate-600">Note {canSpend ? '(optional)' : ''}
            <input aria-label="Expense note" className={inputCls + ' mt-1'} placeholder="e.g. 2 cans of drinking water, paid to Ravi" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {canSpend && (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:border-slate-400">
              <Camera size={16} className="text-slate-500" /> {photo ? photo.name : 'Photo of the bill (optional)'}
              <input aria-label="Bill photo" type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            </label>
          )}
          {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>}
          <div className="flex flex-wrap gap-2">
            {canSpend && <Button icon={Save} disabled={busy || !ledger.trim() || !(amt > 0)} onClick={() => void saveExpense()}>Save expense</Button>}
            <Link to="/admin/misk" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><Mic size={15} className="text-[#7a2228]" /> Send a voice message (Misk)</Link>
          </div>
          <p className="text-xs text-slate-500">
            <b>Save expense</b> puts it in the books now: Dr {ledger.trim() || 'the expense'}, Cr {branchName(branch)} - Imprest (counter cash).
            {' '}Don’t know the amount or the head? Send a voice message from <b>Misk</b> and the Central Kitchen enters it.
          </p>
        </div>
      </Card>

      <div className="space-y-4">
        <Card title={`Paid out today · ${inr(Math.round(total * 100) / 100)}`} pad={false}>
          {spent.length ? (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="pos-spent-today">
              {spent.map((l) => (
                <li key={l.key} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <span className="min-w-0 flex-1"><span className="font-medium text-slate-800">{l.ledger}</span><span className="block truncate text-xs text-slate-500">{time(l.at)} · {l.note}</span></span>
                  {l.voice && <VoiceClip file={l.voice} />}
                  {l.receipt && <button aria-label="View bill" className="text-[#7a2228]" onClick={() => openReceipt(l.receipt!)}><Paperclip size={15} /></button>}
                  <span className="w-20 text-right font-semibold tabular-nums">{inr(l.amount)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="px-4 py-4 text-sm text-slate-500">Nothing paid out from the counter today.</p>}
        </Card>
      </div>
    </div>
  )
}
