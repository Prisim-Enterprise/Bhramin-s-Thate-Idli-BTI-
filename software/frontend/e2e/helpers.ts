import { expect, type Page } from '@playwright/test'

/** Sign in on the demo copy: pick the role and the place, then "Open dashboard". */
export async function signIn(page: Page, role: string, place = 'Central Kitchen') {
  await page.goto('/')
  const placeSel = page.locator('select').nth(1)
  const option = (await placeSel.locator('option').allInnerTexts()).find((o) => o.startsWith(place))
  if (!option) throw new Error(`No place "${place}" on the sign-in page`)
  await placeSel.selectOption({ label: option })
  await page.locator('select').first().selectOption({ label: role })
  await page.getByRole('button', { name: 'Open dashboard' }).click()
  await expect(page).toHaveURL(/\/admin/)
}

/** Collects script errors on the page, so a test can fail when a screen crashes. */
export function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => void d.accept())
  return errors
}
