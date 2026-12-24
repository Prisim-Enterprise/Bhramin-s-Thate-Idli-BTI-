import fs from 'node:fs'
import { expect, test } from '@playwright/test'
import { signIn, watchErrors } from './helpers'

/** A tiny printed (text) PDF bill, made on the fly so no real bill is kept in the repo. */
function textPdf(lines: string[]) {
  const stream = 'BT /F1 12 Tf 50 780 Td 16 TL\n' + lines.map((l) => `(${l.replace(/[()\\]/g, '')}) Tj T*`).join('\n') + '\nET'
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const at: number[] = []
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

test('Admin uploads a printed PDF bill and it lands in the inbox', async ({ page }, info) => {
  const errors = watchErrors(page)
  await signIn(page, 'Admin')
  await page.goto('/admin/accounting/bills')
  const bills = page.getByLabel('Bill', { exact: true })
  const before = await bills.locator('option').count().catch(() => 0)

  const file = info.outputPath('test-bill.pdf')
  fs.writeFileSync(file, textPdf(['TAX INVOICE', 'Sri Test Traders', 'Invoice No: T-101   Date: 05-12-2026', 'Raw Rice   10 kg   50.00   500.00', 'Total   500.00']))
  await page.getByRole('button', { name: 'Upload PDF / Excel bill' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.setInputFiles('#upload-bill-file', file)
  // Pick a branch if the dialog asks for one.
  const branch = dialog.locator('select').first()
  if (await branch.count()) {
    const opts = await branch.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean))
    if (opts.length) await branch.selectOption(opts[0])
  }
  await dialog.getByRole('button', { name: /Upload & read bill/ }).click()
  await expect(dialog).toBeHidden({ timeout: 20_000 })
  await expect.poll(() => bills.locator('option').count(), { timeout: 20_000 }).toBeGreaterThan(before)
  expect(errors).toEqual([])
})

test('Provisions: the group shows as the expense is chosen, and the provision is saved', async ({ page }) => {
  const errors = watchErrors(page)
  await signIn(page, 'Admin')
  await page.goto('/admin/accounting/provisions')
  const outlet = page.getByLabel('Outlet', { exact: true })
  const first = await outlet.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean))
  if (first.length) await outlet.selectOption(first[0])

  await page.getByLabel('Expense', { exact: true }).selectOption('Electricity')
  await expect(page.getByTestId('prov-nature')).toContainText('Direct expenses')
  await page.getByLabel('Expense', { exact: true }).selectOption('Interest on Loans')
  await expect(page.getByTestId('prov-nature')).toContainText('Finance cost')
  await page.getByLabel('Expense', { exact: true }).selectOption('Audit Fees')
  await expect(page.getByTestId('prov-nature')).toContainText('Indirect expenses')

  const rows = page.getByTestId('prov-row')
  const before = await rows.count()
  await page.getByLabel('Amount', { exact: true }).fill('4500')
  await page.getByLabel('Note', { exact: true }).fill('Playwright test')
  await page.getByRole('button', { name: 'Save provision' }).click()
  await expect(rows).toHaveCount(before + 1)
  await expect(rows.first()).toContainText('Audit Fees')
  expect(errors).toEqual([])
})

test('Reconcile: Swiggy and Zomato default commission is shown in full', async ({ page }) => {
  const errors = watchErrors(page)
  await signIn(page, 'Admin')
  await page.goto('/admin/accounting/reconcile')
  await page.getByRole('button', { name: 'Partner terms' }).click()
  for (const [partner, pct] of [['Swiggy', 24], ['Zomato', 17]] as const) {
    const box = page.getByLabel(new RegExp(`^Commission % .*${partner}`)).first()
    await expect(box).toHaveAttribute('placeholder', `${pct} (default)`)
    // The placeholder must fit: the box is at least as wide as its text.
    const fits = await box.evaluate((el: HTMLInputElement) => {
      const c = document.createElement('canvas').getContext('2d')!
      const s = getComputedStyle(el)
      c.font = `${s.fontSize} ${s.fontFamily}`
      const pad = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight)
      return c.measureText(el.placeholder).width + pad <= el.clientWidth
    })
    expect(fits, `${partner} commission placeholder is cut off`).toBe(true)
  }
  expect(errors).toEqual([])
})

