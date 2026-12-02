import { useMemo, useState } from 'react'
import UploadHint from '../../components/UploadHint'
import { ChefHat, FileUp, Loader2, Paperclip, Pencil, Plus, Trash2, UtensilsCrossed } from 'lucide-react'
import { ReportHeader, ScopePicker, Tile, downloadCsv, money } from '../../components/report'
import { Badge, Button, inputCls } from '../../components/ui'
import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'
import { monthName } from '../../data/analytics'
import { niceDate } from '../../data/entries'
import { BRANCHES, branchName, inr } from '../../data/mock'
import { keepFile, openReceipt, useCustomLedgers, useManualVouchers, type ManualVoucher, type OdcInfo, type ReceiptFile } from '../../data/ledgerStore'
import { readOdcFile } from '../../lib/readOdc'
import { isPdfFile, isSheetFile } from '../../lib/sheetFile'
import { ODC_FOOD, ODC_GST, ODC_SALES, deleteOdc, isOdc, odcFigures, odcLines, saveOdc, type OdcInput } from '../../data/odc'

// ODC entries typed by hand: outdoor catering we sell, and food an outside kitchen or cook makes for us.
// Each one can be with GST (5%) or without GST, and is posted to the books as a Sales or Purchase voucher.

const r2 = (n: number) => Math.round(n * 100) / 100
const today = () => new Date().toISOString().slice(0, 10)
const OUTLETS = BRANCHES
const KIND: Record<OdcInfo['kind'], { label: string; short: string; party: string; icon: typeof ChefHat }> = {
  catering: { label: 'Catering service (we sell)', short: 'Catering', party: 'Customer name', icon: UtensilsCrossed },
  outsourced: { label: 'Outsourced food (outside cook / kitchen)', short: 'Outsourced', party: 'Cook / kitchen name', icon: ChefHat },
}
type Form = Omit<OdcInput, 'amount' | 'persons'> & { amount: string; persons: string }
const blank = (kind: OdcInfo['kind'] = 'catering', branch = 'B1'): Form => ({ kind, withGst: true, party: '', items: '', persons: '', via: 'cash', bank: '', date: today(), branch, amount: '', refNo: '', note: '' })

