import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Clock, LockKeyhole, Minus, Plus, Printer, ReceiptIndianRupee, RefreshCw, Search, Trash2, Wifi, WifiOff } from 'lucide-react'
import { Badge, Button, Card, EmptyState, Field, Stat, Table, Tabs, inputCls } from '../../../components/ui'
import { useApp } from '../../../context/AppContext'
import { useAuth } from '../../../context/AuthContext'
import { BRANCHES, branchName } from '../../../data/mock'
import { CHANNELS, CHANNEL_NAME, PAY_MODES, exclAmounts, indiaDate, menuFor, missingSetup, percentOf, toPaise, totalsFor, type Channel, type OrderType, type PayMode, type PosConfig } from '../../../data/posRules'
import { billsOn, cancelBill, closeShift, createBill, firstShiftToday, getRegister, openShiftHere, refreshConfig, salesTotals, setUpDevice, shiftsBetween, startShift, syncPos, usePos, type LocalBill, type LocalShift } from '../../../data/posStore'
import { API_ON, type PosDay, type PosShiftRow } from '../../../lib/api'
import { seesTakings } from '../../../data/access'
import { useReportData } from '../../../data/analytics'
import { shiftChecks } from '../../../data/posShifts'
import { printBill, rupees } from '../../../lib/posPrint'
import { OpsHeader, selCls } from '../ops/shared'
import PosExpenses from './PosExpenses'

const PAY_LABEL: Record<PayMode, string> = { cash: 'Cash', upi: 'UPI', card: 'Card' }
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const Alert = ({ children }: { children: React.ReactNode }) => <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{children}</p>
const PICKED = 'prisim.pos.outlet' // the Central Kitchen's last choice on this device
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })
/** Who is billing: the signed-in login (bills, shifts and counts are theirs). */
const useMe = () => useAuth().email ?? 'demo'

