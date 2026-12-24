import { Fragment, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Badge, Button, Card, Field, Stat, inputCls } from '../../../components/ui'
import { downloadCsv } from '../../../components/report'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { BRANCHES, branchName, inr } from '../../../data/mock'
import { itemKey, useClosingCounts, usePostedBills } from '../../../data/inventory'
import { CK, stockAt, useStockMoves } from '../../../data/kitchen'
import { indiaDate } from '../../../data/posRules'
import { itemSales, usePos } from '../../../data/posStore'
import { itemCosts, materialUse, saveRecipe, useRecipes, type Recipe, type RecipeLine } from '../../../data/posRecipes'
import type { PosItemSale } from '../../../lib/api'
import { OpsHeader, selCls } from '../ops/shared'

// POS phase 5: food cost item by item, and the raw materials POS sales should have used.
// Rates are the latest purchase rates (Central Kitchen first, then the outlet's own bills).

const r2 = (n: number) => Math.round(n * 100) / 100
const qtyFmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 })
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)

export default function PosFoodCost() {
  const { can, outlet: myOutlet } = useApp()
  const auth = useAuth()
  const { config, version } = usePos()
  const recipes = useRecipes()
  const bills = usePostedBills()
  const moves = useStockMoves()
  const counts = useClosingCounts()
  const today = indiaDate(new Date())
  const [from, setFrom] = useState(today.slice(0, 8) + '01')
  const [to, setTo] = useState(today)
  const [outlet, setOutlet] = useState(myOutlet ?? '')
  const [sales, setSales] = useState<PosItemSale[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const canEdit = !myOutlet && (can('settings', 'edit') || can('indent', 'edit'))

  useEffect(() => {
    let live = true
    setError(null)
    itemSales(from, to, outlet || null).then((r) => { if (live) setSales(outlet ? r.filter((s) => s.branch === outlet) : r) }, (e) => { if (live) { setSales(null); setError('Item sales need internet. ' + (e instanceof Error ? e.message : String(e))) } })
    return () => { live = false }
  }, [from, to, outlet, version])

  // Latest purchase rate per raw material: the Central Kitchen's, else the outlet's own.
  const ckStock = useMemo(() => stockAt(CK, bills, moves, counts), [bills, moves, counts])
  const outStock = useMemo(() => (outlet ? stockAt(outlet, bills, moves, counts) : []), [outlet, bills, moves, counts])
  const rate = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of [...outStock, ...ckStock]) if (s.rate) m.set(s.key, s.rate)
    return (item: string, unit: string) => m.get(itemKey(item, unit)) ?? 0
  }, [ckStock, outStock])
  const materials = useMemo(() => [...new Set([...ckStock, ...outStock].map((s) => s.item).concat(recipes.flatMap((r) => r.lines.map((l) => l.item))))].sort(), [ckStock, outStock, recipes])

  // Every menu item is listed, sold or not, so recipes can be entered before the first sale.
  // Food cost is measured against sales without GST: when menu prices include GST, it is taken out first.
  const exGst = useMemo(() => {
    const div = config?.gstMode === 'included' && config.gstRate ? 1 + config.gstRate / 10_000 : 1
    return (sales ?? []).map((s) => ({ ...s, value: Math.round(s.value / div) }))
  }, [sales, config])
  const rows = useMemo(() => {
    const sold = itemCosts(exGst, recipes, rate)
    const menu = (config?.menu ?? []).filter((i) => !sold.some((s) => s.id === i.id)).map((i) => itemCosts([{ branch: '', channel: 'counter', id: i.id, name: i.name, qty: 0, value: 0 }], recipes, rate)[0])
    return [...sold, ...menu]
  }, [exGst, recipes, rate, config])
  const use = useMemo(() => materialUse(sales ?? [], recipes), [sales, recipes])
  const totalSales = r2(rows.reduce((s, r) => s + r.sales, 0)), totalCost = r2(rows.reduce((s, r) => s + r.cost, 0))
  const costed = rows.filter((r) => r.qty && r.hasRecipe)
  const costedSales = r2(costed.reduce((s, r) => s + r.sales, 0))

  const csv = () => downloadCsv(`PRISIM-POS-Food-Cost-${from}-to-${to}${outlet ? '-' + branchName(outlet) : ''}.csv`, [
    ['Item', 'Sold', 'Sales (without GST)', 'Cost per plate', 'Food cost', 'Food cost %', 'Recipe'],
    ...rows.map((r) => [r.name, r.qty, r.sales, r.plate, r.cost, r.pct ?? '', r.hasRecipe ? 'yes' : 'no']),
    [], ['Raw material', 'Unit', 'Should have used', 'Rate', 'Value'],
    ...use.map((u) => [u.item, u.unit, u.used, rate(u.item, u.unit), r2(u.used * rate(u.item, u.unit))]),
  ])

  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="POS Food Cost" after={<span className="text-xs text-slate-500">From POS bills and recipes</span>}>
        {!myOutlet && <select aria-label="Outlet" className={selCls} value={outlet} onChange={(e) => setOutlet(e.target.value)}><option value="">All outlets</option>{BRANCHES.filter((b) => b.id !== CK).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
        <Button variant="secondary" onClick={csv}>Download</Button>
      </OpsHeader>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="From"><input type="date" aria-label="From" className={inputCls} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" aria-label="To" className={inputCls} value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
      </div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="POS sales (without GST)" value={inr(totalSales)} hint="at menu prices, before bill discounts" />
        <Stat label="Food cost (from recipes)" value={inr(totalCost)} />
        <Stat label="Food cost %" value={costedSales ? `${r2((totalCost / costedSales) * 100)}%` : '—'} hint="of the items that have a recipe" />
        <Stat label="Items without a recipe" value={String(rows.filter((r) => r.qty && !r.hasRecipe).length)} hint="sold, but not costed yet" />
      </div>

      <Card title="Item by item" pad={false} className="mb-4">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm" data-testid="food-cost">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr>{['', 'Item', 'Sold', 'Sales', 'Cost per plate', 'Food cost', 'Food cost %', ''].map((h, i) => <th key={i} className={`px-3 py-2.5 font-medium ${i >= 2 && i <= 6 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id || r.name}>
                  <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setOpen(open === r.id ? null : r.id)} data-testid="food-cost-row">
                    <td className="pl-3 text-slate-400">{open === r.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                    <td className="py-2 font-medium text-slate-900">{r.name}</td>
                    <td className="px-3 text-right tabular-nums">{r.qty || '—'}</td>
                    <td className="px-3 text-right tabular-nums">{r.qty ? inr(r.sales) : '—'}</td>
                    <td className="px-3 text-right tabular-nums">{r.hasRecipe ? inr(r.plate) : '—'}</td>
                    <td className="px-3 text-right tabular-nums">{r.hasRecipe && r.qty ? inr(r.cost) : '—'}</td>
                    <td className={`px-3 text-right font-semibold tabular-nums ${r.pct == null ? '' : r.pct > 40 ? 'text-rose-700' : r.pct > 30 ? 'text-amber-700' : 'text-emerald-700'}`}>{r.pct == null ? '—' : `${r.pct}%`}</td>
                    <td className="px-3">{!r.hasRecipe ? <Badge tone="amber">no recipe</Badge> : r.missing.length ? <Badge tone="amber">{`no rate: ${r.missing.join(', ')}`}</Badge> : null}</td>
                  </tr>
                  {open === r.id && <tr className="bg-slate-50/60"><td /><td colSpan={7} className="py-3 pr-3"><RecipeEditor key={r.id} id={r.id} name={r.name} recipe={recipes.find((x) => x.id === r.id)} materials={materials} rate={rate} canEdit={canEdit} by={auth.email ?? 'demo'} /></td></tr>}
                </Fragment>
              ))}
              {!rows.length && <tr><td colSpan={8} className="py-6 text-center text-slate-500">No POS menu items yet. Add them on POS Setup.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card title="Raw materials the sales should have used" pad={false}>
          <table className="w-full text-sm" data-testid="material-use">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-2 text-left font-medium">Raw material</th><th className="px-3 text-right font-medium">Used</th><th className="px-3 text-right font-medium">Rate</th><th className="px-3 text-right font-medium">Value</th></tr></thead>
            <tbody>
              {use.map((u) => (
                <tr key={u.key} className="border-t border-slate-100" title={u.byItem.map((b) => `${b.name}: ${qtyFmt(b.qty)} ${u.unit}`).join('\n')}>
                  <td className="px-3 py-1.5">{u.item}</td><td className="px-3 text-right tabular-nums">{qtyFmt(u.used)} {u.unit}</td>
                  <td className="px-3 text-right tabular-nums">{rate(u.item, u.unit) ? inr(rate(u.item, u.unit)) : '—'}</td><td className="px-3 text-right tabular-nums">{inr(r2(u.used * rate(u.item, u.unit)))}</td>
                </tr>
              ))}
              {!use.length && <tr><td colSpan={4} className="px-3 py-5 text-center text-slate-500">Nothing yet: add recipes to the items sold.</td></tr>}
            </tbody>
          </table>
        </Card>
        {outlet ? <ExpectedStock outlet={outlet} recipes={recipes} stock={outStock} version={version} /> : (
          <Card title="Stock the outlet should have now"><p className="text-sm text-slate-500">Choose one outlet to compare its stock with what its POS sales used since its last closing count.</p></Card>
        )}
      </div>
    </div>
  )
}

