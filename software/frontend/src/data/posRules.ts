// POS rules: settings, GST maths, bill numbers and checks.
// frontend/src/data/posRules.ts and backend/src/posRules.ts are the same file: change both together
// (npm run test:pos fails if they differ). Money is in whole paise, so nothing is lost to decimals.

export type GstMode = 'included' | 'added'
export type PosItem = {
  id: string; name: string; category: string
  price: number // paise
  container?: number // parcel (container) charge per piece, paise, added on takeaway bills only; same GST setting as the price
  appPrice?: number // price on Swiggy / Zomato / Rapido orders, paise (the counter price if not set)
  active: boolean
  outlets: Record<string, { price?: number; off?: boolean }> // an outlet's own price, or not sold there
}
export type PosOutlet = {
  own: boolean // bills with this app's POS
  petpooja: boolean // bills with Petpooja (on its own, or alongside this POS)
  address: string; phone: string; fssai: string
}
export type PosConfig = {
  gstMode: GstMode | null // null until an admin chooses: no bills before that
  gstRate: number | null // hundredths of a percent, CGST + SGST together (500 = 5%)
  sac: string
  roundOff: boolean // round the bill to the nearest rupee
  business: string; gstin: string; footer: string
  paper: 58 | 80 // receipt width, mm
  kitchenSlip: boolean
  maxDiscount: number // largest discount a cashier can give, hundredths of a percent of the food (0 = no discounts)
  outlets: Record<string, PosOutlet>
  menu: PosItem[]
}

export const PAY_MODES = ['cash', 'upi', 'card'] as const
export type PayMode = (typeof PAY_MODES)[number]
export type Payments = Record<PayMode, number>
export type OrderType = 'dinein' | 'takeaway'
/** Where the order came from. App orders are paid to the app, which owes the money to us until it settles. */
export const CHANNELS = ['counter', 'swiggy', 'zomato', 'rapido'] as const
export type Channel = (typeof CHANNELS)[number]
export const CHANNEL_NAME: Record<Channel, string> = { counter: 'Counter', swiggy: 'Swiggy', zomato: 'Zomato', rapido: 'Rapido' }
export type BillItem = { id: string; name: string; price: number; qty: number; container?: number } // container: per piece, as it was when billed
// items: food as priced · parcel: container charges as priced (takeaway) · taxable: food + containers without GST,
// of which container is the containers' part · GST is on the whole taxable value · discount: off the food, as priced,
// and discountExcl: what it takes off the taxable value (taxable is after the discount).
export type Totals = { items: number; parcel: number; discount: number; discountExcl: number; taxable: number; container: number; cgst: number; sgst: number; roundOff: number; total: number }

export type PosBill = {
  no: string // e.g. B101-2627-000001
  cart: string // one per sale, so a sale can't be saved twice
  branch: string
  register: number // which billing device at the outlet
  token: string // e.g. 1-12: device 1, 12th bill of its day
  date: string // yyyy-mm-dd, India
  at: string // ISO time
  by: string // who billed
  shift?: string // the cashier's shift it was billed in (bills from before shifts have none)
  type: OrderType
  channel: Channel // counter, or the app the order came through
  orderRef: string // the app's order number (app orders)
  discountNote: string // why a discount was given
  lines: BillItem[]
  gstMode: GstMode; gstRate: number; rounded: boolean // as they were when the bill was made
  totals: Totals
  pay: Payments
  given: number // cash handed over (0 if not noted)
  seller: { business: string; gstin: string; address: string; phone: string; fssai: string; sac: string; footer: string }
}

/** GST on outlet sales: 5%, as 2.5% CGST + 2.5% SGST. Used unless an admin saves a different rate. */
export const DEFAULT_GST_RATE = 500

export const blankOutlet = (): PosOutlet => ({ own: false, petpooja: false, address: '', phone: '', fssai: '' })
export const blankConfig = (): PosConfig => ({
  gstMode: null, gstRate: DEFAULT_GST_RATE, sac: '', roundOff: true, business: '', gstin: '', footer: 'Thank you. Visit again!',
  paper: 80, kitchenSlip: false, maxDiscount: 0, outlets: {}, menu: [],
})

