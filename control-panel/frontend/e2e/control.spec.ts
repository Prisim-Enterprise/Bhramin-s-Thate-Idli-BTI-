import { expect, test, type Page } from '@playwright/test'

// On the demo copy the records are kept in the browser the same way they wait to be sent to the database,
// so "saved, then still there after a reload" checks each page really stores its changes.

async function openAsAdmin(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open as admin (demo)' }).click()
  await expect(page).toHaveURL(/\/control/)
}
function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => void d.accept())
  return errors
}

const PAGES = ['hotels', 'hotels/new', 'hotels/bti', '', 'app', 'restaurants', 'branches', 'kitchen', 'sales', 'expenses', 'ocr', 'purchases', 'deductions', 'salary', 'users', 'roles', 'activity', 'flow', 'integrations']

test('every Control Panel page opens, and none says it is sample only', async ({ page }) => {
  const errors = watchErrors(page)
  await openAsAdmin(page)
  const broken: string[] = []
  for (const p of PAGES) {
    const before = errors.length
    await page.goto('/control/' + p)
    await page.waitForLoadState('load')
    await page.waitForTimeout(300)
    const text = (await page.locator('main').innerText().catch(() => '')).trim()
    if (errors.length > before) broken.push(`${p}: ${errors.slice(before).join(' | ')}`)
    else if (!text) broken.push(`${p}: blank`)
    else if (/page not found/i.test(text)) broken.push(`${p}: page not found`)
    else if (/changes here are not saved/i.test(text)) broken.push(`${p}: still sample only`)
  }
  expect(broken, broken.join('\n')).toEqual([])
})

