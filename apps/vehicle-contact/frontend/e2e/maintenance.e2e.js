// VC-ADR-083 (UC-ADMIN-12): ปิดปรับปรุงระบบ — the admin's card, the notice banner, and the screen a non-admin sees.
import { test, expect, signIn, expectNoSeriousA11y } from './fixtures.js'

const bangkok = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 16)

test('MNT-E2E-01 the admin sets a window ahead: everyone sees the notice; cancelling removes it', async ({ page }) => {
  await signIn(page, '/#/app/admin/settings')
  const card = page.locator('section[aria-labelledby="maintenance-title"]')
  await expect(card.getByRole('heading', { name: 'ปิดปรับปรุงระบบ' })).toBeVisible()
  await expect(card.locator('[data-maintenance-state]')).toContainText('ระบบเปิดใช้งานตามปกติ')
  await card.getByLabel('เริ่มปิดระบบ').fill(bangkok(Date.now() + 2 * 3600000))
  await card.getByLabel('เปิดระบบ', { exact: true }).fill(bangkok(Date.now() + 1 * 3600000))
  await expect(card.getByRole('alert')).toContainText('เวลาเปิดระบบต้องหลังเวลาเริ่มปิด')
  await expect(card.getByRole('button', { name: 'บันทึกช่วงปิดปรับปรุง' })).toBeDisabled()
  await card.getByLabel('เปิดระบบ', { exact: true }).fill(bangkok(Date.now() + 5 * 3600000))
  await card.getByRole('button', { name: 'บันทึกช่วงปิดปรับปรุง' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'ตั้งช่วงปิดปรับปรุง' }).click()
  await expect(card.locator('[data-maintenance-state]')).toContainText('ตั้งไว้แล้ว')
  await expect(page.locator('[data-maintenance-banner="SCHEDULED"]')).toContainText('แจ้งปิดปรับปรุงระบบ')
  await expect(page.getByRole('dialog')).toBeHidden() // the confirm dialog has finished closing before the accessibility check (CI race)
  await expectNoSeriousA11y(page)
  if (test.info().project.name === 'desktop') await page.screenshot({ path: 'e2e-results/maintenance-card.png', fullPage: true })
  await card.getByRole('button', { name: 'ยกเลิกการปิดปรับปรุง' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'เปิดระบบ' }).click()
  await expect(card.locator('[data-maintenance-state]')).toContainText('ระบบเปิดใช้งานตามปกติ')
  await expect(page.locator('[data-maintenance-banner]')).toHaveCount(0)
})

test('MNT-E2E-02 inside the window a non-admin cannot sign in: the screen shows the message; when it opens they go back', async ({ page, api }) => {
  api.data.maint.window = { startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(), message: 'ปิดปรับปรุงฐานข้อมูล ขออภัย' }
  api.data.maint.nonAdmin = true
  await page.goto('/#/signin')
  await expect(page.locator('[data-maintenance-banner="ACTIVE"]')).toContainText('เฉพาะผู้ดูแลระบบเข้าสู่ระบบได้')
  await page.getByLabel('ชื่อผู้ใช้', { exact: true }).fill('staff_01')
  await page.locator('input[autocomplete="current-password"]').fill('e2e-synthetic-password')
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click()
  await expect(page.locator('[data-maintenance-screen]')).toBeVisible()
  await expect(page.locator('[data-maintenance-message]')).toHaveText('ปิดปรับปรุงฐานข้อมูล ขออภัย')
  await expect(page.locator('[data-maintenance-until]')).toContainText('เปิดให้ใช้งานอีกครั้ง')
  await expectNoSeriousA11y(page)
  if (test.info().project.name === 'desktop') await page.screenshot({ path: 'e2e-results/maintenance-screen.png', fullPage: true })
  api.data.maint.window = null
  await page.getByRole('button', { name: 'ตรวจอีกครั้ง' }).click()
  await expect(page).toHaveURL(/#\/signin/)
})
