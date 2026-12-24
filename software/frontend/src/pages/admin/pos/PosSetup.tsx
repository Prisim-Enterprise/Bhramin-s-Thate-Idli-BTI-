import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, Plus, Trash2, UtensilsCrossed } from 'lucide-react'
import { Badge, Button, Card, EmptyState, Field, Tabs, Toggle, inputCls } from '../../../components/ui'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { companyDefaults, useCompany } from '../../../data/company'
import { fmtDateTime } from '../../../data/entries'
import { ALL_BRANCHES } from '../../../data/mock'
import { blankConfig, blankOutlet, indiaDate, missingSetup, toPaise, type PosConfig, type PosItem, type PosOutlet } from '../../../data/posRules'
import { refreshConfig, saveConfig, usePos } from '../../../data/posStore'
import { API_ON } from '../../../lib/api'
import { OpsHeader } from '../ops/shared'

const hotelOutlets = () => ALL_BRANCHES.filter((b) => b.id !== 'CK') // read while drawing: the hotel's outlets
const money = (paise: number) => String(paise / 100)

// Prices and the GST rate stay as typed until they're saved, so half-typed numbers aren't changed.
type DraftItem = Omit<PosItem, 'price' | 'container' | 'appPrice' | 'outlets'> & { price: string; container: string; appPrice: string; outlets: Record<string, { price: string; off: boolean }> }
type Draft = Omit<PosConfig, 'menu' | 'gstRate' | 'maxDiscount'> & { gstRate: string; maxDiscount: string; menu: DraftItem[] }

const toDraft = (c: PosConfig): Draft => ({
  ...c,
  gstRate: c.gstRate ? String(c.gstRate / 100) : '',
  maxDiscount: c.maxDiscount ? String(c.maxDiscount / 100) : '',
  menu: c.menu.map((i) => ({
    ...i, price: money(i.price), container: i.container ? money(i.container) : '', appPrice: i.appPrice ? money(i.appPrice) : '',
    outlets: Object.fromEntries(Object.entries(i.outlets).map(([b, o]) => [b, { price: o.price === undefined ? '' : money(o.price), off: !!o.off }])),
  })),
})

/** The settings to save, or what's wrong as text. */
function fromDraft(d: Draft): PosConfig | string {
  const gstRate = toPaise(d.gstRate) // "5" -> 500, same shape as rupees to paise
  if (!gstRate) return 'Enter the GST rate as a number, such as 5.'
  const maxDiscount = d.maxDiscount.trim() ? toPaise(d.maxDiscount) : 0 // "10" -> 1000 (hundredths of a percent)
  if (maxDiscount === null || maxDiscount > 10_000) return 'Enter the largest discount as a percentage up to 100, such as 10, or leave it empty for no discounts.'
  const menu: PosItem[] = []
  for (const i of d.menu) {
    const name = i.name.trim() || 'the item with no name'
    const price = toPaise(i.price)
    if (!price) return `Enter a price for ${name}, such as 50 or 52.50.`
    const container = i.container.trim() ? toPaise(i.container) : 0
    if (container === null) return `Enter the parcel charge for ${name} in rupees, such as 5, or leave it empty.`
    const appPrice = i.appPrice.trim() ? toPaise(i.appPrice) : 0
    if (appPrice === null) return `Enter the app price for ${name} in rupees, such as 60, or leave it empty.`
    const outlets: PosItem['outlets'] = {}
    for (const [b, o] of Object.entries(i.outlets)) {
      const own = o.price.trim() ? toPaise(o.price) : undefined
      if (own === null || own === 0) return `Check the outlet prices for ${name}.`
      if (own !== undefined || o.off) outlets[b] = { ...(own !== undefined && { price: own }), ...(o.off && { off: true }) }
    }
    const { container: _typed, appPrice: _app, ...rest } = i
    menu.push({ ...rest, price, ...(container ? { container } : {}), ...(appPrice ? { appPrice } : {}), outlets })
  }
  return { ...d, gstRate, maxDiscount, menu }
}

