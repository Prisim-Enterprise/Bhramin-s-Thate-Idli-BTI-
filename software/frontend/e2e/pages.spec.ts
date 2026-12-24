import { expect, test } from '@playwright/test'
import { signIn, watchErrors } from './helpers'

// Every screen opens for an Admin without crashing and without the "Page not found" fallback.
const PAGES = [
  '', 'branches', 'accounting', 'kitchen', 'accounting/bills', 'accounting/entry', 'accounting/costing', 'accounting/sales',
  'accounting/expenses', 'accounting/purchases', 'accounting/vendors', 'accounting/salary', 'accounting/deductions',
  'accounting/books', 'accounting/tally', 'accounting/mobikwik', 'accounting/swiggy', 'accounting/zomato', 'accounting/rapido',
  'accounting/reconcile', 'accounting/documents', 'accounting/containers', 'accounting/odc', 'accounting/pos-books',
  'accounting/ck-cash', 'accounting/provisions', 'accounting/sales-entry', 'accounting/aggregator', 'accounting/weekly-statement',
  'accounting/pnl', 'kitchen/centre', 'kitchen/indents', 'kitchen/storage', 'kitchen/purchase-orders', 'pos', 'pos/setup',
  'pos/food-cost', 'pos/gstr1', 'live-orders', 'online-orders', 'store-actions', 'petty-expenses', 'misk', 'menu',
  'inventory/items', 'inventory/stock', 'inventory/closing', 'inventory/po-approval', 'inventory/pending-purchases',
  'marketing', 'reports', 'management', 'crm',
]

test('every Admin screen opens without an error', async ({ page }) => {
  test.setTimeout(240_000) // 50+ screens
  const errors = watchErrors(page)
  await signIn(page, 'Admin')
  const broken: string[] = []
  for (const p of PAGES) {
    const before = errors.length
    await page.goto('/admin/' + p)
    await page.waitForLoadState('load')
    await page.waitForTimeout(300)
    const main = page.locator('main')
    const text = (await main.innerText().catch(() => '')).trim()
    if (errors.length > before) broken.push(`${p}: ${errors.slice(before).join(' | ')}`)
    else if (!text) broken.push(`${p}: blank screen`)
    else if (/page not found/i.test(text)) broken.push(`${p}: page not found`)
  }
  expect(broken, broken.join('\n')).toEqual([])
})

// What a cashier may open (Sales and Expenses). Every other screen must say "No access", whether it is reached from
// the menu or by typing its address. Cashiers count their cash blind, so screens with sales totals (the dashboard,
// branch dashboards, Sales Report, Mobikwik, reports) are closed to them too.
const CASHIER_OPEN = [
  'accounting', 'accounting/expenses', 'pos', 'live-orders',
  'online-orders', 'store-actions', 'petty-expenses', 'misk', 'menu', 'marketing', 'crm',
]

test('a cashier at an outlet opens only their own screens, on a fresh browser', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  await signIn(page, 'Cashier', 'Chandra Layout')
  const wrong: string[] = []
  for (const p of PAGES) {
    await page.goto('/admin/' + p)
    await page.waitForLoadState('load')
    const main = page.locator('main')
    await expect(main).not.toBeEmpty()
    const blocked = /No access/.test(await main.innerText())
    if (blocked === CASHIER_OPEN.includes(p)) wrong.push(`${p || '(home)'}: ${blocked ? 'blocked but should open' : 'opens but should be blocked'}`)
  }
  expect(wrong, wrong.join('\n')).toEqual([])
  expect(errors).toEqual([])
})

test('an outlet manager still reaches the stock screens', async ({ page }) => {
  await signIn(page, 'Manager (per branch)', 'Chandra Layout')
  for (const p of ['kitchen', 'inventory/items', 'inventory/closing', 'inventory/pending-purchases']) {
    await page.goto('/admin/' + p)
    await expect(page.locator('main'), p).not.toContainText('No access')
  }
})

test('an unknown address shows "Page not found"', async ({ page }) => {
  await signIn(page, 'Admin')
  await page.goto('/admin/no-such-page')
  await expect(page.locator('main')).toContainText('Page not found')
})