// POS: billing at the counter. Works with or without internet once the device is set up.
export default function Pos() {
  const { can, outlet } = useApp()
  const outlets = BRANCHES.filter((b) => b.id !== 'CK')
  const [picked, setPicked] = useState(() => { try { return localStorage.getItem(PICKED) ?? '' } catch { return '' } })
  const branch = outlet ?? (outlets.some((b) => b.id === picked) ? picked : outlets[0].id)
  // Cashiers count their cash blind: they see their own bills, never sales totals or other cashiers' shifts.
  const takings = seesTakings(can)
  const [tab, setTab] = useState<'new' | 'bills' | 'expenses' | 'sales' | 'shifts'>(can('sales', 'create') ? 'new' : takings ? 'sales' : 'bills')
  const pick = (b: string) => { setPicked(b); try { localStorage.setItem(PICKED, b) } catch { /* asked again next time */ } }

  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="POS Billing" after={<Connection />}>
        {outlet ? <span className="text-sm font-medium text-slate-600">{branchName(outlet)}</span> : tab !== 'sales' && tab !== 'shifts' && (
          <select aria-label="Outlet" className={selCls} value={branch} onChange={(e) => pick(e.target.value)}>
            {outlets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
      </OpsHeader>
      <Notices />
      {can('sales', 'create') && tab !== 'sales' && tab !== 'shifts' && <ShiftBar key={branch} branch={branch} />}
      <Tabs value={tab} onChange={setTab} tabs={[
        ...(can('sales', 'create') ? [{ id: 'new' as const, label: 'New bill' }] : []),
        { id: 'bills', label: takings ? 'Bills on this device' : 'Your bills' },
        ...(can('expenses', 'create') || can('sales', 'create') ? [{ id: 'expenses' as const, label: 'Expenses' }] : []),
        ...(takings ? [{ id: 'sales' as const, label: 'Sales' }, { id: 'shifts' as const, label: 'Shifts' }] : []),
      ]} />
      {/* Kept open behind the other tabs, so a half-made bill isn't lost. */}
      {can('sales', 'create') && <div className={tab === 'new' ? '' : 'hidden'}><NewBill key={branch} branch={branch} /></div>}
      {tab === 'bills' && <Bills key={branch} branch={branch} />}
      {tab === 'expenses' && <PosExpenses key={branch} branch={branch} />}
      {tab === 'sales' && takings && <Sales />}
      {tab === 'shifts' && takings && <Shifts />}
    </div>
  )
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  return online
}

function Connection() {
  const online = useOnline()
  const { pending, sendError } = usePos()
  if (!API_ON) return <Badge tone="amber">Demo: bills stay in this browser</Badge>
  const down = !online || !!sendError
  const unsure = down || pending === null || pending > 0
  return (
    <button onClick={() => void syncPos()} title={sendError ?? 'Send bills now'}
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium ${unsure ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
      {down ? <WifiOff size={13} /> : <Wifi size={13} />}
      {down ? `${online ? 'Can’t reach the server' : 'No internet'} · bills are saved on this device` : pending === null ? 'Checking bills' : pending ? 'Sending bills' : 'All bills sent'}
      {!!pending && ` · ${pending} waiting`}
    </button>
  )
}

/** True if, a while after opening, this device still has no copy of the app to open without internet. */
function useNoOfflineCopy() {
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    if (!API_ON || !import.meta.env.PROD) return // the copy is only made on the live site
    const check = () => setMissing(!navigator.serviceWorker?.controller)
    const timer = setInterval(check, 20_000)
    return () => clearInterval(timer)
  }, [])
  return missing
}

function Notices() {
  const { clockWrong, refused, waitingFor } = usePos()
  const noOfflineCopy = useNoOfflineCopy()
  return (
    <div className="mb-3 space-y-2 empty:hidden">
      {clockWrong && <Alert>This device’s date or time is wrong, so billing is stopped. Correct it; billing starts again within a minute.</Alert>}
      {refused > 0 && <Alert>The server refused {refused} {refused === 1 ? 'bill or cancellation' : 'bills or cancellations'}. Open “Bills on this device” for each date to see why. Nothing has been deleted from this device.</Alert>}
      {noOfflineCopy && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">This device can’t open the app without internet yet. Reload the page while online. Until this message goes away, keep this page open if the internet goes down.</p>}
      {waitingFor.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Cancelled bills will be sent when {waitingFor.join(', ')} signs in on this device again. Until then, Sales still includes them.</p>}
    </div>
  )
}

/* ---------- New bill ---------- */

function NewBill({ branch }: { branch: string }) {
  const { can } = useApp()
  const me = useMe()
  const shift = useShift(branch)
  const { config, loaded } = usePos()
  const [register, setRegister] = useState<number | null | undefined>(undefined) // undefined = still checking
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getRegister(branch).then(setRegister, (e) => { setRegister(null); setError(messageOf(e)) })
  }, [branch])

  if (!config && !loaded) {
    return <Card><EmptyState icon={RefreshCw} title="Loading the menu" text="The first time, this device needs internet to load the menu and settings.">
      <Button variant="secondary" onClick={() => { setError(null); refreshConfig().catch((e) => setError(messageOf(e))) }}>Try again</Button>
      {error && <Alert>{error}</Alert>}
    </EmptyState></Card>
  }
  const missing = missingSetup(config, branch)
  if (!config || missing.length) {
    return (
      <Card>
        <EmptyState icon={ReceiptIndianRupee} title={`${branchName(branch)} isn’t ready to bill yet`}
          text={can('settings', 'edit') ? 'Finish these in POS Setup:' : 'Ask the Central Kitchen admin to finish these in POS Setup:'}>
          <ul className="w-full list-inside list-disc text-center text-sm text-slate-700">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
          {can('settings', 'edit') && <Link to="/admin/pos/setup" className="mt-2 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">Open POS Setup</Link>}
        </EmptyState>
      </Card>
    )
  }
  if (register === undefined) return null
  if (register === null) {
    const start = async () => {
      setBusy(true); setError(null)
      try { setRegister(await setUpDevice(branch)) } catch (e) { setError(messageOf(e)) } finally { setBusy(false) }
    }
    return (
      <Card>
        <EmptyState icon={ReceiptIndianRupee} title="Set up this device" text={`This gives the device its own bill numbers for ${branchName(branch)}. It needs internet once. After that you can bill with or without internet. Always bill in this browser, and don’t clear its data: bills that haven’t been sent would be lost.`}>
          <Button disabled={busy} onClick={() => void start()}>{busy ? 'Setting up…' : 'Set up this device'}</Button>
          {error && <Alert>{error}</Alert>}
        </EmptyState>
      </Card>
    )
  }
  // Each cashier bills in their own shift, so their bills and cash are counted apart from the next cashier's.
  if (shift === undefined) return null
  if (!shift.open) return <StartShift branch={branch} first={shift.first} />
  if (shift.open.by !== me) {
    return (
      <Card>
        <EmptyState icon={LockKeyhole} title={`${shift.open.by}’s shift is still open`}
          text={`They close their shift by counting the cash in the drawer. Then you can start yours. ${can('sales', 'edit') ? 'As a manager, you can close it for them with “Close shift” above.' : 'Ask them, or a manager, to close it.'}`} />
      </Card>
    )
  }
  return <Counter branch={branch} config={config} />
}

/* ---------- Shifts: start, close (cash counted blind) ---------- */

/** The shift open on this device at the outlet (anyone's), and whether the next one is the day's first. undefined while loading. */
function useShift(branch: string) {
  const { version } = usePos()
  const [s, setS] = useState<{ open: LocalShift | null; first: boolean } | undefined>(undefined)
  useEffect(() => {
    let live = true
    Promise.all([openShiftHere(branch), firstShiftToday(branch)]).then(([open, first]) => { if (live) setS({ open, first }) }, () => { if (live) setS({ open: null, first: true }) })
    return () => { live = false }
  }, [branch, version])
  return s
}

function StartShift({ branch, first }: { branch: string; first: boolean }) {
  const me = useMe()
  const [cash, setCash] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const start = async () => {
    setError(null)
    const opening = first ? toPaise(cash) : null
    if (first && (!cash.trim() || opening === null)) return setError('Count the cash in the drawer and enter it in rupees, such as 2000 (0 if it is empty).')
    setBusy(true)
    try { await startShift(branch, me, opening) } catch (e) { setError(messageOf(e)) } finally { setBusy(false) }
  }
  return (
    <Card>
      <EmptyState icon={Clock} title="Start your shift"
        text={first ? `The first shift today on this device at ${branchName(branch)}. Count the cash in the drawer before you start.` : 'Your bills and cash are counted from now until you close your shift.'}>
        <form className="flex flex-wrap items-end justify-center gap-2" onSubmit={(e) => { e.preventDefault(); void start() }}>
          {first && <Field label="Cash in the drawer now ₹"><input aria-label="Opening cash" inputMode="decimal" className={inputCls + ' w-40'} value={cash} onChange={(e) => setCash(e.target.value)} /></Field>}
          <Button type="submit" disabled={busy}>{busy ? 'Starting…' : 'Start shift'}</Button>
        </form>
        {error && <Alert>{error}</Alert>}
      </EmptyState>
    </Card>
  )
}