/** One item's recipe: raw materials per plate. */
function RecipeEditor({ id, name, recipe, materials, rate, canEdit, by }: { id: string; name: string; recipe?: Recipe; materials: string[]; rate: (i: string, u: string) => number; canEdit: boolean; by: string }) {
  const [lines, setLines] = useState<(Omit<RecipeLine, 'qty'> & { qty: string })[]>(() => (recipe?.lines.length ? recipe.lines : [{ item: '', unit: 'kg', qty: 0 }]).map((l) => ({ ...l, qty: l.qty ? String(l.qty) : '' })))
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const set = (i: number, p: Partial<(typeof lines)[number]>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const plate = r2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * rate(l.item, l.unit), 0))
  const save = () => {
    if (lines.some((l) => l.item.trim() && !(Number(l.qty) > 0))) return setMsg({ ok: false, text: 'Enter the amount per plate for each raw material, such as 0.05.' })
    const ok = saveRecipe({ id, name, lines: lines.map((l) => ({ item: l.item, unit: l.unit, qty: Number(l.qty) })), updatedBy: by, updatedAt: new Date().toISOString() })
    setMsg(ok ? { ok: true, text: 'Recipe saved.' } : { ok: false, text: 'Could not save. Check your connection and try again.' })
  }
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Recipe: one plate of {name}</p>
      <datalist id={'rm-' + id}>{materials.map((m) => <option key={m} value={m} />)}</datalist>
      <fieldset disabled={!canEdit} className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,2fr)_6rem_6rem_6rem_auto] items-center gap-2 text-sm">
            <input aria-label="Raw material" list={'rm-' + id} className={inputCls} placeholder="Raw material (as on the bills)" value={l.item} onChange={(e) => set(i, { item: e.target.value })} />
            <input aria-label="Amount per plate" inputMode="decimal" className={inputCls + ' text-right'} placeholder="per plate" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} />
            <input aria-label="Unit" className={inputCls} placeholder="unit" value={l.unit} onChange={(e) => set(i, { unit: e.target.value })} />
            <span className="text-right text-xs tabular-nums text-slate-600">{rate(l.item, l.unit) ? inr(r2((Number(l.qty) || 0) * rate(l.item, l.unit))) : <span className="text-amber-700">no rate</span>}</span>
            <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove raw material" onClick={() => setLines(lines.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => setLines([...lines, { item: '', unit: 'kg', qty: '' }])}>Add raw material</Button>
          {canEdit && <Button size="sm" onClick={save}>Save recipe</Button>}
          <span className="text-sm">Cost per plate <b className="tabular-nums">{inr(plate)}</b></span>
          {msg && <span role="status" className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</span>}
        </div>
        <p className="text-xs text-slate-500">Use the same name and unit as on the purchase bills, so the latest rate is found. {canEdit ? '' : 'Only the Central Kitchen admin or kitchen can change recipes.'}</p>
      </fieldset>
    </div>
  )
}

