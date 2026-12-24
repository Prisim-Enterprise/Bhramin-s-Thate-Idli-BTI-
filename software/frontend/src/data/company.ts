import { cloudStore } from './cloudStore'
import { currentHotel } from './hotel'

// The company, as in Tally's Company Creation. One company; each outlet is a cost centre.

export type Company = {
  id: 'main'
  name: string
  mailingName: string
  address: string
  state: string
  country: string
  pincode: string
  phone: string
  email: string
  gstin: string
  pan: string
  gstRegType: 'Regular' | 'Composition'
  fyFrom: string // financial year beginning from (yyyy-mm-dd)
  booksFrom: string // books beginning from (yyyy-mm-dd)
  updatedBy: string
  updatedAt: string
}

const store = cloudStore<Company>('prisim.company', { kind: 'company', idOf: (c) => c.id })
export const useCompany = (): Company | null => store.use()[0] ?? null
export const saveCompany = (c: Company) => store.set([c])

/** 1 April of the financial year a date falls in. */
export function fyStartOf(date: string) {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7))
  return `${m >= 4 ? y : y - 1}-04-01`
}
export const fyEndOf = (from: string) => `${Number(from.slice(0, 4)) + 1}-03-31`

// The state each GSTIN starts with (its first two digits).
const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana',
  '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland',
  '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
}

/**
 * Starting values for the first Company Creation: from the hotel's details as PRISIM recorded them in the Control Panel
 * (legal name, GSTIN, address, phone). Without them (demo copies), BTI's own, from its GST and Zomato records.
 */
export function companyDefaults(today: string): Omit<Company, 'updatedBy' | 'updatedAt'> {
  const fy = fyStartOf(today)
  const h = currentHotel()
  const gstin = h ? (h.gstin ?? '') : '29AAQFP6766L1Z5'
  return {
    id: 'main',
    name: h ? h.legalName || h.name : 'PEP Hospitality and Services LLP',
    mailingName: h ? h.name : "Brahmins' Thatte Idli",
    address: h?.address ?? '',
    state: GST_STATES[gstin.slice(0, 2)] ?? '',
    country: 'India',
    pincode: '',
    phone: h?.phone ?? '',
    email: '',
    gstin,
    pan: gstin.length === 15 ? gstin.slice(2, 12) : '',
    gstRegType: 'Regular',
    fyFrom: fy,
    booksFrom: fy,
  }
}

/** GSTIN: 2-digit state, 10-character PAN, entity number, Z, check character. */
export const gstinOk = (g: string) => !g || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g.trim().toUpperCase())
export const panOk = (p: string) => !p || /^[A-Z]{5}\d{4}[A-Z]$/.test(p.trim().toUpperCase())
