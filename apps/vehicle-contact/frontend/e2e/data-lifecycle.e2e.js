// VC-ADR-073 PR 1: the system admin turns on "pending requests expire"; the applicant sees «หมดอายุ» on the status page.
import { test, expect, signIn, openSettingsTab, expectNoSeriousA11y } from './fixtures.js'

test('DL-E2E-01 settings: OFF by default; turning it on warns first, saves, and the server gets exactly the two fields', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'การบันทึกประวัติ')
  const card = page.locator('[data-lifecycle-settings]')
  await expect(card).toContainText('ปิดอยู่')
  await card.locator('[data-lifecycle-enabled]').check()
  await card.locator('[data-lifecycle-days]').fill('45')
  await expect(card.locator('[data-lifecycle-notice]')).toContainText('เกิน 45 วัน')
  await expectNoSeriousA11y(page)
  await card.locator('[data-lifecycle-save]').click()
  await expect(card.getByRole('status')).toContainText('บันทึกการตั้งค่าวงจรชีวิตของคำขอแล้ว')
  const sent = api.calls.filter((c) => c.op === 'system.config.update' && c.payload.values?.data_lifecycle).map((c) => c.payload.values.data_lifecycle)
  expect(sent).toEqual([{ pendingExpireEnabled: true, pendingExpireDays: 45, approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: false }])
  await card.locator('[data-lifecycle-days]').fill('400')
  await expect(card.getByRole('alert')).toContainText('ตั้งได้ 7 ถึง 365 วัน')
  await expect(card.locator('[data-lifecycle-save]')).toBeDisabled()
})

test('DL-E2E-02 status page: an expired request shows «หมดอายุ (ไม่ได้รับการตรวจ)»', async ({ page, api }) => {
  api.addPending({ plate: 'ทด1111', province: '10', status: 'EXPIRED' }) // receipt P6-7K3Q-9A
  await page.goto('/#/register/status')
  await page.getByLabel('เลขรับคำขอ').fill('P6-7K3Q-9A')
  await page.getByLabel('เบอร์โทร 4 ตัวท้าย (เบอร์ที่กรอกในคำขอ)').fill('5678')
  await page.getByRole('button', { name: 'ตรวจสถานะ' }).click()
  await expect(page.locator('[data-status-badge]')).toHaveText('หมดอายุ (ไม่ได้รับการตรวจ)')
})

test('DL-E2E-03 turning on the trim warns it cannot be undone; the server gets the trim fields', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'การบันทึกประวัติ')
  const card = page.locator('[data-lifecycle-settings]')
  await expect(card.locator('[data-lifecycle-trim]')).toContainText('ปิดอยู่ (เก็บใบคำขอเต็มไว้)')
  await card.locator('[data-lifecycle-trim-enabled]').check()
  await card.locator('[data-lifecycle-trim-days]').fill('60')
  await expect(card.locator('[data-lifecycle-trim-notice]')).toContainText('ย้อนกลับไม่ได้')
  await card.locator('[data-lifecycle-save]').click()
  await expect(card.getByRole('status')).toContainText('บันทึกการตั้งค่าวงจรชีวิตของคำขอแล้ว')
  const sent = api.calls.filter((c) => c.op === 'system.config.update' && c.payload.values?.data_lifecycle).map((c) => c.payload.values.data_lifecycle)
  expect(sent).toEqual([{ pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: true, approvedTrimDays: 60, cancelledDeleteEnabled: false }])
  await expectNoSeriousA11y(page)
})

test('DL-E2E-04 the cancelled-vehicle delete switch: a red warning about permanent deletion; the server gets the switch', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'การบันทึกประวัติ')
  const card = page.locator('[data-lifecycle-settings]')
  await expect(card.locator('[data-lifecycle-delete]')).toContainText('ปิดอยู่ (ไม่มีการลบ แม้อนุมัติแล้ว)')
  await card.locator('[data-lifecycle-delete-enabled]').check()
  await expect(card.locator('[data-lifecycle-delete-notice]')).toContainText('ลบถาวร')
  await card.locator('[data-lifecycle-save]').click()
  await expect(card.getByRole('status').first()).toContainText('บันทึกการตั้งค่าวงจรชีวิตของคำขอแล้ว')
  const sent = api.calls.filter((c) => c.op === 'system.config.update' && c.payload.values?.data_lifecycle).map((c) => c.payload.values.data_lifecycle)
  expect(sent).toEqual([{ pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: true }])
  await expectNoSeriousA11y(page)
})