/** Bill numbers have room for two characters of outlet code. */
export const isOutlet = (b: unknown): b is string => typeof b === 'string' && /^[A-Z][A-Z0-9]$/.test(b) && b !== 'CK' && b !== 'HO'

/* ---------- Dates and bill numbers ---------- */

/** The date in India at a moment, whatever the device's time zone. */
export const indiaDate = (at: Date | string) => new Date(new Date(at).getTime() + 330 * 60_000).toISOString().slice(0, 10)

/** Financial year of a date: 2026-11-30 -> 2627. */
export function fyOf(date: string) {
  const y = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0)
  return String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0')
}

export const MAX_REGISTERS = 99
const MAX_SEQ = 999_999

/**
 * GST bill numbers: at most 16 characters, in order, never repeated in a financial year; separate series are allowed.
 * Each billing device has its own series, so it can keep billing without internet. B101-2627-000001 is exactly 16.
 */
export function billNo(branch: string, register: number, date: string, seq: number) {
  if (!isOutlet(branch) || register < 1 || register > MAX_REGISTERS || seq < 1 || seq > MAX_SEQ) throw new Error('No bill number is available for this device.')
  return `${branch}${String(register).padStart(2, '0')}-${fyOf(date)}-${String(seq).padStart(6, '0')}`
}

/* ---------- Money ---------- */

/** Divide and round half up, using whole numbers only. */
const roundDiv = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d))
/** Round off to whole rupees (amounts in paise): 50 paise or less goes down, more than 50 paise goes up. ₹7.37 → ₹7, ₹7.50 → ₹7, ₹7.51 → ₹8. */
export const wholeRupees = (paise: number) => { const r = Math.floor(paise / 100); return (paise - r * 100 > 50 ? r + 1 : r) * 100 }

/**
 * CGST and SGST are worked out as two equal halves of the rate, on food and parcel containers together
 * (containers are charged on takeaway bills only, and taxed like the food they carry).
 */
export function totalsFor(lines: Pick<BillItem, 'price' | 'qty' | 'container'>[], gstMode: GstMode, gstRate: number, rounded: boolean, takeaway = false, discount = 0): Totals {
  const items = lines.reduce((s, l) => s + l.price * l.qty, 0)
  const parcel = takeaway ? lines.reduce((s, l) => s + (l.container ?? 0) * l.qty, 0) : 0
  discount = Math.min(Math.max(0, discount), items) // off the food only, never the containers
  const gross = items - discount + parcel
  const half = roundDiv(gross * gstRate, gstMode === 'included' ? 2 * (10_000 + gstRate) : 20_000)
  const taxable = gstMode === 'included' ? gross - 2 * half : gross
  // The containers' share of the taxable value (prices with GST: in proportion; GST added: as priced).
  const container = !parcel ? 0 : gstMode === 'included' ? roundDiv(parcel * taxable, gross) : parcel
  const exact = taxable + 2 * half
  const total = rounded ? wholeRupees(exact) : exact
  // The discount's taxable part: the food's taxable value without the discount, less what it is with it.
  let discountExcl = 0
  if (discount) { const t0 = totalsFor(lines, gstMode, gstRate, rounded, takeaway, 0); discountExcl = (t0.taxable - t0.container) - (taxable - container) }
  return { items, parcel, discount, discountExcl, taxable, container, cgst: half, sgst: half, roundOff: total - exact, total }
}

/** A discount typed as a percentage (hundredths) of the food, in paise, rounded half up. */
export const percentOf = (paise: number, hundredths: number) => roundDiv(paise * hundredths, 10_000)

/**
 * Each line's amount without GST. They always add up exactly to the bill's taxable value: when prices include GST,
 * paise lost to rounding go to the lines that lost the most.
 */
export function exclAmounts(lines: Pick<BillItem, 'price' | 'qty'>[], t: Pick<Totals, 'items' | 'taxable'> & { container?: number; discountExcl?: number }): number[] {
  if (!t.items) return lines.map(() => 0)
  // The food's taxable value before any discount: containers and the discount are shown on their own lines.
  const food = t.taxable - (t.container ?? 0) + (t.discountExcl ?? 0)
  const exact = lines.map((l) => l.price * l.qty * food)
  const out = exact.map((n) => Math.floor(n / t.items))
  const left = food - out.reduce((s, n) => s + n, 0)
  exact.map((n, i) => ({ i, lost: n % t.items })).sort((a, b) => b.lost - a.lost || a.i - b.i).slice(0, left).forEach(({ i }) => { out[i]++ })
  return out
}

