import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Ban, CheckCircle2, FileCheck2, PackageCheck, Plus, Send, ShoppingCart, Trash2, Undo2 } from 'lucide-react'
import { Badge, Button, Card, EmptyState, Field, PageHeader, inputCls } from '../../components/ui'
import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'
import { BRANCHES, OWN_OUTLET, branchName, inr, type Bill } from '../../data/mock'
import { niceDate } from '../../data/entries'
import { useCustomLedgers } from '../../data/ledgerStore'
import { useClosingCounts, usePostedBills, rawMaterials } from '../../data/inventory'
import { useIndents } from '../../data/kitchen'
import { nextBillId, saveBill } from '../../data/billStore'
import { useSetting } from '../../data/controlData'
import {
  APPROVER_WORDS, STATUS_WORDS, approverFor, deletePurchaseOrder, mayApprove, nextPoId, poItemCost, poTotal, savePurchaseOrder, step,
  usePurchaseOrders, type PoStatus, type PurchaseOrder,
} from '../../data/purchaseOrders'

const today = () => new Date().toLocaleDateString('en-CA')
const TONE: Record<PoStatus, 'slate' | 'amber' | 'green' | 'violet' | 'red'> = {
  draft: 'slate', pending: 'amber', approved: 'green', sent: 'violet', received: 'violet', billed: 'green', cancelled: 'red',
}
export const PoBadge = ({ s }: { s: PoStatus }) => <Badge tone={TONE[s]}>{STATUS_WORDS[s]}</Badge>