test('Branches & Integrations: details, store ID and switches are saved', async ({ page }) => {
  const errors = watchErrors(page)
  await openAsAdmin(page)
  await page.goto('/control/branches')
  await page.getByRole('row', { name: /Chandra Layout/ }).click()
  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByLabel('Street address').fill('80 Feet Road')
  await page.getByLabel('Phone').fill('080 5550 1234')
  await page.getByLabel('Manager').fill('Ravi Kumar')
  await page.getByRole('button', { name: 'Save details' }).click()

  const swiggyId = page.getByLabel('Swiggy store ID')
  await swiggyId.fill('261381')
  await swiggyId.blur()
  await page.getByRole('switch', { name: 'Swiggy for Chandra Layout' }).click()
  await page.getByRole('switch', { name: 'Bill OCR for Chandra Layout' }).click()
  await page.getByRole('switch', { name: 'Tally Prime export' }).click()

  await page.reload()
  await page.getByRole('row', { name: /Chandra Layout/ }).click()
  await expect(page.locator('main')).toContainText('80 Feet Road')
  await expect(page.locator('main')).toContainText('Ravi Kumar')
  await expect(page.getByLabel('Swiggy store ID')).toHaveValue('261381')
  await expect(page.getByRole('switch', { name: 'Swiggy for Chandra Layout' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('switch', { name: 'Bill OCR for Chandra Layout' })).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('switch', { name: 'Tally Prime export' })).toHaveAttribute('aria-checked', 'true')

  // The same details show on Restaurants & Branches.
  await page.goto('/control/restaurants')
  await expect(page.locator('main')).toContainText('Manager: Ravi Kumar')
  expect(errors).toEqual([])
})

test('Restaurants: name and GSTIN are saved, and a wrong GSTIN is refused', async ({ page }) => {
  const errors = watchErrors(page)
  await openAsAdmin(page)
  await page.goto('/control/restaurants')
  await page.getByRole('button', { name: /^Edit Brahmins/ }).click()
  await page.getByLabel('GSTIN').fill('12345')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('does not look right')
  await page.getByLabel('GSTIN').fill('29AAQFP6766L1Z5')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.reload()
  await expect(page.locator('main')).toContainText('29AAQFP6766L1Z5')
  expect(errors).toEqual([])
})

test('Purchases: approval rules are saved and a vendor is added to the ledgers', async ({ page }) => {
  const errors = watchErrors(page)
  await openAsAdmin(page)
  await page.goto('/control/purchases')
  await page.getByLabel('Branch manager can approve PO up to (₹)').fill('15000')
  await page.getByRole('button', { name: 'Save rules' }).click()
  await page.getByRole('button', { name: 'Add vendor' }).click()
  await page.getByLabel('Vendor name').fill('Sri Test Traders')
  await page.getByLabel('Credit days').fill('15')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.reload()
  await expect(page.getByLabel('Branch manager can approve PO up to (₹)')).toHaveValue('15000')
  await expect(page.locator('main')).toContainText('Sri Test Traders')
  expect(errors).toEqual([])
})

test('Integrations & AI: switches are saved', async ({ page }) => {
  const errors = watchErrors(page)
  await openAsAdmin(page)
  await page.goto('/control/integrations')
  await page.getByRole('listitem').filter({ hasText: 'WhatsApp alerts' }).getByRole('button', { name: 'Turn on' }).click()
  await page.getByRole('switch', { name: 'Demand forecast' }).click()
  await page.reload()
  await expect(page.getByRole('listitem').filter({ hasText: 'WhatsApp alerts' }).getByRole('button', { name: 'Turn off' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Demand forecast' })).toHaveAttribute('aria-checked', 'true')
  expect(errors).toEqual([])
})

test('Deductions and Salary: rules, staff and a month approved then paid', async ({ page }) => {
  const errors = watchErrors(page)
  await openAsAdmin(page)
  await page.goto('/control/deductions')
  await page.getByLabel('Professional Tax').fill('250')
  await page.getByRole('button', { name: 'Save rules' }).click()
  await page.reload()
  await expect(page.getByLabel('Professional Tax')).toHaveValue('250')

  await page.goto('/control/salary')
  await page.getByLabel('Payroll month').fill('2026-11')
  await page.getByRole('button', { name: 'Add staff' }).click()
  await page.getByLabel('Staff name').fill('Lakshmi')
  await page.getByLabel('Staff branch').selectOption({ label: 'Chandra Layout' })
  await page.getByLabel('Basic (₹ / month)').fill('14000')
  await page.getByLabel('HRA (₹ / month)').fill('3000')
  await page.getByLabel('Advance to recover (₹)').fill('1000')
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  // Gross 17,000: PF 12% of 14,000 = 1,680; ESI 0.75% = 127.5 → 128; PT 250; advance 1,000. Net = 13,942.
  const register = page.locator('main table').first()
  await expect(register).toContainText('Lakshmi')
  await expect(register).toContainText('13,942')
  await page.getByRole('button', { name: 'Approve payroll' }).click()
  await page.getByRole('button', { name: 'Mark as paid' }).click()

  await page.reload()
  await page.getByLabel('Payroll month').fill('2026-11')
  await expect(page.locator('main')).toContainText('paid')
  await expect(page.locator('main table').first()).toContainText('13,942')
  // The advance recovered is cleared from Lakshmi once paid.
  await expect(page.locator('main table').last().getByRole('row', { name: /Lakshmi/ })).not.toContainText('1,000')

  await page.goto('/control/deductions')
  await expect(page.locator('main')).toContainText('No advances to recover')
  expect(errors).toEqual([])
})

test('Hotels: add a hotel with outlets, modules and its admin; it waits for setup, and its details can be changed', async ({ page }) => {
  const errors = watchErrors(page)
  await openAsAdmin(page)
  await page.getByRole('link', { name: 'Hotels', exact: true }).click()
  await expect(page.getByRole('row', { name: /Brahmins' Thatte Idli/ })).toContainText('Active')
  await expect(page.getByRole('row', { name: /Brahmins' Thatte Idli/ })).toContainText('10 of 10')

  await page.getByRole('button', { name: 'Add a hotel' }).click()
  await page.getByLabel('Hotel name').fill('Hotel Annapurna')
  await expect(page.getByLabel('Hotel code')).toHaveValue('annapurna')
  await page.getByLabel('City').fill('Mysuru')
  await page.getByLabel('GSTIN').fill('12345')
  await page.getByLabel('Outlet 2 name').fill('Saraswathipuram')
  await page.getByLabel('Admin name').fill('Meena')
  await page.getByLabel('Admin email').fill('meena@annapurna.test')
  await page.getByRole('button', { name: 'Add the hotel' }).click()
  await expect(page.getByRole('alert')).toContainText('GSTIN')
  await page.getByLabel('GSTIN').fill('29ABCDE1234F1Z5')
  await page.getByRole('switch', { name: 'Salary & deductions' }).click()
  await page.getByRole('switch', { name: 'POS billing' }).click()
  await expect(page.getByRole('switch', { name: 'Accounting' })).toBeDisabled()
  await page.getByRole('button', { name: 'Add the hotel' }).click()

  // Its page: the admin's sign-in, and the one command that finishes the setup.
  await expect(page).toHaveURL(/\/control\/hotels\/annapurna$/)
  await expect(page.locator('main')).toContainText('meena@annapurna.test')
  await expect(page.locator('main')).toContainText('npm run add-hotel -- annapurna')
  await expect(page.locator('main')).toContainText('Being set up')
  await expect(page.locator('main')).toContainText('Modules (8 of 10)')

  // Change a module and the details; both are kept and logged.
  await page.getByRole('switch', { name: 'POS billing' }).click()
  await page.getByRole('button', { name: 'Save modules' }).click()
  await expect(page.getByRole('status')).toContainText('Modules saved')
  await page.getByLabel('Phone').fill('0821 555 0101')
  await page.getByRole('button', { name: 'Save details' }).click()
  await page.reload()
  await expect(page.locator('main')).toContainText('Modules (9 of 10)')
  await expect(page.getByLabel('Phone')).toHaveValue('0821 555 0101')
  await expect(page.locator('main')).not.toContainText('Hotel added') // the password is shown once only

  // On the list, waiting for setup; it can't be picked to work in until then.
  await page.goto('/control/hotels')
  await expect(page.getByRole('row', { name: /Hotel Annapurna/ })).toContainText('Being set up')
  await expect(page.getByRole('row', { name: /Hotel Annapurna/ }).getByRole('button', { name: 'Work in this hotel' })).toHaveCount(0)
  await expect(page.getByLabel('Hotel being worked on').locator('option')).toHaveText(["Brahmins' Thatte Idli"])

  // The same code can't be used twice.
  await page.goto('/control/hotels/new')
  await page.getByLabel('Hotel name').fill('Annapurna')
  await page.getByLabel('Outlet 2 name').fill('Two')
  await page.getByLabel('Admin email').fill('x@annapurna.test')
  await page.getByRole('button', { name: 'Add the hotel' }).click()
  await expect(page.getByRole('alert')).toContainText('already a hotel')
  expect(errors).toEqual([])
})

test('Hotels: a hotel is suspended and reactivated from its page', async ({ page }) => {
  const errors = watchErrors(page)
  await openAsAdmin(page)
  await page.goto('/control/hotels/bti')
  await expect(page.locator('main')).toContainText('Outlets (10)')
  await page.getByRole('button', { name: 'Suspend' }).click()
  await expect(page.getByRole('status')).toContainText('is suspended')
  await expect(page.getByRole('button', { name: 'Reactivate' })).toBeVisible()
  await page.getByRole('button', { name: 'Reactivate' }).click()
  await expect(page.getByRole('status')).toContainText('active again')
  expect(errors).toEqual([])
})