/** Above the tabs: whose shift is open on this device, and the button to close it. */
function ShiftBar({ branch }: { branch: string }) {
  const { can } = useApp()
  const me = useMe()
  const shift = useShift(branch)
  const [closing, setClosing] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  if (!shift?.open) return done ? <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{done}</p> : null
  const open = shift.open
  const mine = open.by === me
  return (
    <div className="mb-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5" data-testid="shift-bar">
      <div className="flex flex-wrap items-center gap-3">
        <Clock size={16} className="text-brand-700" />
        <span className="text-sm text-slate-800"><b>{mine ? 'Your shift' : `${open.by}’s shift`}</b> started at {time(open.openedAt)}</span>
        {(mine || can('sales', 'edit')) && !closing && <Button size="sm" variant="secondary" onClick={() => setClosing(true)}>Close shift</Button>}
      </div>
      {closing && <CloseShift shift={open} onDone={(closed) => { setClosing(false); if (closed) setDone(`Shift closed at ${time(new Date().toISOString())}. The next cashier can start theirs.`) }} />}
    </div>
  )
}

/** The cashier counts the drawer and types the total. They aren't shown what it should hold. */
function CloseShift({ shift, onDone }: { shift: LocalShift; onDone: (closed: boolean) => void }) {
  const me = useMe()
  const [cash, setCash] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = async () => {
    setError(null)
    const counted = toPaise(cash)
    if (!cash.trim() || counted === null) return setError('Enter the cash counted in rupees, such as 12500.')
    setBusy(true)
    try { await closeShift(shift.id, counted, me, note); onDone(true) } catch (e) { setError(messageOf(e)) } finally { setBusy(false) }
  }
  return (
    <form className="mt-3 space-y-2 border-t border-brand-200 pt-3" onSubmit={(e) => { e.preventDefault(); void close() }}>
      <p className="text-sm text-slate-700">
        Count all the cash in the drawer, notes and coins, including what it started with, and enter the total.
        {shift.by !== me && ` You are closing ${shift.by}’s shift for them.`} The count can’t be changed once the shift is closed.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Cash in the drawer ₹"><input aria-label="Cash in the drawer" inputMode="decimal" autoFocus className={inputCls + ' w-40'} value={cash} onChange={(e) => setCash(e.target.value)} /></Field>
        <div className="min-w-48 flex-1"><Field label="Note (optional)"><input aria-label="Shift note" maxLength={200} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. ₹500 note kept aside for change" /></Field></div>
        <Button type="submit" disabled={busy}>{busy ? 'Closing…' : 'Close shift'}</Button>
        <Button type="button" variant="ghost" onClick={() => onDone(false)}>Cancel</Button>
      </div>
      {error && <Alert>{error}</Alert>}
    </form>
  )
}