test('POS: a cashier starts a shift, rings up a cash bill, closes the shift counting blind; the manager sees the shortage', async ({ page }) => {
  const errors = watchErrors(page)
  await signIn(page, 'Admin')
  // The admin's menu and outlet details, saved straight into the demo copy.
  await page.evaluate(async () => {
    const st = await import('/src/data/posStore.ts')
    await st.saveConfig({ gstMode: 'included', gstRate: 500, sac: '996331', roundOff: true, business: 'Test Business', gstin: '29AAQFP6766L1Z5', footer: 'Thank you', paper: 80, kitchenSlip: false, maxDiscount: 1000,
      outlets: { B1: { own: true, petpooja: false, address: 'Test Road', phone: '080 0000 0000', fssai: '11223344556677' } },
      menu: [
        { id: 'idli', name: 'Thatte Idli', category: 'Tiffin', price: 6000, active: true, outlets: {} },
        { id: 'coffee', name: 'Filter Coffee', category: 'Drinks', price: 2500, active: true, outlets: {} },
      ] } as never, null, 'Test')
    await st.setUpDevice('B1')
  })
  await signIn(page, 'Cashier', 'Chandra Layout')
  await page.goto('/admin/pos')
  // The day's first shift on the device counts the cash it starts with.
  await page.getByLabel('Opening cash').fill('2000')
  await page.getByRole('button', { name: 'Start shift' }).click()
  await expect(page.getByTestId('shift-bar')).toContainText('Your shift')
  const tap = async (name: string, n: number) => { for (let i = 0; i < n; i++) await page.getByRole('button', { name: new RegExp('^' + name) }).first().click() }
  await tap('Thatte Idli', 2)
  await tap('Filter Coffee', 1)
  await expect(page.locator('main')).toContainText('145') // 2 × ₹60 + ₹25, GST included
  await page.getByRole('button', { name: 'Cash', exact: true }).click()
  await page.getByRole('button', { name: /^Save only/ }).click()
  await page.getByRole('main').getByRole('button', { name: 'Your bills', exact: true }).click()
  await expect(page.locator('main table').last()).toContainText('145')
  // A cashier sees no sales totals or shifts.
  await expect(page.getByRole('main').getByRole('button', { name: 'Shifts', exact: true })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Sales', exact: true })).toHaveCount(0)
  // Closing: the drawer should hold ₹2,145, but the cashier isn't told; they count ₹2,140.
  await page.getByTestId('shift-bar').getByRole('button', { name: 'Close shift' }).click()
  await expect(page.getByTestId('shift-bar')).not.toContainText('2,145')
  await page.getByLabel('Cash in the drawer').fill('2140')
  await page.getByTestId('shift-bar').getByRole('button', { name: 'Close shift' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Shift closed' })).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'New bill', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Start shift' })).toBeVisible() // the next cashier starts their own
  // The outlet manager sees the shift: ₹2,145 expected, ₹2,140 counted, ₹5 short.
  await signIn(page, 'Manager (per branch)', 'Chandra Layout')
  await page.goto('/admin/pos')
  await page.getByRole('main').getByRole('button', { name: 'Shifts', exact: true }).click()
  const row = page.locator('main table').last()
  await expect(row).toContainText('Short')
  await expect(row).toContainText('2,145')
  await expect(row).toContainText('2,140')
  expect(errors).toEqual([])
})

test('Purchase order: raised, approved within the limits, sent, received and billed', async ({ page }) => {
  const errors = watchErrors(page)
  await signIn(page, 'Admin')
  await page.goto('/admin/kitchen/purchase-orders')
  await page.getByRole('button', { name: 'New PO' }).click()
  await page.getByLabel('Vendor', { exact: true }).fill('Sri Traders')
  await page.getByLabel('Item', { exact: true }).fill('Raw Rice')
  await page.getByLabel('Quantity', { exact: true }).fill('10')
  await page.getByLabel('Rate', { exact: true }).fill('50')
  await page.getByRole('button', { name: '3%' }).click() // default basket expense: 3% of ₹500
  await expect(page.getByTestId('po-total')).toHaveText('₹515')
  await expect(page.getByTestId('po-needs')).toContainText('a Manager')

  // The Control Panel rule "PO must be linked to an indent" is on by default.
  await page.getByRole('button', { name: 'Send for approval' }).click()
  await expect(page.getByRole('status')).toContainText('Link this PO to an indent')
  await page.evaluate(async () => {
    const c = await import('/src/data/controlData.ts')
    c.saveSetting({ id: 'purchase-rules', rules: { managerLimit: 10000, accountantLimit: 50000, basketPct: 3, requireIndent: false } }, 'test')
  })
  await page.getByRole('button', { name: 'Send for approval' }).click()
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('button', { name: 'Send to vendor' }).click()
  await page.getByRole('button', { name: 'Mark goods received' }).click()
  await page.getByRole('button', { name: 'Make bill' }).click()
  await expect(page.getByRole('status')).toContainText('made in the OCR Bill Inbox')

  // Still there after a reload, with its history, and the bill is in the inbox.
  await page.reload()
  await expect(page.locator('main')).toContainText('Bill made')
  await expect(page.getByTestId('po-history')).toContainText('Approved')
  await page.getByRole('link', { name: /Open bill/ }).click()
  await expect(page.locator('main')).toContainText('Made from PO-1001')

  // A ₹20,000 PO is beyond a manager's limit: the approval list says who must approve it, and the Kitchen Manager gets no Approve button.
  await page.goto('/admin/kitchen/purchase-orders')
  await page.getByRole('button', { name: 'New PO' }).click()
  await page.getByLabel('Vendor', { exact: true }).fill('Big Supplier')
  await page.getByLabel('Item', { exact: true }).fill('Ghee')
  await page.getByLabel('Quantity', { exact: true }).fill('40')
  await page.getByLabel('Rate', { exact: true }).fill('500')
  await page.getByRole('button', { name: 'Send for approval' }).click()
  await signIn(page, 'Kitchen Manager')
  await page.goto('/admin/inventory/po-approval')
  const row = page.getByRole('row', { name: /PO-1002/ })
  await expect(row).toContainText('an Accountant or Admin')
  await expect(row.getByRole('button', { name: 'Approve' })).toHaveCount(0)
  expect(errors).toEqual([])
})
