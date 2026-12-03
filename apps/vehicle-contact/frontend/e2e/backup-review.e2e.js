// VC-ADR-078 PR 3 (UC-ADMIN-08): the backup card (any SYSTEM_ADMIN since VC-ADR-079) on the settings tab ข้อมูลระบบ — read only.
import { test, expect, signIn, expectNoSeriousA11y, openSettingsTab } from './fixtures.js'

// owner 2026-12-04: numbers that carry arithmetic meaning sit on the right of a table cell (header too)
const align = (cell) => cell.evaluate((e) => getComputedStyle(e).textAlign)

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
  const sets = card.getByRole('table', { name: 'ชุดสำรองข้อมูล' })
  for (const cell of [sets.locator('thead th').nth(2), sets.locator('tbody tr').first().locator('td').nth(3), rows.locator('thead th').nth(1), rows.locator('tbody tr').first().locator('td').nth(1)]) expect(await align(cell)).toBe('right')
  expect(await align(rows.locator('tbody tr').first().locator('td').first())).toBe('left')
  await expectNoSeriousA11y(page)
  if (test.info().project.name === 'desktop') await page.screenshot({ path: 'e2e-results/backup-review.png', fullPage: true })
})

test('BRV-E2E-02 a vehicle gone since the night: pick it, see the plan, wrong then right password → restored, compared again', async ({ page }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'ข้อมูลระบบ')
  const card = page.locator('section[aria-labelledby="backup-review-title"]')
  await card.getByRole('button', { name: 'ตรวจชุดนี้และเทียบกับข้อมูลตอนนี้' }).click()
  await expect(card.getByRole('button', { name: 'กู้แถวของ vc_users' })).toHaveCount(0)
  await card.getByRole('button', { name: 'กู้แถวของ vc_vehicles' }).click()
  const form = card.getByRole('region', { name: 'กู้แถวของ vc_vehicles' })
  await form.getByRole('checkbox').check()
  await form.getByRole('button', { name: /ดูแผนกู้/ }).click()
  const plan = form.getByRole('table', { name: 'แผนกู้' })
  await expect(plan).toContainText('vc_vehicle_photos')
  await expect(plan).toContainText('สร้างกลับ (หายไป)')
  await expect(form.getByText('จะเขียน 4 แถว')).toBeVisible()
  await form.getByLabel('รหัสผ่านยืนยันการกู้').fill('wrong-pass')
  await form.getByRole('button', { name: 'กู้ 4 แถว' }).click()
  await expect(form.getByRole('alert')).toContainText('รหัสผ่านไม่ถูกต้อง')
  await form.getByLabel('รหัสผ่านยืนยันการกู้').fill('owner-pass')
  await form.getByRole('button', { name: 'กู้ 4 แถว' }).click()
  await expect(form.getByText('กู้แล้ว 4 แถว')).toBeVisible()
  await expect(card.getByRole('button', { name: 'กู้แถวของ vc_vehicles' })).toHaveCount(0) // compared again: nothing gone now
  await expectNoSeriousA11y(page)
})

