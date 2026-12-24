import './setup'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALL_BRANCHES, BRANCHES, RESTAURANTS, branchName, setBranchScope } from '../src/data/mock'
import { applyHotel, cacheHotel, cachedHotel, hotelHas, hotelOpens, type HotelInfo } from '../src/data/hotel'
import { companyDefaults } from '../src/data/company'
import { outlets } from '../src/data/pnl'

// The app working for one hotel at a time (data/hotel.ts): its outlets fill every branch list, and the modules
// PRISIM switched off are hidden. Without hotel details (demo copies) it is BTI with everything.

const annapurna: HotelInfo = {
  id: 'annapurna', name: 'Annapurna Hotels', city: 'Mysuru', legalName: 'Annapurna Foods Pvt Ltd', gstin: '29ABCDE1234F1Z5',
  outlets: [{ id: 'CK', name: 'Kitchen' }, { id: 'A1', name: 'Saraswathipuram' }, { id: 'A2', name: 'Kuvempunagar' }],
  modules: ['accounting', 'sales', 'gst'],
}

test('with no hotel details, the app is BTI with every module (demo copies)', () => {
  applyHotel(null)
  assert.equal(ALL_BRANCHES.length, 10)
  assert.equal(branchName('B1'), 'Chandra Layout')
  assert.equal(RESTAURANTS[0].name, "Brahmins' Thatte Idli")
  assert.ok(hotelHas('salary') && hotelOpens('/admin/pos') && hotelOpens('/admin/accounting/swiggy'))
  assert.equal(companyDefaults('2026-12-24').gstin, '29AAQFP6766L1Z5')
})

test("another hotel's outlets replace BTI's everywhere, also in lists read later", () => {
  setBranchScope(null)
  applyHotel(annapurna)
  assert.deepEqual(ALL_BRANCHES.map((b) => b.id), ['CK', 'A1', 'A2'])
  assert.deepEqual(BRANCHES.map((b) => b.name), ['Kitchen', 'Saraswathipuram', 'Kuvempunagar'])
  assert.equal(ALL_BRANCHES[1].city, 'Mysuru')
  assert.equal(branchName('B1'), 'B1', "BTI's outlet names are gone")
  assert.deepEqual(outlets().map((b) => b.id), ['A1', 'A2'])
  assert.equal(RESTAURANTS[0].name, 'Annapurna Hotels')
  assert.deepEqual(RESTAURANTS[0].branches, ['A1', 'A2'])
  // An outlet login still sees only its own outlet.
  setBranchScope('A2')
  assert.deepEqual(BRANCHES.map((b) => b.id), ['A2'])
  setBranchScope(null)
})

test('modules switched off are hidden: by permission module and by page', () => {
  applyHotel(annapurna)
  assert.ok(hotelHas('accounts') && hotelHas('sales') && hotelHas('settings') && hotelHas('users'))
  assert.ok(!hotelHas('salary') && !hotelHas('deductions') && !hotelHas('indent') && !hotelHas('ocr') && !hotelHas('purchase') && !hotelHas('expenses'))
  assert.ok(!hotelOpens('/admin/pos'), 'POS is off')
  assert.ok(!hotelOpens('/admin/pos/setup'))
  assert.ok(hotelOpens('/admin/pos/gstr1'), 'GSTR-1 belongs to GST, which is on')
  assert.ok(hotelOpens('/admin/accounting/containers'))
  assert.ok(!hotelOpens('/admin/accounting/swiggy') && !hotelOpens('/admin/online-orders'), 'aggregators off')
  assert.ok(hotelOpens('/admin/accounting/tally') && hotelOpens('/admin'), 'pages of no module stay open')
  assert.ok(hotelOpens('/admin/position'), "a path that only starts like /admin/pos isn't the POS")
})

test("the first company details come from the hotel's own", () => {
  applyHotel(annapurna)
  const c = companyDefaults('2026-12-24')
  assert.deepEqual([c.name, c.mailingName, c.gstin, c.pan, c.state], ['Annapurna Foods Pvt Ltd', 'Annapurna Hotels', '29ABCDE1234F1Z5', 'ABCDE1234F', 'Karnataka'])
  applyHotel({ ...annapurna, gstin: '', legalName: '' })
  const d = companyDefaults('2026-12-24')
  assert.deepEqual([d.name, d.gstin, d.pan, d.state], ['Annapurna Hotels', '', '', ''])
})

test("BTI's own outlet list keeps each outlet's details, and the hotel is kept per login for offline starts", () => {
  applyHotel({ id: 'bti', name: "Brahmins' Thatte Idli", outlets: [{ id: 'CK', name: 'Central Kitchen' }, { id: 'B1', name: 'Chandra Layout' }], modules: null })
  assert.equal(ALL_BRANCHES[1].city, 'Bengaluru')
  assert.ok(hotelOpens('/admin/pos'), 'no module list: everything')
  cacheHotel('user-1', annapurna)
  assert.deepEqual(cachedHotel('user-1'), annapurna)
  assert.equal(cachedHotel('user-2'), null)
  applyHotel(null)
})