/** Stock an outlet should have now: its last closing count + goods received since, less what its POS sales used since. */
function ExpectedStock({ outlet, recipes, stock, version }: { outlet: string; recipes: Recipe[]; stock: ReturnType<typeof stockAt>; version: number }) {
  const today = indiaDate(new Date())
  const countedOn = stock.find((s) => s.countedOn)?.countedOn ?? null
  const [sales, setSales] = useState<PosItemSale[] | null>(null)
  useEffect(() => {
    let live = true
    if (!countedOn) { setSales(null); return }
    itemSales(addDays(countedOn, 1), today, outlet).then((r) => { if (live) setSales(r.filter((s) => s.branch === outlet)) }, () => { if (live) setSales(null) })
    return () => { live = false }
  }, [outlet, countedOn, today, version])
  const used = useMemo(() => new Map(materialUse(sales ?? [], recipes).map((u) => [u.key, u])), [sales, recipes])
  const keys = [...new Set([...stock.map((s) => s.key), ...used.keys()])]
  return (
    <Card title={`Stock ${branchName(outlet)} should have now`} pad={false}>
      {!countedOn ? <p className="p-4 text-sm text-slate-500">No closing count yet at {branchName(outlet)}. After the first count (Inventory → Closing Stock), this shows what should be left after POS sales.</p> : (
        <table className="w-full text-sm" data-testid="expected-stock">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-2 text-left font-medium">Raw material</th><th className="px-3 text-right font-medium">Count + received</th><th className="px-3 text-right font-medium">POS used</th><th className="px-3 text-right font-medium">Should have</th></tr></thead>
          <tbody>
            {keys.map((k) => {
              const s = stock.find((x) => x.key === k), u = used.get(k)
              const left = Math.round(((s?.onHand ?? 0) - (u?.used ?? 0)) * 1000) / 1000
              const unit = s?.unit ?? u?.unit ?? ''
              return (
                <tr key={k} className="border-t border-slate-100">
                  <td className="px-3 py-1.5">{s?.item ?? u?.item}</td>
                  <td className="px-3 text-right tabular-nums">{qtyFmt(s?.onHand ?? 0)} {unit}</td>
                  <td className="px-3 text-right tabular-nums">{u ? `${qtyFmt(u.used)} ${unit}` : '—'}</td>
                  <td className={`px-3 text-right font-semibold tabular-nums ${left < 0 ? 'text-rose-700' : ''}`}>{qtyFmt(left)} {unit}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {countedOn && <p className="px-3 py-2 text-xs text-slate-500">Counted on {countedOn}; POS sales from the next day to today. A minus figure means more was sold than the stock allows: check the recipe, the count or goods not entered.</p>}
    </Card>
  )
}