export default function OdcEntries() {
  const { can } = useApp()
  const auth = useAuth()
  const by = auth.email ?? 'Demo user'
  const canEdit = can('accounts', 'create') || can('accounts', 'edit')
  const vouchers = useManualVouchers(), ledgers = useCustomLedgers()
  const banks = ledgers.filter((l) => l.group === 'bank' || l.group === 'bankOD').map((l) => l.name)
  const all = useMemo(() => vouchers.filter(isOdc).sort((a, b) => b.date.localeCompare(a.date) || b.addedAt.localeCompare(a.addedAt)), [vouchers])

  const [f, setF] = useState<Form | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [reading, setReading] = useState(false)
  const [readNote, setReadNote] = useState<{ ok: boolean; text: string } | null>(null)
  // A PDF or Excel bill fills the form; the file is kept as the bill copy. A photo is only attached.
  const pickBill = async (file: File | undefined, kind: OdcInfo['kind'], base?: Form) => {
    if (!file) return
    setFile(file); setReadNote(null)
    if (!isPdfFile(file) && !isSheetFile(file)) return
    setReading(true)
    const r = await readOdcFile(file, kind)
    setReading(false)
    if (!r.ok) return setReadNote({ ok: false, text: r.reason })
    setF((x) => {
      const cur = x ?? base ?? blank(kind, branch || 'B1')
      return { ...cur, kind, party: r.party ?? cur.party, date: r.date ?? cur.date, refNo: r.refNo ?? cur.refNo, items: r.items || cur.items,
        persons: r.persons ? String(r.persons) : cur.persons, amount: r.amount != null ? String(r.amount) : cur.amount, withGst: r.withGst }
    })
    setReadNote({ ok: true, text: r.note })
  }
  const set = (p: Partial<Form>) => setF((x) => (x ? { ...x, ...p } : x))

  const months = useMemo(() => {
    const m = new Set(all.map((v) => v.date.slice(0, 7))); m.add(today().slice(0, 7))
    return [...m].sort().reverse()
  }, [all])
  const [picked, setMonth] = useState<string | null>(null)
  const month = picked ?? (all[0]?.date.slice(0, 7) || months[0]) // the latest month with an entry
  const [branch, setBranch] = useState('')
  const [kind, setKind] = useState<'' | OdcInfo['kind']>('')
  const list = all.filter((v) => (!month || v.date.startsWith(month)) && (!branch || v.branch === branch) && (!kind || v.odc!.kind === kind))
  const tot = (k: OdcInfo['kind'], f2: 'base' | 'gst') => r2(list.filter((v) => v.odc!.kind === k).reduce((t, v) => t + odcFigures(v)[f2], 0))

  const input: OdcInput | null = f ? { ...f, amount: Number(f.amount) || 0, persons: Number(f.persons) || undefined } : null
  const preview = input && input.amount > 0 ? odcLines(input) : null

  const edit = (v: ManualVoucher) => {
    const o = v.odc!
    setF({ ...o, id: v.id, date: v.date, branch: v.branch, amount: String(odcFigures(v).base), persons: o.persons ? String(o.persons) : '', bank: o.bank ?? '', refNo: v.refNo ?? '', note: '' })
    setFile(null); setMsg(null); window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const save = async () => {
    if (!input) return
    try {
      let receipt: ReceiptFile | undefined
      if (file) receipt = await keepFile(file)
      const v = saveOdc({ ...input, receipt }, by)
      const fig = odcFigures(v)
      setMsg({ tone: 'ok', text: `Saved: ${KIND[input.kind].short} ${inr(fig.base)}${fig.gst ? ` + GST ${inr(fig.gst)}` : ' (without GST)'} = ${inr(fig.total)}, posted as a ${v.type} voucher on ${niceDate(v.date)}.` })
      setF(null); setFile(null); setReadNote(null); setMonth(v.date.slice(0, 7))
    } catch (e) { setMsg({ tone: 'error', text: (e as Error).message }) }
  }
  const remove = (v: ManualVoucher) => { if (confirm(`Delete this ODC entry (${v.odc!.party}, ${inr(v.amount)})? Its voucher is taken out of the books.`)) deleteOdc(v.id) }

  const csv = () => downloadCsv(`BTI-ODC-${month || 'all'}.csv`, [
    ['Date', 'Outlet', 'Type', 'Party', 'Items', 'Persons', 'Amount (before GST)', 'GST', 'GST %', 'Total', 'Paid / received via', 'Ref no.', 'Voucher'],
    ...list.map((v) => { const o = v.odc!, x = odcFigures(v); return [v.date, branchName(v.branch), KIND[o.kind].short, o.party, o.items, o.persons ?? '', x.base, x.gst, o.withGst ? ODC_GST : 0, x.total, o.via === 'bank' ? o.bank ?? 'bank' : o.via, v.refNo ?? '', v.type] }),
  ])
  const sel = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700'
  const picker = <>
    <ScopePicker months={months} month={month} setMonth={setMonth} branch={branch} setBranch={setBranch} monthName={monthName} branches={OUTLETS} />
    <select aria-label="Type" className={sel} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
      <option value="">Catering + outsourced</option><option value="catering">Catering only</option><option value="outsourced">Outsourced only</option>
    </select>
    {canEdit && !f && <Button icon={Plus} onClick={() => { setF(blank(kind || 'catering', branch || 'B1')); setMsg(null); setReadNote(null) }}>New ODC entry</Button>}
    {canEdit && !f && (
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border-2 border-[#7a2228] bg-white px-4 py-2 text-sm font-semibold text-[#7a2228] hover:bg-[#fbf3e4]">
        <FileUp size={16} /> Upload bill (PDF / Excel)
        <input type="file" hidden aria-label="ODC bill file" accept=".pdf,application/pdf,.xlsx,.xlsm,.xls,.csv"
          onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; const k = kind || 'catering'; const b0 = blank(k, branch || 'B1'); setF(b0); setMsg(null); void pickBill(x, k, b0) }} />
      </label>
    )}
  </>

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader title="ODC Entries" period={(month ? monthName(month) : 'All months') + (branch ? ` · ${branchName(branch)}` : '')} actions={picker} onCsv={list.length ? csv : undefined} />
      {canEdit && !f && <UploadHint kind="odc" className="mb-4" />}

      {msg && <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.tone === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>}

      {f && (
        <div className="mb-5 rounded-2xl border-2 border-[#7a2228]/20 bg-white p-5 shadow-sm" data-testid="odc-form">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-slate-900">{f.id ? 'Alter ODC entry' : 'New ODC entry'}</p>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
              {reading ? <Loader2 size={15} className="animate-spin" /> : <FileUp size={15} />} {reading ? 'Reading…' : 'Read from bill (PDF / Excel)'}
              <input type="file" hidden aria-label="Read bill" accept=".pdf,application/pdf,.xlsx,.xlsm,.xls,.csv" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; void pickBill(x, f.kind) }} />
            </label>
          </div>
          {readNote && <p data-testid="odc-read" className={`mb-4 rounded-lg px-3 py-2 text-sm ${readNote.ok ? 'bg-sky-50 text-sky-800' : 'bg-rose-50 text-rose-700'}`}>{readNote.text}</p>}
          <div className="mb-4 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="ODC type">
            {(Object.keys(KIND) as OdcInfo['kind'][]).map((k) => {
              const K = KIND[k], on = f.kind === k
              return (
                <button key={k} type="button" role="radio" aria-checked={on} onClick={() => set({ kind: k })}
                  className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm ${on ? 'border-[#7a2228] bg-[#7a2228]/5 font-semibold text-[#7a2228]' : 'border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                  <K.icon size={18} /><span>{K.label}<span className="block text-xs font-normal text-slate-500">{k === 'catering' ? 'Money we earn: posted as a Sales voucher' : 'Money we spend: posted as a Purchase voucher'}</span></span>
                </button>
              )
            })}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Date</span><input aria-label="Date" type="date" className={inputCls} value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Outlet</span>
              <select aria-label="Outlet" className={inputCls} value={f.branch} onChange={(e) => set({ branch: e.target.value })}>{OUTLETS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-medium text-slate-600">{KIND[f.kind].party}</span><input aria-label="Party" className={inputCls} value={f.party} onChange={(e) => set({ party: e.target.value })} placeholder={f.kind === 'catering' ? 'e.g. Ramesh – wedding at Hebbal' : 'e.g. Manjunath (holige cook)'} /></label>
            <label className="block sm:col-span-2 lg:col-span-3"><span className="mb-1 block text-xs font-medium text-slate-600">Items / details</span><input aria-label="Items" className={inputCls} value={f.items} onChange={(e) => set({ items: e.target.value })} placeholder={f.kind === 'catering' ? 'e.g. Thatte idli, vada, chutney, sambar' : 'e.g. 200 holige, 5 kg kesari bath'} /></label>
            {f.kind === 'catering' && <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Persons / plates</span><input aria-label="Persons" type="number" min="0" className={inputCls} value={f.persons} onChange={(e) => set({ persons: e.target.value })} /></label>}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Amount (before GST) ₹</span><input aria-label="Amount" type="number" min="0" step="0.01" className={inputCls} value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></label>
            <div>
              <span className="mb-1 block text-xs font-medium text-slate-600">GST</span>
              <div className="flex rounded-lg border border-slate-300 p-0.5" role="radiogroup" aria-label="GST">
                {[true, false].map((g) => (
                  <button key={String(g)} type="button" role="radio" aria-checked={f.withGst === g} onClick={() => set({ withGst: g })}
                    className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${f.withGst === g ? 'bg-[#7a2228] text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{g ? `With GST ${ODC_GST}%` : 'Without GST'}</button>
                ))}
              </div>
            </div>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">{f.kind === 'catering' ? 'Received in' : 'Paid from'}</span>
              <select aria-label="Via" className={inputCls} value={f.via} onChange={(e) => set({ via: e.target.value as Form['via'] })}>
                <option value="cash">Cash (outlet Imprest)</option><option value="bank">Bank</option><option value="credit">{f.kind === 'catering' ? 'On credit (customer owes)' : 'On credit (we owe the cook)'}</option>
              </select></label>
            {f.via === 'bank' && <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Bank account</span>
              <select aria-label="Bank" className={inputCls} value={f.bank} onChange={(e) => set({ bank: e.target.value })}><option value="">Pick…</option>{banks.map((b) => <option key={b}>{b}</option>)}</select></label>}
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Bill / ref no.</span><input aria-label="Ref no" className={inputCls} value={f.refNo} onChange={(e) => set({ refNo: e.target.value })} /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Bill copy (PDF, Excel or photo){file ? `: ${file.name}` : ''}</span>
              <input aria-label="Bill copy" type="file" accept="image/*,.pdf,application/pdf,.xlsx,.xls,.csv" className="block w-full text-sm text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
            <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-medium text-slate-600">Note</span><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => set({ note: e.target.value })} /></label>
          </div>

          {preview && (
            <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm" data-testid="odc-preview">
              <p className="mb-2 font-semibold text-slate-900">Posted to the books: {preview.type} voucher</p>
              <table className="w-full max-w-xl"><tbody className="[&_td]:py-0.5 [&_td]:tabular-nums">
                {preview.lines.map((l, i) => <tr key={i}><td className="w-8 text-slate-500">{l.dr ? 'Dr' : 'Cr'}</td><td className={l.cr ? 'pl-4' : ''}>{l.ledger || <span className="text-rose-600">{f.via === 'bank' ? 'pick the bank' : 'enter the party name'}</span>}</td><td className="text-right">{inr(l.dr || l.cr)}</td></tr>)}
              </tbody></table>
              <p className="mt-2 text-slate-600">Amount {inr(preview.sub)} {preview.gst ? `+ GST ${ODC_GST}% ${inr(preview.gst)}` : '· without GST'} = <b>{inr(preview.total)}</b>
                {preview.gst > 0 && <span className="text-xs text-slate-500"> · {f.kind === 'catering' ? 'GST is a credit to Output CGST @ 2.5% and Output SGST @ 2.5%, half each (you pay it to the government)' : 'GST is a debit to Input GST (check with your CA whether credit can be claimed: restaurants on 5% usually cannot)'}</span>}</p>
            </div>
          )}

          <div className="mt-4 flex gap-2">
            <Button onClick={save} disabled={!preview}>{f.id ? 'Save changes' : 'Save ODC entry'}</Button>
            <Button variant="secondary" onClick={() => { setF(null); setFile(null); setReadNote(null) }}>Cancel</Button>
          </div>
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Catering sales (before GST)" value={money(tot('catering', 'base'))} note={`${ODC_SALES} · Cr`} tone="green" />
        <Tile label="Output GST on catering" value={money(tot('catering', 'gst'))} note="Cr Output CGST 2.5% + SGST 2.5%" />
        <Tile label="Outsourced food (before GST)" value={money(tot('outsourced', 'base'))} note={`${ODC_FOOD} · Dr`} tone="amber" />
        <Tile label="GST on outsourced food" value={money(tot('outsourced', 'gst'))} note="Dr Input GST" />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm" data-testid="odc-list">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>{['Date', 'Outlet', 'Type', 'Party / items', 'Amount', 'GST', 'Total', 'Via', ''].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2">
              {list.map((v) => {
                const o = v.odc!, x = odcFigures(v)
                return (
                  <tr key={v.id} data-testid="odc-row">
                    <td className="whitespace-nowrap">{niceDate(v.date)}</td>
                    <td className="whitespace-nowrap">{branchName(v.branch)}</td>
                    <td><Badge tone={o.kind === 'catering' ? 'green' : 'amber'}>{KIND[o.kind].short}</Badge></td>
                    <td className="max-w-xs"><span className="font-medium text-slate-800">{o.party}</span><span className="block truncate text-xs text-slate-500">{o.items}{o.persons ? ` · ${o.persons} persons` : ''}{v.refNo ? ` · ref ${v.refNo}` : ''}</span></td>
                    <td className="tabular-nums">{inr(x.base)}</td>
                    <td className="tabular-nums">{o.withGst ? <>{inr(x.gst)}<span className="block text-xs text-slate-400">{ODC_GST}% · {o.kind === 'catering' ? 'Cr CGST + SGST' : 'Dr Input GST'}</span></> : <span className="text-slate-400">No GST</span>}</td>
                    <td className="tabular-nums font-medium">{inr(x.total)}</td>
                    <td className="whitespace-nowrap text-xs text-slate-600">{o.via === 'cash' ? 'Cash (Imprest)' : o.via === 'bank' ? o.bank : 'On credit'}</td>
                    <td className="whitespace-nowrap text-right">
                      {v.receipt && <button aria-label="View bill" onClick={() => openReceipt(v.receipt!)} className="p-1 text-slate-500 hover:text-[#7a2228]"><Paperclip size={15} /></button>}
                      {canEdit && <button aria-label="Alter" onClick={() => edit(v)} className="p-1 text-slate-500 hover:text-[#7a2228]"><Pencil size={15} /></button>}
                      {canEdit && <button aria-label="Delete" onClick={() => remove(v)} className="p-1 text-slate-500 hover:text-rose-600"><Trash2 size={15} /></button>}
                    </td>
                  </tr>
                )
              })}
              {!list.length && <tr><td colSpan={9} className="!py-8 text-center text-slate-500">No ODC entries {month ? `in ${monthName(month)}` : 'yet'}. Use “New ODC entry” for outdoor catering or food from an outside cook.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
