import { useMemo, useRef, useState } from 'react'
import { Paperclip, Plus, Trash2, Printer } from 'lucide-react'
import { ReportHeader, Tile, downloadCsv, money } from '../../../components/report'
import { Badge, Button, Card, inputCls } from '../../../components/ui'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { monthName } from '../../../data/analytics'
import { niceDate } from '../../../data/entries'
import { BRANCHES, branchName, inr } from '../../../data/mock'
import { deleteManualVoucher, keepFile, openReceipt, useCustomLedgers, useManualVouchers, type ReceiptFile } from '../../../data/ledgerStore'
import { HEADS } from '../../../data/mis'
import { printSavedVoucher } from '../../../lib/cashVoucherPrint'
import { PAY_HEADS, cashRegister, receiptFrom, saveCashLine } from '../../../data/ckCash'

// Central Kitchen Cash Book: the head-office cash register, line by line, in the same columns as the paper register.
// Each payment says which outlet it was spent for, so cash expenses show outlet by outlet (fixed and variable).

const r2 = (n: number) => Math.round(n * 100) / 100
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) }
const drcr = (n: number) => `${inr(Math.abs(n))} ${n < 0 ? 'Cr' : 'Dr'}`

export default function CkCashBook() {
  const { can } = useApp()
  const auth = useAuth()
  const by = auth.email ?? 'Demo user'
  const vouchers = useManualVouchers(), ledgers = useCustomLedgers()
  const canEdit = can('accounts', 'create') || can('accounts', 'edit')

  const months = useMemo(() => {
    const set = new Set([today().slice(0, 7), ...vouchers.filter((v) => (v.lines ?? []).some((l) => l.ledger === 'Cash')).map((v) => v.date.slice(0, 7))])
    return [...set].sort().reverse()
  }, [vouchers])
  const [month, setMonth] = useState(months[0])
  const [outlet, setOutlet] = useState('')
  const from = month + '-01', to = monthEnd(month)
  const reg = useMemo(() => cashRegister(vouchers, from, to), [vouchers, from, to])
  const lines = reg.lines.filter((l) => !outlet || l.branch === outlet)
  const totalIn = r2(reg.lines.reduce((t, l) => t + l.receipt, 0)), totalOut = r2(reg.lines.reduce((t, l) => t + l.payment, 0))

  // Cash expenses outlet by outlet: fixed (salary, bonus, rent, remuneration) and variable (current, water, other).
  const byOutlet = useMemo(() => {
    const m = new Map<string, { fixed: number; variable: number; other: number; total: number; heads: Map<string, number> }>()
    for (const l of reg.lines) {
      if (!l.payment) continue
      const o = m.get(l.branch) ?? { fixed: 0, variable: 0, other: 0, total: 0, heads: new Map() }
      const section = l.kind ? HEADS[l.kind].section : 'variable'
      if (section === 'fixed') o.fixed = r2(o.fixed + l.payment); else if (section === 'variable') o.variable = r2(o.variable + l.payment); else o.other = r2(o.other + l.payment)
      o.total = r2(o.total + l.payment)
      const label = l.kind ? HEADS[l.kind].label : l.head
      o.heads.set(label, r2((o.heads.get(label) ?? 0) + l.payment))
      m.set(l.branch, o)
    }
    return [...m].sort((a, b) => b[1].total - a[1].total)
  }, [reg.lines])

  // The entry row.
  const [kind, setKind] = useState<'payment' | 'receipt'>('payment')
  const [f, setF] = useState({ date: today(), particulars: '', amount: '', branch: 'CK', head: '', remark: '', paidTo: '' })
  const [printIt, setPrintIt] = useState(true)
  const [slip, setSlip] = useState<ReceiptFile | null>(null)
  const [slipBusy, setSlipBusy] = useState(false)
  const slipRef = useRef<HTMLInputElement>(null)
  const pickSlip = async (file?: File) => {
    if (!file) return
    setSlipBusy(true)
    try { setSlip(await keepFile(file)) } catch (e) { setMsg({ ok: false, text: `Could not keep the slip: ${e instanceof Error ? e.message : String(e)}` }) } finally { setSlipBusy(false) }
  }
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const banks = ledgers.filter((l) => l.group === 'bank' || l.group === 'bankOD').map((l) => l.name)
  const heads = kind === 'payment' ? [...new Set([...PAY_HEADS, ...ledgers.filter((l) => l.group === 'indirectExp' || l.group === 'directExp').map((l) => l.name)])] : receiptFrom(banks, BRANCHES.filter((b) => b.id !== 'CK'))
  const save = () => {
    try {
      const id = saveCashLine({ date: f.date, kind, particulars: f.particulars, amount: Number(f.amount), branch: f.branch, head: f.head, remark: f.remark, paidTo: f.paidTo, slip: slip ?? undefined, by })
      if (kind === 'payment' && printIt) printSavedVoucher(id, branchName(f.branch))
      setMsg({ ok: true, text: `Saved: ${kind === 'payment' ? 'paid' : 'received'} ${inr(Number(f.amount))} · ${f.particulars} · ${branchName(f.branch)}. It is in the Cash Book and the books.` })
      setF({ ...f, particulars: '', amount: '', head: '', remark: '', paidTo: '' })
      setSlip(null); if (slipRef.current) slipRef.current.value = ''
      if (f.date.slice(0, 7) !== month) setMonth(f.date.slice(0, 7))
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) }
  }

  const csv = () => downloadCsv(`PRISIM-CK-Cash-Book-${month}.csv`, [
    ['Date', 'Particulars', 'Payments', 'Receipts', 'Balance', 'Outlet', 'Head', 'Remark'],
    ['', 'Opening balance', '', '', reg.opening, '', '', ''],
    ...lines.map((l) => [l.date, l.particulars, l.payment || '', l.receipt || '', l.balance, branchName(l.branch), l.head, l.remark]),
  ])
  const sel = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700'

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader title="Central Kitchen Cash Book" period={`${monthName(month)}${outlet ? ` · ${branchName(outlet)}` : ''} · head-office cash, kept only at the Central Kitchen`} onCsv={csv} actions={<>
        <select aria-label="Month" className={sel} value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>
        <select aria-label="Outlet" className={sel} value={outlet} onChange={(e) => setOutlet(e.target.value)}><option value="">All outlets</option>{BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      </>} />

      {canEdit && (
        <Card title="New line" className="mb-5">
          <div className="mb-3 flex gap-1.5" role="radiogroup" aria-label="Payment or receipt">
            {(['payment', 'receipt'] as const).map((k) => (
              <button key={k} role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setF({ ...f, head: '' }) }}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${kind === k ? 'bg-[#7a5232] text-white' : 'bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50'}`}>{k === 'payment' ? 'Payment (cash out)' : 'Receipt (cash in)'}</button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[9rem_minmax(0,2fr)_8rem_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.2fr)]">
            <label className="text-xs font-medium text-slate-600">Date<input aria-label="Date" type="date" className={inputCls + ' mt-1'} value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
            <label className="text-xs font-medium text-slate-600">Particulars<input aria-label="Particulars" className={inputCls + ' mt-1'} placeholder={kind === 'payment' ? 'e.g. Rent for November, Chandra Layout' : 'e.g. Cash withdrawn from bank'} value={f.particulars} onChange={(e) => setF({ ...f, particulars: e.target.value })} /></label>
            <label className="text-xs font-medium text-slate-600">{kind === 'payment' ? 'Payment ₹' : 'Receipt ₹'}<input aria-label="Amount" type="number" min="0" step="0.01" className={inputCls + ' mt-1 text-right'} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
            <label className="text-xs font-medium text-slate-600">Outlet<select aria-label="Outlet of the line" className={inputCls + ' mt-1'} value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })}>{BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label className="text-xs font-medium text-slate-600">{kind === 'payment' ? 'Paid for (head)' : 'Received from'}
              <input aria-label="Head" list="ck-cash-heads" className={inputCls + ' mt-1'} placeholder={kind === 'payment' ? 'e.g. Rent - Outlet' : 'e.g. bank account'} value={f.head} onChange={(e) => setF({ ...f, head: e.target.value })} />
              <datalist id="ck-cash-heads">{heads.map((h) => <option key={h} value={h} />)}</datalist></label>
            <label className="text-xs font-medium text-slate-600">Remark<input aria-label="Remark" className={inputCls + ' mt-1'} value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} /></label>
            {kind === 'payment' && <label className="text-xs font-medium text-slate-600 sm:col-span-2">Paid to Mr./Mrs. (name on the voucher)<input aria-label="Paid to" className={inputCls + ' mt-1'} placeholder="e.g. Sudha Traders" value={f.paidTo} onChange={(e) => setF({ ...f, paidTo: e.target.value })} /></label>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">
              <Paperclip size={15} />{slipBusy ? 'Reading…' : slip ? 'Change slip' : 'Attach slip (photo / PDF)'}
              <input ref={slipRef} aria-label="Slip" type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => pickSlip(e.target.files?.[0])} />
            </label>
            {slip && <span className="inline-flex items-center gap-1 text-xs text-slate-600" data-testid="slip-chosen">{slip.name}<button aria-label="Remove slip" className="ml-1 text-slate-400 hover:text-rose-600" onClick={() => { setSlip(null); if (slipRef.current) slipRef.current.value = '' }}>×</button></span>}
            <Button icon={Plus} onClick={save} disabled={slipBusy}>Save line</Button>
            {kind === 'payment' && <label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" aria-label="Print the voucher" checked={printIt} onChange={(e) => setPrintIt(e.target.checked)} /> Print the Cash Payment Voucher</label>}
            {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}
          </div>
          <p className="mt-2 text-xs text-slate-500">Payment: <b>Dr {f.head.trim() || 'the head'}, Cr Cash</b>, booked to the outlet chosen, so it shows in that outlet’s expenses and MIS. Receipt: <b>Dr Cash, Cr {f.head.trim() || 'where it came from'}</b>.</p>
        </Card>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Opening cash" value={drcr(reg.opening)} note={niceDate(from)} />
        <Tile label="Receipts (cash in)" value={money(totalIn)} />
        <Tile label="Payments (cash out)" value={money(totalOut)} />
        <Tile label="Closing cash" value={drcr(reg.closing)} note={niceDate(to)} tone={reg.closing < 0 ? 'amber' : 'slate'} />
      </div>

      <Card title={`Cash expenses by outlet · ${monthName(month)}`} className="mb-5" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm" data-testid="ck-cash-outlets">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Outlet', 'Monthly fixed', 'Monthly variable', 'Total', 'Heads'].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-4 [&_td]:py-2.5 [&_td]:align-top">
              {byOutlet.map(([b, o]) => (
                <tr key={b}><td className="whitespace-nowrap font-medium text-slate-900">{branchName(b)}</td>
                  <td className="tabular-nums">{inr(o.fixed)}</td><td className="tabular-nums">{inr(o.variable)}</td><td className="font-semibold tabular-nums">{inr(o.total)}</td>
                  <td><div className="flex flex-wrap gap-1.5">{[...o.heads].map(([h, v]) => <span key={h} className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{h} {inr(v)}</span>)}</div></td></tr>
              ))}
              {!byOutlet.length && <tr><td colSpan={5} className="!py-6 text-center text-slate-500">No cash paid out in {monthName(month)}.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Monthly fixed: salary, bonus, rent, remuneration. Monthly variable: current (electricity) bill, water bill and everything else.</p>
      </Card>

      <Card title="Cash register" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm" data-testid="ck-cash-register">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Date', 'Particulars', 'Payments', 'Receipts', 'Balance', 'Outlet', 'Head', 'Remark', ''].map((h) => <th key={h} className={`px-3 py-2.5 font-semibold ${['Payments', 'Receipts', 'Balance'].includes(h) ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2">
              <tr className="bg-slate-50/60 font-medium"><td>{niceDate(from)}</td><td>Opening balance</td><td /><td /><td className="text-right tabular-nums">{drcr(reg.opening)}</td><td colSpan={4} /></tr>
              {lines.map((l) => (
                <tr key={l.id} data-testid="ck-cash-line">
                  <td className="whitespace-nowrap">{niceDate(l.date)}</td>
                  <td className="max-w-[22rem]">{l.particulars}{!l.own && <span className="ml-1.5 align-middle"><Badge tone="slate">from Tally</Badge></span>}</td>
                  <td className="text-right tabular-nums text-rose-700">{l.payment ? inr(l.payment) : ''}</td>
                  <td className="text-right tabular-nums text-emerald-700">{l.receipt ? inr(l.receipt) : ''}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{drcr(l.balance)}</td>
                  <td className="whitespace-nowrap">{branchName(l.branch)}</td>
                  <td>{l.head}{l.kind && l.payment ? <span className="block text-xs text-slate-400">{HEADS[l.kind].label} · {HEADS[l.kind].section === 'fixed' ? 'fixed' : 'variable'}</span> : ''}</td>
                  <td className="text-slate-500">{l.remark}</td>
                  <td className="whitespace-nowrap">{l.slip && <button aria-label="Open slip" title={`Slip: ${l.slip.name}`} className="mr-2 text-slate-400 hover:text-[#7a5232]" onClick={() => openReceipt(l.slip!)}><Paperclip size={15} /></button>}{l.payment > 0 && <button aria-label="Print voucher" title="Print Cash Payment Voucher" className="mr-2 text-slate-400 hover:text-[#7a5232]" onClick={() => printSavedVoucher(l.id, branchName(l.branch))}><Printer size={15} /></button>}{l.own && can('accounts', 'delete') && <button aria-label="Delete line" className="text-slate-400 hover:text-rose-600" onClick={() => { if (confirm(`Delete “${l.particulars}” (${inr(l.payment || l.receipt)})?`)) deleteManualVoucher(l.id) }}><Trash2 size={15} /></button>}</td>
                </tr>
              ))}
              {!lines.length && <tr><td colSpan={9} className="!py-6 text-center text-slate-500">No cash lines in {monthName(month)}{outlet ? ` for ${branchName(outlet)}` : ''}.</td></tr>}
              <tr className="border-t-2 border-slate-200 font-semibold"><td colSpan={2}>Closing balance</td><td className="text-right tabular-nums">{inr(totalOut)}</td><td className="text-right tabular-nums">{inr(totalIn)}</td><td className="text-right tabular-nums">{drcr(reg.closing)}</td><td colSpan={4} /></tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
