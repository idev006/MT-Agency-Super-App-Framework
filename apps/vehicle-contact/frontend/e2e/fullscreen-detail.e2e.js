// Owner 2026-12-03: the detail of a list opens full screen over the list on every screen size (EntityDrawer), never below
// the list on a phone; the phone's Back button closes it and stays on the page. The Police Region 6 badge is on the
// sign-in page, in the menu and is the browser icon.
import { test, expect, signIn, expectNoSeriousA11y } from './fixtures.js'

async function expectFullScreen(page, dialog) {
  await expect(dialog).toBeVisible()
  const box = await dialog.boundingBox()
  const view = page.viewportSize()
  expect(Math.round(box.y)).toBe(0)
  expect(Math.round(box.x)).toBe(0)
  expect(Math.round(box.width)).toBe(view.width)
}

test('FS-E2E-01 registration review: the detail covers the screen; Back closes it and stays on the queue', async ({ page, api }) => {
  api.addPending({ plate: 'ทด9471', province: '10' })
  await signIn(page, '/#/app/registrations/review')
  await page.getByRole('button', { name: 'ตรวจรายละเอียด' }).first().click()
  const dialog = page.getByRole('dialog', { name: /คำขอลงทะเบียน ทด9471/ })
  await expectFullScreen(page, dialog)
  await expect(page).toHaveURL(/request=/)
  await expectNoSeriousA11y(page)
  if (test.info().project.name === 'phone') await page.screenshot({ path: 'e2e-results/registration-detail-phone.png' })
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/registrations\/review$/)
  await expect(page.locator('[data-queue-plate]')).toHaveText(['ทด9471'])
  await page.getByRole('button', { name: 'ตรวจรายละเอียด' }).first().click()
  await page.getByRole('button', { name: 'กลับไปรายการ' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/registrations\/review$/)
})

test('FS-E2E-02 the badge: sign-in page, menu and browser icon load', async ({ page }) => {
  await page.goto('/#/signin')
  const signinLogo = page.locator('[data-brand-logo]').first()
  await expect(signinLogo).toBeVisible()
  expect(await signinLogo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)
  const icon = await page.locator('link[rel="icon"]').getAttribute('href')
  expect((await page.request.get(new URL(icon, page.url()).href)).status()).toBe(200)
  await signIn(page, '/#/app/dashboard')
  if (test.info().project.name === 'phone') await page.getByRole('button', { name: 'เมนู' }).click()
  const menuLogo = page.locator('aside [data-brand-logo]')
  await expect(menuLogo).toBeVisible()
  expect(await menuLogo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)
})