// Purchase orders, saved in the database. Approval limits come from Control Panel → Purchases & Vendors.
export default function PurchaseOrders() {
  const { can, role } = useApp()
  const auth = useAuth()
  const by = auth.email ?? 'Demo user'
  const pos = usePurchaseOrders()
  const rules = useSetting('purchase-rules').rules
  const ledgers = useCustomLedgers()
  const items = rawMaterials(usePostedBills(), useClosingCounts())
  const indents = useIndents().filter((i) => i.status === 'open' || i.status === 'part')
  const [selId, setSelId] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const sorted = [...pos].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  const sel = pos.find((p) => p.id === selId) ?? sorted[0]
  const vendors = ledgers.filter((l) => l.group === 'creditors').map((l) => l.name).sort()

  const save = (p: PurchaseOrder, text?: string) => {
    const ok = savePurchaseOrder(p)
    if (!ok) setMsg({ ok: false, text: 'Could not save. Check your connection and try again.' })
    else if (text) setMsg({ ok: true, text })
    return ok
  }
  const newPO = () => {
    const id = nextPoId()
    const po: PurchaseOrder = {
      id, branch: OWN_OUTLET ?? 'CK', date: today(), vendor: '', indent: '', basket: 0, status: 'draft',
      lines: [{ item: '', qty: 1, unit: 'kg', rate: 0 }], history: [{ status: 'draft', by, at: new Date().toISOString() }],
      createdBy: by, createdAt: new Date().toISOString(),
    }
    if (save(po)) { setSelId(id); setMsg(null) }
  }

  const header = (
    <PageHeader
      title="Purchase Orders"
      subtitle="Raised when storage can't fill an indent. Approved by amount (limits set in the Control Panel), sent, received, then billed"
      actions={<Button icon={Plus} disabled={!can('purchase', 'create')} onClick={newPO}>New PO</Button>}
    />
  )
  const note = msg && <p className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`} role="status">{msg.text}</p>

  if (!sel) {
    return (
      <>
        {header}{note}
        <Card><EmptyState icon={ShoppingCart} title="No purchase orders yet" text="Orders to vendors appear here, raised with “New PO”, usually for an indent the kitchen can't fill from stock." /></Card>
      </>
    )
  }

  const total = poTotal(sel)
  const needs = approverFor(total, rules)
  const canApproveIt = mayApprove(role, total, rules)
  // A draft can be changed by anyone who may edit POs, or by the person who raised it.
  const editable = sel.status === 'draft' && (can('purchase', 'edit') || (can('purchase', 'create') && sel.createdBy === by))
  const patch = (p: Partial<PurchaseOrder>) => save({ ...sel, ...p })
  const setLine = (i: number, p: Partial<PurchaseOrder['lines'][number]>) => patch({ lines: sel.lines.map((x, j) => (j === i ? { ...x, ...p } : x)) })

  const submit = () => {
    if (!sel.vendor.trim()) return setMsg({ ok: false, text: 'Pick the vendor first.' })
    if (!sel.lines.some((l) => l.item.trim() && l.qty > 0)) return setMsg({ ok: false, text: 'Add at least one item with a quantity.' })
    if (sel.lines.some((l) => l.item.trim() && !(l.rate > 0))) return setMsg({ ok: false, text: 'Every item needs a rate.' })
    if (rules.requireIndent && !sel.indent) return setMsg({ ok: false, text: 'Link this PO to an indent first (the Control Panel rule says every PO needs one).' })
    const clean = { ...sel, lines: sel.lines.filter((l) => l.item.trim()) }
    save(step(clean, 'pending', by), `${sel.id} sent for approval by ${APPROVER_WORDS[needs]}.`)
  }
  const makeBill = () => {
    const id = nextBillId()
    const bill: Bill = {
      id, vendor: sel.vendor, branch: sel.branch, uploadedBy: by, uploadedAt: new Date().toISOString(), date: today(),
      status: 'extracted', confidence: 0, type: 'credit', script: 'manual', po: sel.id,
      lines: [
        ...sel.lines.map((l) => ({ item: l.item, qty: l.qty, unit: l.unit, rate: l.rate, gst: 0, ledger: '' })),
        ...(sel.basket > 0 ? [{ item: 'Basket expense', desc: 'Transport, loading', qty: 1, unit: 'nos', rate: sel.basket, gst: 0, ledger: '' }] : []),
      ],
      readNote: `Made from ${sel.id}. Check it against the vendor's bill (GST, rates, quantities), then post.`,
    }
    if (!saveBill(bill)) return setMsg({ ok: false, text: 'Could not make the bill. Check your connection and try again.' })
    save({ ...step(sel, 'billed', by), billId: id }, `Bill ${id} made in the OCR Bill Inbox. Check it against the vendor's bill and post it.`)
  }

  const indentLabel = (id: string) => { const i = indents.find((x) => x.id === id); return i ? `${i.id} · ${branchName(i.branch)} · ${niceDate(i.date)}` : id }
  const editor = can('purchase', 'create') || can('purchase', 'edit')

  return (
    <>
      {header}{note}
      <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
        <Card pad={false}>
          <ul className="divide-y divide-slate-100">
            {sorted.map((p) => (
              <li key={p.id}>
                <button onClick={() => { setSelId(p.id); setMsg(null) }} className={`w-full px-4 py-3 text-left ${p.id === sel.id ? 'bg-brand-50' : 'hover:bg-slate-50'}`}>
                  <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{p.id}</span><PoBadge s={p.status} /></div>
                  <p className="text-sm text-slate-600">{p.vendor || 'Vendor not picked'} · {inr(poTotal(p))}</p>
                  <p className="text-xs text-slate-400">{niceDate(p.date)} · {branchName(p.branch)}{p.indent ? ` · indent ${p.indent}` : ''}</p>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={`${sel.id} · ${branchName(sel.branch)}`} actions={<PoBadge s={sel.status} />}>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Field label="Vendor">
              <input className={inputCls} list="po-vendors" aria-label="Vendor" value={sel.vendor} disabled={!editable} placeholder="Vendor name" onChange={(e) => patch({ vendor: e.target.value })} />
              <datalist id="po-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
            </Field>
            <Field label="Linked indent">
              <select className={inputCls} aria-label="Linked indent" value={sel.indent} disabled={!editable} onChange={(e) => patch({ indent: e.target.value })}>
                <option value="">{rules.requireIndent ? 'Pick the indent…' : 'None'}</option>
                {sel.indent && !indents.some((i) => i.id === sel.indent) && <option value={sel.indent}>{sel.indent}</option>}
                {indents.map((i) => <option key={i.id} value={i.id}>{indentLabel(i.id)}</option>)}
              </select>
            </Field>
            {!OWN_OUTLET ? (
              <Field label="For">
                <select className={inputCls} aria-label="PO for" value={sel.branch} disabled={!editable} onChange={(e) => patch({ branch: e.target.value })}>
                  {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
            ) : <Field label="For"><input className={inputCls} disabled value={branchName(sel.branch)} /></Field>}
          </div>

          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">Item</th><th>Qty</th><th>Unit</th><th>Rate</th><th className="text-right">Amount</th><th /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {sel.lines.map((l, i) => (
                <tr key={i}>
                  <td className="py-2 pr-2">{editable ? <input className={inputCls + ' !py-1'} list="po-items" aria-label="Item" placeholder="Item" value={l.item}
                    onChange={(e) => { const m = items.find((x) => x.item === e.target.value); setLine(i, { item: e.target.value, ...(m ? { unit: m.unit } : {}) }) }} /> : l.item}</td>
                  <td className="pr-2">{editable ? <input type="number" min="0" step="0.001" aria-label="Quantity" className={inputCls + ' !w-20 !py-1'} value={l.qty} onChange={(e) => setLine(i, { qty: +e.target.value })} /> : l.qty}</td>
                  <td className="pr-2">{editable ? <input aria-label="Unit" className={inputCls + ' !w-16 !py-1'} value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} /> : l.unit}</td>
                  <td className="pr-2">{editable ? <input type="number" min="0" step="0.01" aria-label="Rate" className={inputCls + ' !w-24 !py-1'} value={l.rate} onChange={(e) => setLine(i, { rate: +e.target.value })} /> : inr(l.rate)}</td>
                  <td className="text-right tabular-nums">{inr(l.qty * l.rate)}</td>
                  <td className="pl-2">{editable && sel.lines.length > 1 && <button aria-label="Remove item" className="text-slate-400 hover:text-rose-600" onClick={() => patch({ lines: sel.lines.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <datalist id="po-items">{items.map((x) => <option key={x.item + x.unit} value={x.item}>{x.unit}</option>)}</datalist>
          {editable && <button className="mt-2 text-xs font-medium text-brand-600" onClick={() => patch({ lines: [...sel.lines, { item: '', qty: 1, unit: 'kg', rate: 0 }] })}>+ Add item</button>}

          <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-4">
            <dl className="grid grid-cols-2 items-center gap-x-6 gap-y-1.5 text-sm">
              <dt className="text-slate-500">Vendor item cost</dt><dd className="text-right tabular-nums">{inr(poItemCost(sel))}</dd>
              <dt className="text-slate-500">Basket expense <span className="text-xs">(transport, loading)</span></dt>
              <dd className="text-right">
                {editable ? (
                  <span className="inline-flex items-center gap-1">
                    <input type="number" min="0" aria-label="Basket expense" className={inputCls + ' !w-24 !py-1 text-right'} value={sel.basket} onChange={(e) => patch({ basket: +e.target.value })} />
                    <button className="whitespace-nowrap text-xs text-brand-600" title={`Default ${rules.basketPct}% of item cost`} onClick={() => patch({ basket: Math.round(poItemCost(sel) * rules.basketPct) / 100 })}>{rules.basketPct}%</button>
                  </span>
                ) : <span className="tabular-nums">{inr(sel.basket)}</span>}
              </dd>
              <dt className="font-semibold">PO total</dt><dd className="text-right font-semibold tabular-nums" data-testid="po-total">{inr(total)}</dd>
              <dt className="text-slate-500">Approved by</dt><dd className="text-right text-xs text-slate-600" data-testid="po-needs">{APPROVER_WORDS[needs]}</dd>
            </dl>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {sel.status === 'draft' && editor && <>
                <Button variant="ghost" icon={Trash2} onClick={() => { if (confirm(`Delete draft ${sel.id}?`) && deletePurchaseOrder(sel.id)) { setSelId(''); setMsg({ ok: true, text: `${sel.id} deleted.` }) } }}>Delete draft</Button>
                <Button icon={Send} onClick={submit}>Send for approval</Button>
              </>}
              {sel.status === 'pending' && <>
                {editor && <Button variant="ghost" icon={Undo2} onClick={() => save(step(sel, 'draft', by), `${sel.id} is back in draft.`)}>Back to draft</Button>}
                {canApproveIt
                  ? <Button icon={CheckCircle2} onClick={() => save(step(sel, 'approved', by), `${sel.id} approved.`)}>Approve</Button>
                  : <span className="text-sm text-amber-700">Waiting for {APPROVER_WORDS[needs]}</span>}
              </>}
              {sel.status === 'approved' && <>
                {canApproveIt && <Button variant="ghost" icon={Undo2} onClick={() => save(step(sel, 'draft', by), `${sel.id} reopened as a draft.`)}>Reopen</Button>}
                {editor && <Button icon={Send} onClick={() => save(step(sel, 'sent', by), `${sel.id} marked as sent to ${sel.vendor}.`)}>Send to vendor</Button>}
              </>}
              {sel.status === 'sent' && editor && <Button icon={PackageCheck} onClick={() => save(step(sel, 'received', by), `Goods for ${sel.id} received.`)}>Mark goods received</Button>}
              {sel.status === 'received' && (can('ocr', 'create') || can('accounts', 'create')) && <Button icon={FileCheck2} onClick={makeBill}>Make bill</Button>}
              {['draft', 'pending', 'approved', 'sent'].includes(sel.status) && editor && sel.status !== 'draft' && (
                <Button variant="ghost" icon={Ban} onClick={() => { if (confirm(`Cancel ${sel.id}?`)) save(step(sel, 'cancelled', by), `${sel.id} cancelled.`) }}>Cancel PO</Button>
              )}
              {sel.status === 'billed' && sel.billId && <Link className="text-sm font-medium text-[#7a2228] hover:underline" to={`/admin/accounting/bills?id=${sel.billId}`}>Open bill {sel.billId} →</Link>}
            </div>
          </div>

          <div className="mt-4 border-t border-slate-100 pt-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">History</p>
            <ul className="space-y-0.5 text-xs text-slate-600" data-testid="po-history">
              {[...sel.history].reverse().map((h, i) => <li key={i}>{STATUS_WORDS[h.status]} · {h.by} · {new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</li>)}
            </ul>
          </div>
        </Card>
      </div>
    </>
  )
}
