// VC-ADR-078 PR 3 (UC-ADMIN-08): the data owner's backup card on the settings tab ข้อมูลระบบ — read only.
import { test, expect, signIn, expectNoSeriousA11y, openSettingsTab } from './fixtures.js'

test('BRV-E2E-01 the sets are listed; checking the complete set compares every table with now', async ({ page }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'ข้อมูลระบบ')
  const card = page.locator('section[aria-labelledby="backup-review-title"]')
  await expect(card.getByRole('heading', { name: 'สำรองข้อมูล' })).toBeVisible()
  await expect(card.getByRole('table', { name: 'ชุดสำรองข้อมูล' })).toContainText('ไม่สมบูรณ์ ห้ามใช้')
  await expect(card.getByLabel('เลือกชุดสำรองที่จะตรวจ')).toHaveValue('20261203')
  await card.getByRole('button', { name: 'ตรวจชุดนี้และเทียบกับข้อมูลตอนนี้' }).click()
  await expect(card.getByRole('status')).toContainText('ไฟล์ทั้ง 2 ตารางถูกต้องครบ')
  await expect(card.getByRole('status')).toContainText('ต่างจากตอนนี้ 1 แถว')
  const rows = card.getByRole('table', { name: 'ผลตรวจและเทียบรายตาราง' })
  await expect(rows).toContainText('vc_vehicles')
  await expect(rows).toContainText('✔ ถูกต้อง')
  await expectNoSeriousA11y(page)
  if (test.info().project.name === 'desktop') await page.screenshot({ path: 'e2e-results/backup-review.png', fullPage: true })
})