/** Rupees typed by a person -> paise, or null if it isn't a proper amount. */
export function toPaise(text: string): number | null {
  const m = text.trim().replace(/,/g, '').match(/^(\d{1,7})(?:\.(\d{1,2}))?$/)
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null
}

/* ---------- Settings ---------- */

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const whole = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const MAX_PRICE = 10_000_000 // ₹1,00,000

/** Settings sent by an admin, cleaned up. Returns what's wrong as text if they can't be used. */
export function cleanConfig(input: unknown): PosConfig | string {
  if (!isObj(input)) return 'The POS settings could not be read.'
  const out = blankConfig()
  if (input.gstMode === 'included' || input.gstMode === 'added') out.gstMode = input.gstMode
  if (input.gstRate !== null && input.gstRate !== undefined) {
    if (!whole(input.gstRate, 1, 4000)) return 'The GST rate must be between 0.01% and 40%.'
    out.gstRate = input.gstRate
  }
  out.sac = str(input.sac, 8)
  out.roundOff = input.roundOff !== false
  out.business = str(input.business, 80)
  out.gstin = str(input.gstin, 15).toUpperCase()
  if (out.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(out.gstin)) return 'The GSTIN does not look right.'
  out.footer = str(input.footer, 120)
  out.paper = input.paper === 58 ? 58 : 80
  out.kitchenSlip = input.kitchenSlip === true
  if (input.maxDiscount !== undefined && input.maxDiscount !== null) {
    if (!whole(input.maxDiscount, 0, 10_000)) return 'The largest discount must be between 0% and 100%.'
    out.maxDiscount = input.maxDiscount
  }
  if (isObj(input.outlets)) {
    for (const [b, v] of Object.entries(input.outlets)) {
      if (!isOutlet(b) || !isObj(v)) continue
      out.outlets[b] = { own: v.own === true, petpooja: v.petpooja === true, address: str(v.address, 200), phone: str(v.phone, 20), fssai: str(v.fssai, 14) }
    }
  }
  if (!Array.isArray(input.menu) || input.menu.length > 500) return 'The menu can have up to 500 items.'
  const ids = new Set<string>()
  for (const v of input.menu as unknown[]) {
    if (!isObj(v)) return 'A menu item could not be read.'
    const id = str(v.id, 40), name = str(v.name, 80)
    if (!id || ids.has(id)) return 'Two menu items have the same ID. Reload the page and try again.'
    if (!name) return 'Every menu item needs a name.'
    if (!whole(v.price, 1, MAX_PRICE)) return `${name} needs a price above ₹0.`
    if (v.container !== undefined && !whole(v.container, 0, MAX_PRICE)) return `${name}: the parcel charge must be ₹0 or more.`
    if (v.appPrice !== undefined && v.appPrice !== 0 && !whole(v.appPrice, 1, MAX_PRICE)) return `${name}: the app price must be above ₹0, or left empty.`
    ids.add(id)
    const outlets: PosItem['outlets'] = {}
    if (isObj(v.outlets)) {
      for (const [b, o] of Object.entries(v.outlets)) {
        if (!isOutlet(b) || !isObj(o)) continue
        if (o.price !== undefined && !whole(o.price, 1, MAX_PRICE)) return `${name} needs a price above ₹0 at every outlet.`
        if (o.price !== undefined || o.off === true) outlets[b] = { ...(o.price !== undefined && { price: o.price as number }), ...(o.off === true && { off: true }) }
      }
    }
    out.menu.push({ id, name, category: str(v.category, 40) || 'Other', price: v.price, ...(v.container ? { container: v.container as number } : {}), ...(v.appPrice ? { appPrice: v.appPrice as number } : {}), active: v.active !== false, outlets })
  }
  return out
}

/** What an outlet sells, at its own prices (app orders at the app price, where one is set). */
export const menuFor = (c: PosConfig, branch: string, channel: Channel = 'counter'): PosItem[] =>
  c.menu.filter((i) => i.active && !i.outlets[branch]?.off).map((i) => ({ ...i, price: (channel !== 'counter' && i.appPrice) || (i.outlets[branch]?.price ?? i.price) }))