// the whole-system restore from the backup card, followed to the undo set (BRV-E2E-03 data owner, BRV-E2E-04 another admin)
async function restoreWholeSystem(page, api) {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'ข้อมูลระบบ')
  const card = page.locator('section[aria-labelledby="backup-review-title"]')
  await expect(card.getByRole('button', { name: 'กู้ทั้งระบบจากชุดนี้…' })).toHaveCount(0) // only after the set was checked
  await card.getByRole('button', { name: 'ตรวจชุดนี้และเทียบกับข้อมูลตอนนี้' }).click()
  await card.getByRole('button', { name: 'กู้ทั้งระบบจากชุดนี้…' }).click()
  const dialog = page.getByRole('dialog', { name: /กู้ข้อมูลทั้งระบบ — ชุด 3 ธ\.ค\. 2569/ })
  await expect(dialog.locator('[data-restore-summary]')).toContainText('กลับมา 1 · เขียนทับ 0 · ลบ 2 แถว')
  await expect(dialog.locator('[data-users-online]')).toContainText('3 คน')
  await expect(dialog.getByRole('table', { name: 'แผนกู้รายตาราง' })).toContainText('vc_vehicles')
  expect(await align(dialog.getByRole('table', { name: 'แผนกู้รายตาราง' }).locator('thead th').nth(1))).toBe('right')
  await expectNoSeriousA11y(page)
  await dialog.getByRole('button', { name: 'ถัดไป' }).click()
  await dialog.getByLabel('พิมพ์ กู้ข้อมูลทั้งระบบ เพื่อยืนยัน').fill('กู้ข้อมูลทั้งระบบ')
  await dialog.getByLabel('รหัสผ่านของคุณ').fill('e2e-password-123')
  await dialog.getByRole('button', { name: 'ส่งรหัสทางอีเมล' }).click()
  for (const [i, d] of ['1', '2', '3', '4', '5', '6'].entries()) await dialog.getByLabel(`รหัส 6 หลักจากอีเมล หลักที่ ${i + 1} จาก 6`).fill(d)
  await dialog.getByRole('button', { name: 'เริ่มกู้ข้อมูลทั้งระบบ' }).click()
  await expect(dialog.getByRole('status')).toContainText('เริ่มงานแล้ว')
  const sent = api.calls.filter((c) => c.op === 'system.lifecycle.start').at(-1).payload
  expect(sent).toEqual({ kind: 'RESTORE', setId: '20261203', planDigest: 'r'.repeat(64), confirmation: 'กู้ข้อมูลทั้งระบบ', code: '123456' })
  await dialog.getByRole('region', { name: 'ดำเนินการ' }).getByRole('button', { name: 'ปิด', exact: true }).click()
  const progress = page.locator('[data-lifecycle-progress]')
  await expect(progress).toContainText('กู้ข้อมูลทั้งระบบ')
  await expect(progress.locator('[data-lifecycle-done]')).toContainText('เขียน 130 แถว', { timeout: 15_000 })
  await expect(progress.locator('[data-restore-undo]')).toContainText('4 ธ.ค. 2569 12:07 น.')
}

test('BRV-E2E-03 restore the whole system: a checked set → plan → phrase + password → code → the run followed to the undo set', async ({ page, api }) => {
  test.slow()
  await restoreWholeSystem(page, api)
  if (test.info().project.name === 'desktop') await page.screenshot({ path: 'e2e-results/restore-all-done.png', fullPage: true })
})

test('BRV-E2E-04 VC-ADR-079: a system admin who is not the data owner backs up and restores; the Init cards stay hidden', async ({ page, api }) => {
  test.slow()
  api.data.life.owner = false
  await restoreWholeSystem(page, api)
  await expect(page.locator('[data-lifecycle-card]')).toHaveCount(0)
  await expect(page.locator('[data-lifecycle-limits]')).toHaveCount(0)
})

test('BRV-E2E-05 VC-ADR-082 back up now: confirm → the run is followed to DONE → the new set is in the list and can be checked', async ({ page, api }) => {
  test.slow()
  api.data.life.owner = false // any system admin
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'ข้อมูลระบบ')
  const card = page.locator('section[aria-labelledby="backup-review-title"]')
  await card.getByRole('button', { name: 'สำรองข้อมูลตอนนี้…' }).click()
  await card.getByRole('button', { name: 'ยกเลิก' }).click()
  expect(api.calls.some((c) => c.op === 'system.backup.now')).toBe(false) // cancel sends nothing
  await card.getByRole('button', { name: 'สำรองข้อมูลตอนนี้…' }).click()
  await expectNoSeriousA11y(page)
  await card.getByRole('button', { name: 'ยืนยันสำรองข้อมูล' }).click()
  expect(api.calls.filter((c) => c.op === 'system.backup.now').at(-1).payload).toEqual({ confirm: true })
  const progress = page.locator('[data-lifecycle-progress]')
  await expect(progress).toContainText('สำรองข้อมูลตอนนี้')
  await expect(progress.locator('[data-backup-done]')).toContainText('4 ธ.ค. 2569 15:30 น.: 1,790 แถว', { timeout: 15_000 })
  await expect(card.getByRole('table', { name: 'ชุดสำรองข้อมูล' })).toContainText('15:30 น.')
  await expect(card.getByLabel('เลือกชุดสำรองที่จะตรวจ')).toHaveValue('20261204T1530')
  if (test.info().project.name === 'desktop') await page.screenshot({ path: 'e2e-results/backup-now-done.png', fullPage: true })
})