export default function PosSetup() {
  const { can } = useApp()
  const auth = useAuth()
  const company = useCompany()
  const { config, at, by, loaded } = usePos()
  const [draft, setDraft] = useState<{ value: Draft; from: string | null } | null>(null) // from = the version being edited
  const [dirty, setDirty] = useState(false)
  const [tab, setTab] = useState<'menu' | 'outlets' | 'bill'>('menu')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const canEdit = can('settings', 'edit')

  useEffect(() => { refreshConfig().catch((e) => setNote({ ok: false, text: 'Could not load the POS setup: ' + (e instanceof Error ? e.message : String(e)) })) }, [])

  // Follow the saved settings until something is changed here. Never edit a copy the server hasn't confirmed.
  useEffect(() => {
    if (!loaded || dirty) return
    const start = config ?? { ...blankConfig(), business: company?.name ?? companyDefaults(indiaDate(new Date())).name, gstin: company?.gstin ?? companyDefaults(indiaDate(new Date())).gstin }
    setDraft({ value: toDraft(start), from: at })
  }, [loaded, config, at, dirty, company])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (!draft) return <div className="mx-auto max-w-7xl"><OpsHeader title="POS Setup" /><Card>{note?.text ?? 'Loading… Setup needs internet.'}</Card></div>

  const d = draft.value
  const edit = (p: Partial<Draft>) => { setDraft({ ...draft, value: { ...d, ...p } }); setDirty(true); setNote(null) }
  const editOutlet = (b: string, p: Partial<PosOutlet>) => edit({ outlets: { ...d.outlets, [b]: { ...(d.outlets[b] ?? blankOutlet()), ...p } } })

  const save = async () => {
    const next = fromDraft(d)
    if (typeof next === 'string') return setNote({ ok: false, text: next })
    setBusy(true)
    try {
      await saveConfig(next, draft.from, auth.email ?? 'demo')
      setDirty(false)
      setNote({ ok: true, text: API_ON ? 'Saved. Devices that are online update within 5 minutes; offline devices update when they’re back online.' : 'Saved in this browser (demo).' })
    } catch (e) {
      setNote({ ok: false, text: 'Not saved. ' + (e instanceof Error ? e.message : String(e)) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="POS Setup" after={at && <span className="text-xs text-slate-500">Last saved {fmtDateTime(at)}{by && ` by ${by}`}</span>}>
        <Link to="/admin/pos" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Open POS Billing</Link>
        {dirty && <Button variant="ghost" disabled={busy} onClick={() => { setDirty(false); setNote(null) }}>Discard changes</Button>}
        <Button disabled={!canEdit || !dirty || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
      </OpsHeader>
      {note && <p role="status" className={`mb-3 rounded-lg px-3 py-2 text-sm ${note.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{note.text}</p>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'menu', label: 'Menu', count: d.menu.length }, { id: 'outlets', label: 'Outlets' }, { id: 'bill', label: 'GST & receipt' }]} />
      <fieldset disabled={!canEdit || busy}>
        {tab === 'menu' && <MenuEditor menu={d.menu} onChange={(menu) => edit({ menu })} />}

        {tab === 'outlets' && (
          <div className="grid gap-4 md:grid-cols-2">
            {hotelOutlets().map((b) => {
              const o = d.outlets[b.id] ?? blankOutlet()
              // From the last save: what still stops this outlet from billing.
              const missing = missingSetup(config, b.id)
              return (
                <Card key={b.id} title={b.name} actions={o.own ? <Badge tone={missing.length || dirty ? 'amber' : 'green'}>{dirty ? 'not saved' : missing.length ? 'not ready' : 'ready'}</Badge> : <Badge>off</Badge>}>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3 text-sm"><span>Bill with our POS</span><Toggle label={`Our POS at ${b.name}`} checked={o.own} onChange={() => editOutlet(b.id, { own: !o.own })} /></div>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span>Also uses Petpooja<span className="block text-xs text-slate-500">Not connected yet: this only adds a note that Petpooja bills are missing from Sales.</span></span>
                      <Toggle label={`Petpooja at ${b.name}`} checked={o.petpooja} onChange={() => editOutlet(b.id, { petpooja: !o.petpooja })} />
                    </div>
                    <Field label="Address on the bill"><input className={inputCls} maxLength={200} value={o.address} onChange={(e) => editOutlet(b.id, { address: e.target.value })} /></Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Phone"><input className={inputCls} maxLength={20} value={o.phone} onChange={(e) => editOutlet(b.id, { phone: e.target.value })} /></Field>
                      <Field label="FSSAI licence number"><input className={inputCls} maxLength={14} value={o.fssai} onChange={(e) => editOutlet(b.id, { fssai: e.target.value })} /></Field>
                    </div>
                    {o.own && !dirty && missing.length > 0 && <p className="text-xs text-amber-800">Still needed: {missing.join(', ')}.</p>}
                  </div>
                </Card>
              )
            })}
          </div>
        )}

        {tab === 'bill' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="GST">
              <div className="space-y-4">
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">No outlet can bill until you choose whether menu prices include GST. Check with your accountant first. The GST rate applies to every item. Changes affect new bills only.</p>
                <div className="space-y-2 text-sm">
                  <label className="flex gap-2"><input type="radio" name="gst" checked={d.gstMode === 'included'} onChange={() => edit({ gstMode: 'included' })} /> Menu prices include GST (the customer pays the menu price)</label>
                  <label className="flex gap-2"><input type="radio" name="gst" checked={d.gstMode === 'added'} onChange={() => edit({ gstMode: 'added' })} /> GST is added to menu prices</label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="GST rate % (CGST + SGST)"><input inputMode="decimal" className={inputCls} value={d.gstRate} onChange={(e) => edit({ gstRate: e.target.value })} /></Field>
                  <Field label="SAC code (optional)"><input className={inputCls} maxLength={8} value={d.sac} onChange={(e) => edit({ sac: e.target.value })} /></Field>
                </div>
                {!!toPaise(d.gstRate) && <p className="text-sm text-slate-600">On the bill: CGST {toPaise(d.gstRate)! / 200}% + SGST {toPaise(d.gstRate)! / 200}%</p>}
                <div className="flex items-center justify-between text-sm"><span>Round the bill to whole rupees (50p or less down, above 50p up)</span><Toggle label="Round off" checked={d.roundOff} onChange={() => edit({ roundOff: !d.roundOff })} /></div>
              </div>
            </Card>
            <Card title="Discounts">
              <div className="space-y-3">
                <Field label="Largest discount a cashier can give, % of the food (empty = no discounts)"><input aria-label="Largest discount" inputMode="decimal" className={inputCls} value={d.maxDiscount} onChange={(e) => edit({ maxDiscount: e.target.value })} placeholder="e.g. 10" /></Field>
                <p className="text-xs text-slate-500">The cashier types a % or ₹ amount and a reason; it prints on the bill. GST is worked out after the discount. In the books it is posted to <b>Discount Allowed</b>.</p>
              </div>
            </Card>
            <Card title="Receipt">
              <div className="space-y-3">
                <Field label="Registered business name"><input className={inputCls} maxLength={80} value={d.business} onChange={(e) => edit({ business: e.target.value })} /></Field>
                <Field label="GSTIN"><input className={inputCls} maxLength={15} value={d.gstin} onChange={(e) => edit({ gstin: e.target.value.toUpperCase() })} /></Field>
                <Field label="Message at the bottom"><input className={inputCls} maxLength={120} value={d.footer} onChange={(e) => edit({ footer: e.target.value })} /></Field>
                <Field label="Receipt paper width">
                  <select className={inputCls} value={d.paper} onChange={(e) => edit({ paper: e.target.value === '58' ? 58 : 80 })}><option value={80}>80 mm</option><option value={58}>58 mm</option></select>
                </Field>
                <div className="flex items-center justify-between text-sm"><span>Also print a kitchen slip (token and items)</span><Toggle label="Kitchen slip" checked={d.kitchenSlip} onChange={() => edit({ kitchenSlip: !d.kitchenSlip })} /></div>
              </div>
            </Card>
          </div>
        )}
      </fieldset>
    </div>
  )
}

function MenuEditor({ menu, onChange }: { menu: DraftItem[]; onChange: (m: DraftItem[]) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const patch = (id: string, p: Partial<DraftItem>) => onChange(menu.map((i) => (i.id === id ? { ...i, ...p } : i)))
  const add = () => onChange([...menu, { id: crypto.randomUUID(), name: '', category: menu[menu.length - 1]?.category ?? '', price: '', container: '', appPrice: '', active: true, outlets: {} }])
  const cols = 'grid grid-cols-2 items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_110px_110px_auto_auto_auto]'

  return (
    <Card title="Menu items" pad={false} actions={<Button size="sm" icon={Plus} onClick={add}>Add item</Button>}>
      <datalist id="pos-categories">{[...new Set(menu.map((i) => i.category).filter(Boolean))].map((c) => <option key={c} value={c} />)}</datalist>
      {menu.length ? (<>
        <div className={cols + ' hidden border-b border-slate-100 px-3 py-2 text-xs font-medium text-slate-500 sm:grid'} aria-hidden="true">
          <span>Item</span><span>Category</span><span className="text-right">Price ₹</span><span className="text-right" title="Container / parcel charge per piece, added on takeaway bills">Parcel ₹ (takeaway)</span><span>On sale</span><span /><span />
        </div>
        <ul className="divide-y divide-slate-100">
          {menu.map((i) => {
            const own = Object.values(i.outlets).filter((o) => o.off || o.price.trim()).length + (i.appPrice.trim() ? 1 : 0)
            return (
              <li key={i.id} className="p-3">
                <div className={cols}>
                  <input aria-label="Item name" placeholder="Item name" maxLength={80} className={inputCls} value={i.name} onChange={(e) => patch(i.id, { name: e.target.value })} />
                  <input aria-label={`Category of ${i.name}`} placeholder="Category" maxLength={40} list="pos-categories" className={inputCls} value={i.category} onChange={(e) => patch(i.id, { category: e.target.value })} />
                  <input aria-label={`Price of ${i.name}`} placeholder="Price ₹" inputMode="decimal" className={inputCls + ' text-right'} value={i.price} onChange={(e) => patch(i.id, { price: e.target.value })} />
                  <input aria-label={`Parcel charge of ${i.name}`} title="Container / parcel charge per piece, added on takeaway bills, with GST like the item" placeholder="Parcel ₹" inputMode="decimal" className={inputCls + ' text-right'} value={i.container} onChange={(e) => patch(i.id, { container: e.target.value })} />
                  <span className="flex items-center gap-2 text-xs text-slate-600"><Toggle label={`Sell ${i.name}`} checked={i.active} onChange={() => patch(i.id, { active: !i.active })} /> On sale</span>
                  <Button size="sm" variant="ghost" icon={open === i.id ? ChevronDown : ChevronRight} aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}>Outlets{own ? ` (${own})` : ''}</Button>
                  <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Remove ${i.name || 'item'}`} onClick={() => onChange(menu.filter((x) => x.id !== i.id))} />
                </div>
                {open === i.id && (
                  <div className="mt-3 grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3">
                      <span className="min-w-0 flex-1">Price on Swiggy / Zomato / Rapido orders<span className="block text-xs text-slate-500">Empty: the same as at the counter.</span></span>
                      <span className="w-24"><input aria-label={`App price of ${i.name}`} placeholder={i.price || 'Price'} inputMode="decimal" className={inputCls + ' text-right'} value={i.appPrice} onChange={(e) => patch(i.id, { appPrice: e.target.value })} /></span>
                    </div>
                    {hotelOutlets().map((b) => {
                      const o = i.outlets[b.id] ?? { price: '', off: false }
                      const set = (p: Partial<typeof o>) => patch(i.id, { outlets: { ...i.outlets, [b.id]: { ...o, ...p } } })
                      return (
                        <div key={b.id} className="flex items-center gap-2 text-sm">
                          <Toggle label={`Sell ${i.name} at ${b.name}`} checked={!o.off} onChange={() => set({ off: !o.off })} />
                          <span className="min-w-0 flex-1 truncate">{b.name}</span>
                          <span className="w-24"><input aria-label={`Price at ${b.name}`} placeholder={i.price || 'Price'} inputMode="decimal" disabled={o.off} className={inputCls + ' text-right disabled:bg-slate-100'} value={o.price} onChange={(e) => set({ price: e.target.value })} /></span>
                        </div>
                      )
                    })}
                    <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-3">Leave a price empty to use the main price. Turn an outlet off if it doesn’t sell this item.</p>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </>) : <EmptyState icon={UtensilsCrossed} title="No items yet" text="Add the items you sell. Each one can have a different price at an outlet, or be turned off there." />}
    </Card>
  )
}