/** Everything that still has to be set up before an outlet can bill. Empty = ready. */
export function missingSetup(c: PosConfig | null, branch: string): string[] {
  if (!c) return ['POS settings']
  const o = c.outlets[branch]
  return [
    !o?.own && 'Our POS turned on for this outlet',
    !c.gstMode && 'Whether menu prices include GST',
    !c.gstRate && 'GST rate',
    !c.business && 'Business name',
    !c.gstin && 'GSTIN',
    !o?.address && 'This outlet’s address',
    !menuFor(c, branch).length && 'At least one menu item sold here',
  ].filter((x): x is string => !!x)
}

/* ---------- Checking a bill ---------- */

/**
 * A bill as it will be stored, or what's wrong with it as text. Prices aren't compared with today's menu:
 * a bill made offline keeps the prices the customer paid.
 */
export function cleanBill(input: unknown): PosBill | string {
  if (!isObj(input) || !isObj(input.pay) || !isObj(input.totals) || !isObj(input.seller) || !Array.isArray(input.lines)) return 'The bill could not be read.'
  const { branch, register, gstMode, gstRate } = input
  if (!isOutlet(branch) || !whole(register, 1, MAX_REGISTERS)) return 'The outlet or device is not valid.'
  const when = new Date(String(input.at))
  if (Number.isNaN(when.getTime()) || when.toISOString() !== input.at) return 'The bill time is not valid.'
  const date = indiaDate(when)
  if (input.date !== date) return 'The bill date does not match its time.'
  const no = String(input.no)
  const seq = Number(no.slice(-6))
  if (!whole(seq, 1, MAX_SEQ) || no !== billNo(branch, register, date, seq)) return 'The bill number does not match its outlet, device and year.'
  if ((gstMode !== 'included' && gstMode !== 'added') || !whole(gstRate, 1, 4000)) return 'The bill has no GST setting.'
  if (!input.lines.length || input.lines.length > 200) return 'A bill needs between 1 and 200 items.'
  const lines: BillItem[] = []
  for (const l of input.lines as unknown[]) {
    if (!isObj(l) || !str(l.name, 80) || !whole(l.qty, 1, 999) || !whole(l.price, 1, MAX_PRICE)) return 'An item on the bill is not valid.'
    if (l.container !== undefined && !whole(l.container, 0, MAX_PRICE)) return 'A parcel charge on the bill is not valid.'
    lines.push({ id: str(l.id, 40), name: str(l.name, 80), price: l.price, qty: l.qty, ...(l.container ? { container: l.container as number } : {}) })
  }
  const rounded = input.rounded === true
  const shift = input.shift === undefined || input.shift === '' ? '' : String(input.shift)
  if (shift && !SHIFT_ID.test(shift)) return 'The bill’s shift is not valid.'
  // Bills from before app orders and discounts were added are counter bills without a discount.
  const channel: Channel = input.channel === undefined ? 'counter' : (CHANNELS as readonly unknown[]).includes(input.channel) ? (input.channel as Channel) : ('' as Channel)
  if (!channel) return 'The bill’s order source is not valid.'
  const type: OrderType = input.type === 'takeaway' ? 'takeaway' : 'dinein'
  if (channel !== 'counter' && type !== 'takeaway') return 'App orders are parcels (takeaway).'
  const sent = input.totals
  const discount = sent.discount ?? 0
  const items = lines.reduce((s, l) => s + l.price * l.qty, 0)
  if (!whole(discount, 0, items)) return 'The discount can’t be more than the food.'
  const discountNote = str(input.discountNote, 120)
  if (discount && !discountNote) return 'A discount needs a reason.'
  // Worked out again here (on the server too): the containers, the discount and the GST can't be changed on the way.
  const totals = totalsFor(lines, gstMode, gstRate, rounded, type === 'takeaway', discount)
  // Bills made before parcel charges existed have no parcel / container figures: they count as 0.
  if ((Object.keys(totals) as (keyof Totals)[]).some((k) => (sent[k] ?? 0) !== totals[k])) return 'The bill total does not add up.'
  if (totals.total <= 0) return 'The bill total must be more than ₹0.'
  const { cash, upi, card } = input.pay
  const given = input.given
  if (channel !== 'counter') {
    // The customer paid the app: nothing is taken at the counter.
    if (cash !== 0 || upi !== 0 || card !== 0 || given !== 0) return `${CHANNEL_NAME[channel]} orders are paid to ${CHANNEL_NAME[channel]}, not at the counter.`
  } else {
    if (!whole(cash, 0, totals.total) || !whole(upi, 0, totals.total) || !whole(card, 0, totals.total) || cash + upi + card !== totals.total) return 'The payments do not add up to the bill total.'
    if (!whole(given, 0, 1_000_000_000) || (given > 0 && given < cash)) return 'The cash received is less than the cash due.'
  }
  const orderRef = channel === 'counter' ? '' : str(input.orderRef, 40)
  const s = input.seller
  const cart = str(input.cart, 60), token = str(input.token, 12)
  if (!cart || !token) return 'The bill could not be read.'
  return {
    no, cart, branch, register, token, date, at: when.toISOString(), by: str(input.by, 120), ...(shift ? { shift } : {}),
    type, channel, orderRef, discountNote, lines, gstMode, gstRate, rounded, totals, pay: { cash, upi, card }, given,
    seller: {
      business: str(s.business, 80), gstin: str(s.gstin, 15), address: str(s.address, 200), phone: str(s.phone, 20),
      fssai: str(s.fssai, 14), sac: str(s.sac, 8), footer: str(s.footer, 120),
    },
  }
}

