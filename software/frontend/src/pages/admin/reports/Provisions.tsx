import { useMemo, useState } from 'react'
import { CheckCircle2, Plus, Trash2, Wallet } from 'lucide-react'
import { ReportHeader, Tile, downloadCsv } from '../../../components/report'
import { Badge, Button, Card, Table, inputCls } from '../../../components/ui'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { monthName } from '../../../data/analytics'
import { BANK_LEDGER } from '../../../data/books'
import { niceDate } from '../../../data/entries'
import { BRANCHES, branchName, inr } from '../../../data/mock'
import { useCustomLedgers, useManualVouchers } from '../../../data/ledgerStore'
import { PAY_FROM_CASH, PROVISION_GROUPS, PROVISION_HEADS, deleteProvision, natureLabel, payProvision, provisionLedger, provisionNature, provisionsOf, saveProvision } from '../../../data/provisions'

// Provision entries, by hand: book this month's expense now (Dr expense, Cr Provision for …) and pay it later
// (Dr Provision, Cr bank or cash). Open provisions are what is still owed.

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) }
const r2 = (n: number) => Math.round(n * 100) / 100

export default function Provisions() {
  const { can } = useApp()
  const auth = useAuth()
  const by = auth.email ?? 'Demo user'
  const vouchers = useManualVouchers(), ledgers = useCustomLedgers()
  const canEdit = can('accounts', 'create') || can('accounts', 'edit')
  const all = useMemo(() => provisionsOf(vouchers), [vouchers])
  const [show, setShow] = useState<'open' | 'paid' | 'all'>('open')
  const list = all.filter((v) => show === 'all' || v.provision!.status === show)
  const open = all.filter((v) => v.provision!.status === 'open')
  const openT = r2(open.reduce((t, v) => t + v.amount, 0))
  const banks = [...new Set([...ledgers.filter((l) => l.group === 'bank' || l.group === 'bankOD').map((l) => l.name), ...(ledgers.some((l) => l.group === 'bank' || l.group === 'bankOD') ? [] : [BANK_LEDGER]), PAY_FROM_CASH])]
  // Other expense ledgers already in the books, after the usual heads of the three groups.
  const otherHeads = [...new Set(ledgers.filter((l) => (l.group === 'indirectExp' || l.group === 'directExp') && !PROVISION_HEADS.includes(l.name)).map((l) => l.name))].sort()

  const [f, setF] = useState({ month: today().slice(0, 7), branch: 'CK', head: '', amount: '', note: '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const save = () => {
    try {
      saveProvision({ date: monthEnd(f.month), branch: f.branch, head: f.head, amount: Number(f.amount), note: f.note, by })
      setMsg({ ok: true, text: `Provision saved: ${inr(Number(f.amount))} for ${f.head.trim()}, ${monthName(f.month)} (${branchName(f.branch)}). The expense is in ${monthName(f.month)}; pay it from the list when the money goes out.` })
      setF({ ...f, head: '', amount: '', note: '' }); setShow('open')
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) }
  }

  const [paying, setPaying] = useState<{ id: string; date: string; from: string; amount: string; ref: string } | null>(null)
  const pay = () => {
    if (!paying) return
    try {
      const v = all.find((x) => x.id === paying.id)!
      payProvision({ id: paying.id, date: paying.date, from: paying.from, amount: Number(paying.amount), ref: paying.ref, by })
      setMsg({ ok: true, text: `Paid ${inr(Number(paying.amount))} for ${v.provision!.head} from ${paying.from}. The provision is cleared; the expense stays in ${monthName(v.date.slice(0, 7))}.` })
      setPaying(null)
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) }
  }

  const byHead = useMemo(() => {
    const m = new Map<string, number>()
    for (const v of open) m.set(v.provision!.head, r2((m.get(v.provision!.head) ?? 0) + v.amount))
    return [...m].sort((a, b) => b[1] - a[1])
  }, [open])
  // Open provisions by group: direct (cost of goods sold), finance cost, indirect.
  const byNature = useMemo(() => PROVISION_GROUPS.map((g) => {
    const vs = open.filter((v) => provisionNature(v.provision!.head) === g.nature)
    return { ...g, amount: r2(vs.reduce((t, v) => t + v.amount, 0)), count: vs.length }
  }), [open])
  const csv = () => downloadCsv('PRISIM-Provisions.csv', [['Month end', 'Outlet', 'Group', 'Expense', 'Provision ledger', 'Amount', 'Status', 'Paid on', 'Note'],
    ...all.map((v) => [v.date, branchName(v.branch), natureLabel(provisionNature(v.provision!.head)), v.provision!.head, provisionLedger(v.provision!.head), v.amount, v.provision!.status, v.provision!.paidAt ?? '', v.narration])])
  const chip = (id: typeof show, label: string) => <button key={id} onClick={() => setShow(id)} className={`rounded-full px-3 py-1 text-xs font-medium ${show === id ? 'bg-[#18181b] text-white' : 'bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50'}`}>{label}</button>

  return (
    <div className="mx-auto max-w-7xl">
      <ReportHeader title="Provisions" period="Month-end provision entries, entered by hand: the expense in its own month, paid later" onCsv={csv} />

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Open provisions" value={inr(openT)} note={`${open.length} still to pay`} tone={open.length ? 'amber' : 'green'} />
        <Tile label="Paid" value={String(all.length - open.length)} note="cleared by a payment" />
        <Tile label="Biggest open" value={byHead[0] ? inr(byHead[0][1]) : '—'} note={byHead[0]?.[0] ?? 'none'} />
        <Tile label="Heads provided for" value={String(new Set(all.map((v) => v.provision!.head)).size)} />
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-3" data-testid="prov-groups">
        {byNature.map((g) => (
          <div key={g.nature} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs font-medium text-slate-500">{g.label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{inr(g.amount)}</p>
            <p className="text-xs text-slate-500">{g.count ? `${g.count} open` : 'none open'} · {g.heads.slice(0, 3).join(', ')}…</p>
          </div>
        ))}
      </div>

      {canEdit && (
        <Card title="New provision" className="mb-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1.4fr)_8rem_minmax(0,1.4fr)]">
            <label className="text-xs font-medium text-slate-600">For the month<input aria-label="Month" type="month" className={inputCls + ' mt-1'} value={f.month} onChange={(e) => e.target.value && setF({ ...f, month: e.target.value })} /></label>
            <label className="text-xs font-medium text-slate-600">Outlet<select aria-label="Outlet" className={inputCls + ' mt-1'} value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })}>{BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label className="text-xs font-medium text-slate-600">Expense
              <select aria-label="Expense" className={inputCls + ' mt-1'} value={f.head === '' || PROVISION_HEADS.includes(f.head) || otherHeads.includes(f.head) ? f.head : '__other'}
                onChange={(e) => setF({ ...f, head: e.target.value === '__other' ? ' ' : e.target.value })}>
                <option value="">Choose the expense…</option>
                {PROVISION_GROUPS.map((g) => <optgroup key={g.nature} label={g.label}>{g.heads.map((h) => <option key={h} value={h}>{h}</option>)}</optgroup>)}
                {otherHeads.length > 0 && <optgroup label="Other expense ledgers">{otherHeads.map((h) => <option key={h} value={h}>{h}</option>)}</optgroup>}
                <option value="__other">Another expense (type it)…</option>
              </select>
              {f.head !== '' && !PROVISION_HEADS.includes(f.head) && !otherHeads.includes(f.head) && (
                <input aria-label="Other expense" autoFocus className={inputCls + ' mt-1'} placeholder="Type the expense head" value={f.head.trimStart()} onChange={(e) => setF({ ...f, head: e.target.value || ' ' })} />)}
              {f.head.trim() && <span className="mt-1 block text-xs font-normal text-slate-500" data-testid="prov-nature">Goes under: <b>{natureLabel(provisionNature(f.head))}</b></span>}</label>
            <label className="text-xs font-medium text-slate-600">Amount ₹<input aria-label="Amount" type="number" min="0" step="0.01" className={inputCls + ' mt-1 text-right'} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
            <label className="text-xs font-medium text-slate-600">Note<input aria-label="Note" className={inputCls + ' mt-1'} placeholder="e.g. BESCOM bill not yet received" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button icon={Plus} onClick={save}>Save provision</Button>
            {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}
          </div>
          <p className="mt-2 text-xs text-slate-500">Journal dated {niceDate(monthEnd(f.month))}: <b>Dr {f.head.trim() || 'the expense'}</b>, <b>Cr {provisionLedger(f.head.trim() || '…')}</b>. When it is paid: <b>Dr {provisionLedger(f.head.trim() || '…')}</b>, <b>Cr the bank or cash</b>, so the expense is not counted twice.</p>
        </Card>
      )}

      <Card title="Provisions" pad={false} actions={<div className="flex gap-1.5">{chip('open', 'Open')}{chip('paid', 'Paid')}{chip('all', 'All')}</div>}>
        <Table head={['Month', 'Outlet', 'Expense', 'Group', 'Amount', 'Status', 'Note', '']}>
          {list.map((v) => (
            <tr key={v.id} data-testid="prov-row">
              <td className="whitespace-nowrap">{monthName(v.date.slice(0, 7))}</td>
              <td>{branchName(v.branch)}</td>
              <td className="font-medium text-slate-900">{v.provision!.head}<span className="block text-xs text-slate-400">{provisionLedger(v.provision!.head)}</span></td>
              <td className="text-xs text-slate-600">{natureLabel(provisionNature(v.provision!.head))}</td>
              <td className="font-semibold tabular-nums">{inr(v.amount)}</td>
              <td>{v.provision!.status === 'paid' ? <Badge tone="green">{`Paid ${v.provision!.paidAt ? niceDate(v.provision!.paidAt) : ''}`}</Badge> : <Badge tone="amber">Open</Badge>}</td>
              <td className="max-w-[18rem] whitespace-normal text-slate-500">{v.narration.replace(/^Provision for [^·]*(· )?/, '')}</td>
              <td className="whitespace-nowrap text-right">
                {v.provision!.status === 'open' && canEdit && <Button size="sm" icon={Wallet} onClick={() => { setPaying({ id: v.id, date: today(), from: banks[0], amount: String(v.amount), ref: '' }); setMsg(null) }}>Pay</Button>}
                {can('accounts', 'delete') && <button aria-label="Delete provision" className="ml-2 text-slate-400 hover:text-rose-600" onClick={() => { if (confirm(`Delete the provision of ${inr(v.amount)} for ${v.provision!.head}${v.provision!.paidBy ? ' and its payment' : ''}?`)) deleteProvision(v.id) }}><Trash2 size={15} /></button>}
              </td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={8} className="!py-6 text-center text-slate-500">{show === 'open' ? 'No open provisions.' : 'No provisions yet.'}</td></tr>}
        </Table>
      </Card>

      {paying && (() => {
        const v = all.find((x) => x.id === paying.id)!
        return (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-label="Pay provision">
            <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
              <p className="text-lg font-semibold">Pay: {v.provision!.head}</p>
              <p className="mb-3 text-sm text-slate-500">Provided {inr(v.amount)} for {monthName(v.date.slice(0, 7))}, {branchName(v.branch)}.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-600">Paid on<input aria-label="Paid on" type="date" className={inputCls + ' mt-1'} value={paying.date} onChange={(e) => setPaying({ ...paying, date: e.target.value })} /></label>
                <label className="text-xs font-medium text-slate-600">Amount ₹<input aria-label="Amount paid" type="number" min="0" step="0.01" className={inputCls + ' mt-1 text-right'} value={paying.amount} onChange={(e) => setPaying({ ...paying, amount: e.target.value })} /></label>
                <label className="text-xs font-medium text-slate-600 sm:col-span-2">Paid from<select aria-label="Paid from" className={inputCls + ' mt-1'} value={paying.from} onChange={(e) => setPaying({ ...paying, from: e.target.value })}>{banks.map((b) => <option key={b} value={b}>{b}</option>)}</select></label>
                <label className="text-xs font-medium text-slate-600 sm:col-span-2">UTR / cheque no. (optional)<input aria-label="Reference" className={inputCls + ' mt-1'} value={paying.ref} onChange={(e) => setPaying({ ...paying, ref: e.target.value })} /></label>
              </div>
              {Number(paying.amount) !== v.amount && Number(paying.amount) > 0 && <p className="mt-2 text-xs text-amber-700">Paying {inr(Number(paying.amount))} against {inr(v.amount)} provided: the difference of {inr(r2(v.amount - Number(paying.amount)))} stays in the provision ledger. Adjust it with a Journal if needed.</p>}
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setPaying(null)}>Cancel</Button>
                <Button icon={CheckCircle2} onClick={pay}>Save payment</Button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