function Counter({ branch, config }: { branch: string; config: PosConfig }) {
  const auth = useAuth()
  const [channel, setChannel] = useState<Channel>('counter')
  const app = channel !== 'counter'
  const menu = useMemo(() => menuFor(config, branch, channel), [config, branch, channel])
  const [qty, setQty] = useState<Record<string, number>>({})
  const [orderType, setType] = useState<OrderType>('dinein')
  const type: OrderType = app ? 'takeaway' : orderType // app orders go out as parcels
  const [orderRef, setOrderRef] = useState('')
  const [disc, setDisc] = useState<{ open: boolean; by: 'pct' | 'amt'; value: string; note: string }>({ open: false, by: 'pct', value: '', note: '' })
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState<PayMode | 'split'>('cash')
  const [split, setSplit] = useState<Record<PayMode, string>>({ cash: '', upi: '', card: '' })
  const [given, setGiven] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [last, setLast] = useState<LocalBill | null>(null)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false) // stops a double tap straight away, before the screen redraws
  const cart = useRef(crypto.randomUUID())

  const categories = [...new Set(menu.map((i) => i.category))]
  const shown = menu.filter((i) => (!category || i.category === category) && i.name.toLowerCase().includes(search.trim().toLowerCase()))
  const lines = menu.filter((i) => qty[i.id]).map((i) => ({ id: i.id, name: i.name, price: i.price, qty: qty[i.id], ...(i.container ? { container: i.container } : {}) }))
  // Items that left the menu while this bill was open. Saving waits until the cashier has removed them.
  const gone = Object.keys(qty).filter((id) => qty[id] && !menu.some((i) => i.id === id))
  const food = lines.reduce((s, l) => s + l.price * l.qty, 0)
  const maxDisc = config.maxDiscount ?? 0
  // The discount in paise (as priced, off the food). null = not a proper amount.
  const discTyped = disc.open && disc.value.trim() ? (disc.by === 'pct' ? toPaise(disc.value) : toPaise(disc.value)) : 0
  const discount = discTyped === null ? null : disc.by === 'pct' ? percentOf(food, discTyped) : discTyped
  const discTooBig = discount !== null && discount * 10_000 > food * maxDisc
  const t = totalsFor(lines, config.gstMode!, config.gstRate!, config.roundOff, type === 'takeaway', discount && !discTooBig ? discount : 0)
  const excl = exclAmounts(lines, t)
  const change = (id: string, by: number) => {
    if (saving.current) return
    setError(null)
    setQty((q) => ({ ...q, [id]: Math.min(999, Math.max(0, (q[id] ?? 0) + by)) }))
  }
  const clear = () => {
    setQty({}); setGiven(''); setSplit({ cash: '', upi: '', card: '' }); setMode('cash'); setError(null)
    setOrderRef(''); setDisc({ open: false, by: 'pct', value: '', note: '' })
    cart.current = crypto.randomUUID()
  }

  const splitPaise = Object.fromEntries(PAY_MODES.map((m) => [m, split[m].trim() ? toPaise(split[m]) : 0])) as Record<PayMode, number | null>
  const splitSum = PAY_MODES.reduce((s, m) => s + (splitPaise[m] ?? 0), 0)
  const cashDue = app ? 0 : mode === 'cash' ? t.total : mode === 'split' ? splitPaise.cash ?? 0 : 0
  const givenPaise = cashDue && given.trim() ? toPaise(given) : 0

  const save = async (print: boolean) => {
    if (saving.current) return
    setError(null)
    if (discount === null) return setError(disc.by === 'pct' ? 'Enter the discount as a percentage, such as 10.' : 'Enter the discount in rupees, such as 20.')
    if (discTooBig) return setError(`The discount is more than the ${maxDisc / 100}% allowed.`)
    if (discount && !disc.note.trim()) return setError('Enter why the discount was given.')
    if (app && !orderRef.trim()) return setError(`Enter the ${CHANNEL_NAME[channel]} order number.`)
    if (!app && mode === 'split' && PAY_MODES.some((m) => splitPaise[m] === null)) return setError('Enter each payment in rupees, such as 120 or 120.50.')
    if (!app && mode === 'split' && splitSum !== t.total) return setError(`The payments add up to ₹${rupees(splitSum)}, but the bill is ₹${rupees(t.total)}.`)
    if (givenPaise === null) return setError('Enter the cash received in rupees, such as 200.')
    if (givenPaise && givenPaise < cashDue) return setError('The cash received is less than the cash due.')
    saving.current = true
    setBusy(true)
    try {
      const pay = app ? { cash: 0, upi: 0, card: 0 } : mode === 'split' ? (splitPaise as Record<PayMode, number>) : { cash: 0, upi: 0, card: 0, [mode]: t.total }
      const bill = await createBill({
        cart: cart.current, branch, type, lines, pay, given: app ? 0 : givenPaise, by: auth.email ?? 'demo', config,
        channel, orderRef: orderRef.trim(), discount: discount ?? 0, discountNote: discount ? disc.note.trim() : '',
      })
      setLast(bill)
      clear()
      if (print) printBill(bill, { paper: config.paper, kitchenSlip: config.kitchenSlip, copy: false, demo: !API_ON })
    } catch (e) {
      setError('Bill not saved. ' + messageOf(e))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  const choice = (on: boolean) => `flex-1 rounded-lg px-3 py-2.5 text-sm font-medium ring-1 ${on ? 'bg-[#7a5232] text-white ring-[#7a5232]' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0">
        <label className="relative mb-3 block">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input aria-label="Search the menu" placeholder="Search the menu" className={inputCls + ' pl-9'} value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {categories.length > 1 && (
          <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
            {['', ...categories].map((c) => (
              <button key={c} onClick={() => setCategory(c)} className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium ${category === c ? 'bg-[#7a5232] text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}>{c || 'All'}</button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {shown.map((i) => (
            <button key={i.id} disabled={busy} onClick={() => change(i.id, 1)}
              className={`relative flex min-h-24 flex-col justify-between rounded-xl border bg-white p-3 text-left shadow-sm transition active:scale-[0.98] ${qty[i.id] ? 'border-[#7a5232] ring-1 ring-[#7a5232]' : 'border-slate-200 hover:border-[#cfae8a]'}`}>
              <span className="pr-7 font-medium text-slate-900">{i.name}</span>
              <span className="text-sm tabular-nums text-slate-600">₹{rupees(i.price)}</span>
              {qty[i.id] > 0 && <span className="absolute right-2 top-2 grid h-6 min-w-6 place-items-center rounded-full bg-[#7a5232] px-1 text-xs font-bold text-white">{qty[i.id]}</span>}
            </button>
          ))}
        </div>
        {!shown.length && <p className="py-10 text-center text-sm text-slate-500">No items match.</p>}
      </div>

      <div className="space-y-3 lg:sticky lg:top-16 lg:self-start">
        {last && (
          <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold text-emerald-900">Token {last.bill.token}</p>
              <p className="text-xs text-emerald-800">{last.no} saved · ₹{rupees(last.bill.totals.total)}{last.bill.given > last.bill.pay.cash && ` · change ₹${rupees(last.bill.given - last.bill.pay.cash)}`}</p>
            </div>
            <Button size="sm" variant="secondary" icon={Printer} onClick={() => printBill(last, { paper: config.paper, kitchenSlip: false, copy: true, demo: !API_ON })}>Reprint</Button>
          </div>
        )}
        <Card title="Current bill" actions={lines.length || gone.length ? <Button size="sm" variant="ghost" icon={Trash2} disabled={busy} onClick={clear}>Clear</Button> : undefined}>
          <fieldset disabled={busy} className="space-y-3">
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Order from">
              {CHANNELS.map((c) => <button key={c} role="radio" aria-checked={channel === c} className={choice(channel === c) + ' px-1'} onClick={() => { setChannel(c); setError(null) }}>{CHANNEL_NAME[c]}</button>)}
            </div>
            {app ? (
              <Field label={`${CHANNEL_NAME[channel]} order number`}><input aria-label="App order number" className={inputCls} value={orderRef} maxLength={40} onChange={(e) => setOrderRef(e.target.value)} placeholder="from the app" /></Field>
            ) : (
              <div className="flex gap-2">
                <button className={choice(type === 'dinein')} aria-pressed={type === 'dinein'} onClick={() => setType('dinein')}>Dine in</button>
                <button className={choice(type === 'takeaway')} aria-pressed={type === 'takeaway'} onClick={() => setType('takeaway')}>Takeaway</button>
              </div>
            )}
            {lines.length ? (
              <div>
              <p className="flex justify-between text-xs font-medium text-slate-500"><span>Item</span><span>Item Amount (excl)</span></p>
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                {lines.map((l, i) => (
                  <li key={l.id} className="flex items-center gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{l.name}</span><span className="text-xs text-slate-500">₹{rupees(l.price)}{config.gstMode === 'included' && ' incl. GST'}{type === 'takeaway' && l.container ? ` · parcel ₹${rupees(l.container)} each` : ''}</span></span>
                    <button aria-label={`One less ${l.name}`} onClick={() => change(l.id, -1)} className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 hover:bg-slate-200"><Minus size={15} /></button>
                    <span className="w-7 text-center font-semibold tabular-nums">{l.qty}</span>
                    <button aria-label={`One more ${l.name}`} onClick={() => change(l.id, 1)} className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 hover:bg-slate-200"><Plus size={15} /></button>
                    <span className="w-20 text-right tabular-nums">₹{rupees(excl[i])}</span>
                  </li>
                ))}
              </ul>
              </div>
            ) : <p className="py-6 text-center text-sm text-slate-500">Tap items to add them.</p>}
            {gone.length > 0 && (
              <Alert>
                {gone.length} {gone.length === 1 ? 'item on this bill is' : 'items on this bill are'} no longer on the menu and {gone.length === 1 ? 'isn’t' : 'aren’t'} in the total.{' '}
                <button className="font-semibold underline" onClick={() => setQty((q) => Object.fromEntries(Object.entries(q).filter(([id]) => !gone.includes(id))))}>Remove</button>
              </Alert>
            )}

            {maxDisc > 0 && lines.length > 0 && (disc.open ? (
              <div className="space-y-2 rounded-lg bg-slate-50 p-2.5" data-testid="pos-discount">
                <div className="flex items-end gap-2">
                  <div className="flex overflow-hidden rounded-lg ring-1 ring-slate-300">
                    {(['pct', 'amt'] as const).map((b) => <button key={b} aria-pressed={disc.by === b} onClick={() => setDisc({ ...disc, by: b })} className={`px-3 py-2 text-sm font-medium ${disc.by === b ? 'bg-[#7a5232] text-white' : 'bg-white text-slate-700'}`}>{b === 'pct' ? '%' : '₹'}</button>)}
                  </div>
                  <input aria-label="Discount" inputMode="decimal" className={inputCls + ' w-24'} value={disc.value} onChange={(e) => setDisc({ ...disc, value: e.target.value })} placeholder={disc.by === 'pct' ? 'e.g. 10' : 'e.g. 20'} />
                  <Button size="sm" variant="ghost" onClick={() => setDisc({ open: false, by: 'pct', value: '', note: '' })}>Remove</Button>
                </div>
                <input aria-label="Reason for the discount" className={inputCls} maxLength={120} value={disc.note} onChange={(e) => setDisc({ ...disc, note: e.target.value })} placeholder="Reason (e.g. regular customer, staff meal)" />
                <p className={`text-xs ${discTooBig ? 'text-rose-700' : 'text-slate-500'}`}>Up to {maxDisc / 100}% of the food{discTooBig ? ': this is more.' : '.'} GST is worked out after the discount.</p>
              </div>
            ) : <button className="text-sm font-medium text-[#7a5232] hover:underline" onClick={() => setDisc({ ...disc, open: true })}>+ Add a discount</button>)}

            <dl className="space-y-1 border-t border-slate-100 pt-3 text-sm [&>div]:flex [&>div]:justify-between [&_dd]:tabular-nums">
              <div className="text-slate-600"><dt>Item Amount (excl)</dt><dd>₹{rupees(t.taxable - t.container + t.discountExcl)}</dd></div>
              {t.discountExcl > 0 && <div className="text-emerald-700" data-testid="pos-discount-line"><dt>Less discount (excl)</dt><dd>−₹{rupees(t.discountExcl)}</dd></div>}
              {t.container > 0 && <div className="text-slate-600" data-testid="pos-container"><dt>Container charges (parcel, excl)</dt><dd>₹{rupees(t.container)}</dd></div>}
              <div className="text-slate-600"><dt>CGST {config.gstRate! / 200}%</dt><dd>₹{rupees(t.cgst)}</dd></div>
              <div className="text-slate-600"><dt>SGST {config.gstRate! / 200}%</dt><dd>₹{rupees(t.sgst)}</dd></div>
              {t.roundOff !== 0 && <div className="text-slate-600"><dt>Round off</dt><dd>₹{rupees(t.roundOff)}</dd></div>}
              <div className="pt-1 text-xl font-bold text-slate-900"><dt>Total</dt><dd>₹{rupees(t.total)}</dd></div>
            </dl>

            {app ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Paid to {CHANNEL_NAME[channel]}. Nothing is taken at the counter: {CHANNEL_NAME[channel]} owes this to us until it settles.</p> : (
            <div className="grid grid-cols-4 gap-2">
              {([...PAY_MODES, 'split'] as const).map((m) => <button key={m} className={choice(mode === m)} aria-pressed={mode === m} onClick={() => { setMode(m); setError(null) }}>{m === 'split' ? 'Split' : PAY_LABEL[m]}</button>)}
            </div>)}
            {!app && mode === 'split' && (
              <div className="grid grid-cols-3 gap-2">
                {PAY_MODES.map((m) => <Field key={m} label={`${PAY_LABEL[m]} ₹`}><input inputMode="decimal" className={inputCls} value={split[m]} onChange={(e) => setSplit({ ...split, [m]: e.target.value })} /></Field>)}
              </div>
            )}
            {cashDue > 0 && (
              <div className="flex items-end gap-3">
                <div className="flex-1"><Field label="Cash received ₹ (optional)"><input inputMode="decimal" className={inputCls} value={given} onChange={(e) => setGiven(e.target.value)} /></Field></div>
                {!!givenPaise && givenPaise >= cashDue && <p className="pb-2 text-sm">Change <b className="tabular-nums">₹{rupees(givenPaise - cashDue)}</b></p>}
              </div>
            )}
            {error && <Alert>{error}</Alert>}
            <div className="flex gap-2">
              <Button className="flex-1 justify-center py-3" icon={Printer} disabled={busy || !lines.length || gone.length > 0} onClick={() => void save(true)}>{busy ? 'Saving…' : 'Paid: save & print'}</Button>
              <Button variant="secondary" disabled={busy || !lines.length || gone.length > 0} onClick={() => void save(false)}>Save only</Button>
            </div>
            {!app && <p className="text-xs text-slate-500">UPI and card payments aren’t checked by the app. Make sure the money has arrived before you save.</p>}
          </fieldset>
        </Card>
      </div>
    </div>
  )
}

/* ---------- Bills on this device ---------- */

function Bills({ branch }: { branch: string }) {
  const { can } = useApp()
  const auth = useAuth()
  const me = useMe()
  const takings = seesTakings(can)
  const { version, config } = usePos()
  const today = indiaDate(new Date())
  const [date, setDate] = useState(today)
  const [list, setList] = useState<LocalBill[]>([])
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    // A cashier sees only the bills they made, not the cashier's before them on the same device.
    if (date) billsOn(branch, date).then((l) => { if (live) setList(takings ? l : l.filter((b) => b.bill.by === me)) }, (e) => { if (live) setError(messageOf(e)) })
    else setList([])
    return () => { live = false }
  }, [branch, date, version, takings, me])

  const confirmCancel = async (no: string) => {
    setError(null)
    try { await cancelBill(no, reason, auth.email ?? 'demo'); setCancelling(null); setReason('') } catch (e) { setError(messageOf(e)) }
  }

  return (
    <Card pad={false} title={takings ? 'Bills made on this device' : 'Your bills on this device'} actions={<input type="date" aria-label="Date" className={selCls} value={date} max={today} onChange={(e) => setDate(e.target.value)} />}>
      {error && <div className="p-3"><Alert>{error}</Alert></div>}
      {list.length ? (
        <Table head={['Bill', 'Token', 'Time', 'Items', 'Paid by', 'Total', 'Status', '']}>
          {list.map((b) => (
            <tr key={b.no} className={b.cancel ? 'text-slate-400' : ''}>
              <td className="font-mono text-xs">{b.no}</td>
              <td className="font-semibold">{b.bill.token}</td>
              <td>{new Date(b.bill.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}</td>
              <td className="max-w-64 truncate" title={b.bill.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')}>{b.bill.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')}</td>
              <td>{(b.bill.channel ?? 'counter') !== 'counter' ? <span><Badge tone="violet">{CHANNEL_NAME[b.bill.channel]}</Badge>{b.bill.orderRef && <span className="block text-xs text-slate-500">#{b.bill.orderRef}</span>}</span> : PAY_MODES.filter((m) => b.bill.pay[m]).map((m) => PAY_LABEL[m]).join(' + ')}
                {b.bill.totals.discount ? <span className="block text-xs text-emerald-700" title={b.bill.discountNote}>discount ₹{rupees(b.bill.totals.discount)}</span> : null}</td>
              <td className={`text-right tabular-nums ${b.cancel ? 'line-through' : 'font-medium'}`}>₹{rupees(b.bill.totals.total)}</td>
              <td>
                <span className="flex gap-1">
                  {b.cancel && <Badge tone="red">cancelled</Badge>}
                  {API_ON && (b.error ? <Badge tone="red">refused</Badge> : b.pending ? <Badge tone="amber">waiting</Badge> : <Badge tone="green">sent</Badge>)}
                  {!API_ON && !b.cancel && <Badge>demo</Badge>}
                </span>
                {b.error && <span className="block max-w-72 whitespace-normal text-xs text-rose-700">{b.error}</span>}
                {b.cancel && <span className="block max-w-72 whitespace-normal text-xs">{b.cancel.reason}</span>}
              </td>
              <td>
                {cancelling === b.no ? (
                  <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void confirmCancel(b.no) }}>
                    <input autoFocus required maxLength={200} aria-label="Reason for cancelling" placeholder="Reason" className={inputCls + ' w-40'} value={reason} onChange={(e) => setReason(e.target.value)} />
                    <Button size="sm" variant="danger" type="submit">Cancel bill</Button>
                    <Button size="sm" variant="ghost" type="button" onClick={() => setCancelling(null)}>Keep</Button>
                  </form>
                ) : (
                  <span className="flex gap-2">
                    <Button size="sm" variant="secondary" icon={Printer} onClick={() => printBill(b, { paper: config?.paper ?? 80, kitchenSlip: false, copy: true, demo: !API_ON })}>Reprint</Button>
                    {can('sales', 'edit') && !b.cancel && b.date === today && <Button size="sm" variant="ghost" onClick={() => { setCancelling(b.no); setReason(''); setError(null) }}>Cancel</Button>}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </Table>
      ) : <EmptyState icon={ReceiptIndianRupee} title="No bills on this day" text={takings ? 'Only bills made on this device are listed here. Sales shows the totals from every device.' : 'Only the bills you made on this device are listed here.'} />}
    </Card>
  )
}

/* ---------- Sales totals ---------- */

function Sales() {
  const { outlet } = useApp()
  const { config, version } = usePos()
  const today = indiaDate(new Date())
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [rows, setRows] = useState<PosDay[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setError(null)
    salesTotals(from, to, outlet).then((r) => { if (live) setRows(r) }, (e) => {
      if (!live) return
      setRows(null)
      setError('Sales totals need internet. ' + messageOf(e))
    })
    return () => { live = false }
  }, [from, to, outlet, version])

  const sum = (k: 'total' | 'taxable' | 'container' | 'discount' | 'tax' | 'roundOff' | 'bills' | 'cancelled' | 'cash' | 'upi' | 'card' | 'swiggy' | 'zomato' | 'rapido') => (rows ?? []).reduce((s, r) => s + (r[k] ?? 0), 0)
  const petpooja = BRANCHES.filter((b) => config?.outlets[b.id]?.petpooja).map((b) => b.name)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From"><input type="date" className={inputCls} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
      </div>
      {petpooja.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Petpooja isn’t connected yet. These totals leave out bills made in Petpooja at {petpooja.join(', ')}.
        </p>
      )}
      {error && <Alert>{error}</Alert>}
      {rows && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Item Amount (excl)" value={'₹' + rupees(sum('taxable') - sum('container'))} hint={sum('container') ? `Without GST · containers ₹${rupees(sum('container'))} more` : 'Without GST'} />
            <Stat label="GST" value={'₹' + rupees(sum('tax'))} hint={`CGST ₹${rupees(sum('tax') / 2)} + SGST ₹${rupees(sum('tax') / 2)}`} />
            <Stat label="Total, with GST" value={'₹' + rupees(sum('total'))} hint={`${sum('bills')} bills`} />
            <Stat label="Average bill" value={'₹' + rupees(sum('bills') ? Math.round(sum('total') / sum('bills')) : 0)} />
            {PAY_MODES.map((m) => <Stat key={m} label={PAY_LABEL[m]} value={'₹' + rupees(sum(m))} />)}
            <Stat label="Swiggy · Zomato · Rapido" value={'₹' + rupees(sum('swiggy') + sum('zomato') + sum('rapido'))} hint={`₹${rupees(sum('swiggy'))} · ₹${rupees(sum('zomato'))} · ₹${rupees(sum('rapido'))}`} />
            <Stat label="Discounts given (excl)" value={'₹' + rupees(sum('discount'))} />
          </div>
          <Card pad={false} title="By outlet and day">
            {rows.length ? (
              <Table head={['Date', 'Outlet', 'Billed in', 'Bills', 'Cancelled', 'Item Amount (excl)', 'Containers (excl)', 'CGST', 'SGST', 'Round off', 'Cash', 'UPI', 'Card', 'Swiggy', 'Zomato', 'Rapido', 'Total']}>
                {rows.map((r) => (
                  <tr key={r.branch + r.date + r.source} className="tabular-nums">
                    <td>{r.date}</td><td className="font-medium">{branchName(r.branch)}</td><td>{r.source === 'own' ? 'Our POS' : 'Petpooja'}</td><td>{r.bills}</td><td>{r.cancelled}</td>
                    {[r.taxable - (r.container ?? 0), r.container ?? 0, r.tax / 2, r.tax / 2, r.roundOff, r.cash, r.upi, r.card, r.swiggy ?? 0, r.zomato ?? 0, r.rapido ?? 0].map((v, i) => <td key={i}>₹{rupees(v)}</td>)}
                    <td className="font-semibold">₹{rupees(r.total)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold tabular-nums">
                  <td colSpan={3}>Total</td><td>{sum('bills')}</td><td>{sum('cancelled')}</td>
                  {[sum('taxable') - sum('container'), sum('container'), sum('tax') / 2, sum('tax') / 2, sum('roundOff'), sum('cash'), sum('upi'), sum('card'), sum('swiggy'), sum('zomato'), sum('rapido'), sum('total')].map((v, i) => <td key={i}>₹{rupees(v)}</td>)}
                </tr>
              </Table>
            ) : <EmptyState icon={ReceiptIndianRupee} title="No bills in these dates" />}
          </Card>
          <p className="text-xs text-slate-500">
            {API_ON ? 'These are the bills that have reached the server. Bills waiting on a device are added once they’re sent. ' : ''}
            Item Amount (excl) is after discounts. POS days post to the books automatically (Accounting → Sales Entry).
          </p>
        </>
      )}
    </div>
  )
}

/* ---------- Shifts (managers and the books) ---------- */

const STATUS: Record<string, { label: string; tone: 'green' | 'red' | 'amber' | 'slate' }> = {
  agrees: { label: 'Agrees', tone: 'green' }, short: { label: 'Short', tone: 'red' }, excess: { label: 'Excess', tone: 'amber' },
  open: { label: 'Still open', tone: 'amber' }, unknown: { label: 'Can’t check', tone: 'slate' },
}

function Shifts() {
  const { outlet } = useApp()
  const { version } = usePos()
  const R = useReportData()
  const today = indiaDate(new Date())
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [rows, setRows] = useState<PosShiftRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setError(null)
    shiftsBetween(from, to).then((r) => { if (live) setRows(outlet ? r.filter((x) => x.branch === outlet) : r) }, (e) => {
      if (!live) return
      setRows(null)
      setError('Shifts need internet. ' + messageOf(e))
    })
    return () => { live = false }
  }, [from, to, outlet, version])

  // Counter expenses paid out of the drawer during each shift (paise).
  const paidOut = useMemo(() => {
    const m = new Map<string, number>()
    for (const v of R.d.manual) if (v.shift && !v.cancelled) m.set(v.shift, (m.get(v.shift) ?? 0) + Math.round(v.amount * 100))
    return m
  }, [R.d.manual])
  const checks = rows ? shiftChecks(rows, (id) => paidOut.get(id) ?? 0) : []
  const closed = checks.filter((c) => c.status !== 'open')
  const total = (f: (c: (typeof checks)[number]) => number | null) => closed.reduce((t, c) => t + (f(c) ?? 0), 0)
  const money = (p: number | null) => (p === null ? '—' : (p < 0 ? '−₹' : '₹') + rupees(Math.abs(p)))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From"><input type="date" className={inputCls} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
      </div>
      {error && <Alert>{error}</Alert>}
      {rows && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Shifts" value={String(checks.length)} hint={`${checks.length - closed.length} still open`} />
            <Stat label="Cash taken (POS)" value={money(total((c) => c.cashIn))} hint="closed shifts, cash bills" />
            <Stat label="Cash collected (counted)" value={money(total((c) => c.collected))} hint="counted less opening, plus paid out" />
            <Stat label="Short / excess" value={money(total((c) => c.diff))} tone={closed.some((c) => c.status === 'short') ? 'red' : 'green'} hint={`${closed.filter((c) => c.status === 'short').length} short · ${closed.filter((c) => c.status === 'excess').length} excess`} />
          </div>
          <Card pad={false} title="Each cashier’s shift">
            {checks.length ? (
              <Table head={['Date', 'Outlet', 'Device', 'Cashier', 'Started', 'Closed', 'Bills', 'Billed', 'Cash (POS)', 'UPI', 'Card', 'Paid out', 'Opening', 'Expected', 'Counted', 'Difference', '']}>
                {checks.map((c) => {
                  const x = c.shift, st = STATUS[c.status]
                  return (
                    <tr key={x.id} className="tabular-nums">
                      <td>{x.date}</td><td className="font-medium">{branchName(x.branch)}</td><td>{x.register}</td>
                      <td>{x.by}{x.closedBy && x.closedBy !== x.by && <span className="block text-xs text-slate-500">closed by {x.closedBy}</span>}</td>
                      <td>{time(x.openedAt)}</td><td>{x.closedAt ? time(x.closedAt) : '—'}</td>
                      <td>{x.sums?.bills ?? 0}{x.sums?.cancelled ? <span className="block text-xs text-slate-500">{x.sums.cancelled} cancelled</span> : null}</td>
                      <td>{money(x.sums?.total ?? 0)}</td><td>{money(c.cashIn)}</td><td>{money(x.sums?.upi ?? 0)}</td><td>{money(x.sums?.card ?? 0)}</td>
                      <td>{money(c.paidOut)}</td>
                      <td title={x.opening === null ? 'Carried on from the count at the previous close' : 'Counted at the start'}>{money(c.opening)}{x.opening === null && c.opening !== null && <span className="block text-xs text-slate-500">carried on</span>}</td>
                      <td>{money(c.expected)}</td><td className="font-medium">{money(x.counted)}</td>
                      <td className={c.diff && c.status !== 'agrees' ? (c.diff < 0 ? 'font-semibold text-rose-700' : 'font-semibold text-amber-700') : ''}>{c.diff === null ? '—' : (c.diff > 0 ? '+' : '') + money(c.diff)}</td>
                      <td><Badge tone={st.tone}>{st.label}</Badge>{x.note && <span className="block max-w-56 whitespace-normal text-xs text-slate-500">{x.note}</span>}</td>
                    </tr>
                  )
                })}
              </Table>
            ) : <EmptyState icon={Clock} title="No shifts in these dates" text="Cashiers start a shift at the POS before billing and close it by counting the cash in the drawer." />}
          </Card>
          <p className="text-xs text-slate-500">
            The cash stays in the drawer between shifts, so a shift starts from the count at the previous close; only the day’s first shift counts its opening cash.
            Expected = opening + cash bills − counter expenses paid during the shift (POS → Expenses). Cashiers never see the expected amount.
            {API_ON ? ' Bills still waiting on a device are added once they’re sent.' : ''}
          </p>
        </>
      )}
    </div>
  )
}