/* ---------- Cashier shifts ---------- */

// A shift is one cashier's stretch at one billing device: started, billed in, then closed by typing the cash counted
// in the drawer. The count is blind: the cashier isn't shown what the drawer should hold. The cash stays in the drawer
// between shifts, so a shift carries on from the last count; only the day's first shift on a device types its opening cash.
export const SHIFT_ID = /^[0-9a-f-]{36}$/
const MAX_CASH = 1_000_000_000 // paise: ₹1 crore in one drawer is surely a typing mistake

export type PosShift = {
  id: string // made on the device
  branch: string; register: number
  date: string // India date the shift started
  openedAt: string; by: string // who started it: their bills are the shift's
  opening: number | null // paise counted at the start; null = carried on from the last count on this device
  closedAt: string | null; closedBy: string | null // the cashier, or a manager closing it for them
  counted: number | null // paise in the drawer at the close, as counted
  note: string
}

/** A shift as sent by a device, checked. Returns what's wrong as text if it can't be used. */
export function cleanShift(input: unknown): PosShift | string {
  if (!isObj(input) || typeof input.id !== 'string' || !SHIFT_ID.test(input.id)) return 'The shift could not be read.'
  const { branch, register } = input
  if (!isOutlet(branch) || !whole(register, 1, MAX_REGISTERS)) return 'The outlet or device is not valid.'
  const opened = new Date(String(input.openedAt))
  if (Number.isNaN(opened.getTime()) || opened.toISOString() !== input.openedAt) return 'The shift’s start time is not valid.'
  const date = indiaDate(opened)
  if (input.date !== date) return 'The shift’s date does not match its start time.'
  const by = str(input.by, 120)
  if (!by) return 'The shift has no cashier.'
  const opening = input.opening ?? null
  if (opening !== null && !whole(opening, 0, MAX_CASH)) return 'The opening cash is not valid.'
  let closedAt: string | null = null, closedBy: string | null = null, counted: number | null = null
  if (input.closedAt != null) {
    const closed = new Date(String(input.closedAt))
    if (Number.isNaN(closed.getTime()) || closed.toISOString() !== input.closedAt || closed < opened) return 'The shift’s close time is not valid.'
    closedAt = input.closedAt as string
    closedBy = str(input.closedBy, 120)
    if (!closedBy) return 'The shift has no one closing it.'
    if (!whole(input.counted, 0, MAX_CASH)) return 'Enter the cash counted in the drawer.'
    counted = input.counted as number
  } else if (input.counted != null || input.closedBy != null) return 'The shift could not be read.'
  return { id: input.id, branch, register, date, openedAt: input.openedAt as string, by, opening, closedAt, closedBy, counted, note: str(input.note, 200) }
}
