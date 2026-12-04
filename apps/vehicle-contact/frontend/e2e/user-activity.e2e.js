// UC-ADMIN-13 PR 3 (VC-ADR-090): users → จัดการ → ประวัติการใช้งาน — rows in Thai, the kind filter, the PDF report
// download and the file check (only a hash goes to the core).
import { test, expect, signIn, expectTableRules, expectNoSeriousA11y } from './fixtures.js'
import { MOCK_REPORT_BYTES, MOCK_VEHICLE_REPORT_BYTES } from './mock-api-activity.js'

test('UA-E2E-01 activity tab: rows, filter, PDF report download, file check', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/users')
  await page.locator('[data-manage-user="u3"]').click()
  const drawer = page.getByRole('dialog', { name: /จัดการบัญชี/ })
  await expect(drawer.getByRole('tab', { name: 'จัดการบัญชี' })).toHaveAttribute('aria-selected', 'true')
  await drawer.getByRole('tab', { name: 'ประวัติการใช้งาน' }).click()

  const table = drawer.getByRole('table', { name: 'ประวัติการใช้งานของบัญชีนี้' })
  await expect(table).toBeVisible()
  await expect(table.getByText('เปลี่ยนบทบาทผู้ใช้').first()).toBeVisible()
  await expect(table.getByText('กข1234 นครราชสีมา').first()).toBeVisible()
  await expect(drawer.getByText('30 รายการ', { exact: true })).toBeVisible()
  expect(api.calls.find((c) => c.op === 'audit.userActivity').payload).toEqual({ userId: 'u3', page: 1, pageSize: 25 })
  await expectTableRules(page)
  await expectNoSeriousA11y(page)

  await drawer.getByRole('combobox', { name: 'ประเภทกิจกรรม' }).selectOption({ label: 'เข้าสู่ระบบ' })
  await expect(drawer.getByText('10 รายการ', { exact: true })).toBeVisible()
  expect(api.calls.filter((c) => c.op === 'audit.userActivity').at(-1).payload).toEqual({ userId: 'u3', kinds: ['LOGIN'], page: 1, pageSize: 25 })

  // the report: a wrong range is stopped in the browser; a good one downloads under a clear name and shows the hash
  const form = drawer.locator('[data-activity-report]')
  await form.locator('input[name="from"]').fill('2026-12-05')
  await form.locator('input[name="to"]').fill('2026-12-01')
  await form.getByRole('button', { name: 'สร้างรายงาน PDF' }).click()
  await expect(form.getByRole('alert')).toContainText('เริ่มต้องไม่หลังสิ้นสุด')
  expect(api.calls.some((c) => c.op === 'audit.userActivityReport')).toBe(false)
  await form.locator('input[name="to"]').fill('')
  await form.getByRole('combobox', { name: 'รายงานเรื่อง' }).selectOption({ label: 'คนนี้เข้าสู่ระบบเมื่อใดบ้าง' })
  await form.locator('input[name="fromTime"]').fill('08:30')
  await form.locator('input[name="reference"]').fill('ตช 0026.6/1234')
  const [download] = await Promise.all([page.waitForEvent('download'), form.getByRole('button', { name: 'สร้างรายงาน PDF' }).click()])
  expect(download.suggestedFilename()).toBe('รายงานการเข้าสู่ระบบ_staff_03_2026-12-05T08-30_ถึง_ปัจจุบัน.pdf')
  await expect(form.locator('[data-report-done]')).toContainText('รายงานการเข้าสู่ระบบของผู้ใช้ UAR-20261204-0000e2e0')
  expect(api.calls.find((c) => c.op === 'audit.userActivityReport').payload).toEqual({ userId: 'u3', kinds: ['LOGIN'], from: '2026-12-05T08:30', reference: 'ตช 0026.6/1234' })

  // the check: the issued file matches, a changed one does not; the core only ever sees a hash
  const check = drawer.locator('[data-activity-check]')
  await check.locator('input[name="reportFile"]').setInputFiles({ name: 'report.pdf', mimeType: 'application/pdf', buffer: MOCK_REPORT_BYTES })
  await expect(check.locator('[data-check-match]')).toContainText('ตรงกับรายงานที่ระบบออก')
  await expect(check.locator('[data-check-match]')).toContainText('ผู้ใช้ staff_03')
  await check.locator('input[name="reportFile"]').setInputFiles({ name: 'edited.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([MOCK_REPORT_BYTES, Buffer.from(' ')]) })
  await expect(check.locator('[data-check-nomatch]')).toBeVisible()
  const verifies = api.calls.filter((c) => c.op === 'audit.verifyActivityReport').map((c) => Object.keys(c.payload))
  expect(verifies).toEqual([['sha256'], ['sha256']])
  await expectNoSeriousA11y(page)
})



test('UA-E2E-02 audit page: who looked up one vehicle — PDF report download and file check', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/audit')
  const card = page.locator('[data-vehicle-access-report]')
  await expect(card.getByRole('heading', { name: 'รายงานผู้ค้นและเปิดดูข้อมูลรถ (PDF)' })).toBeVisible()
  await card.locator('input[name="plate"]').fill('กข 1234')
  await card.getByRole('combobox', { name: 'จังหวัด' }).selectOption({ label: 'นครราชสีมา' })
  await card.locator('input[name="from"]').fill('2026-12-01')
  await card.locator('input[name="to"]').fill('2026-12-04')
  await card.locator('input[name="toTime"]').fill('18:00')
  const [download] = await Promise.all([page.waitForEvent('download'), card.locator('[data-vehicle-report-submit]').click()])
  expect(download.suggestedFilename()).toBe('รายงานผู้เปิดดูรถ_กข1234_นครราชสีมา_2026-12-01_ถึง_2026-12-04T18-00.pdf')
  await expect(card.locator('[data-vehicle-report-done]')).toContainText('12 รายการ จากผู้ใช้ 3 คน')
  expect(api.calls.find((c) => c.op === 'audit.vehicleAccessReport').payload).toEqual({ plate: 'กข 1234', province: '30', from: '2026-12-01', to: '2026-12-04T18:00' })

  await card.locator('input[name="plate"]').fill('ขค 9')
  await card.locator('[data-vehicle-report-submit]').click()
  await expect(card.locator('[data-vehicle-report-error]')).toContainText('ไม่พบรถทะเบียนนี้')

  await card.locator('input[name="vehicleReportFile"]').setInputFiles({ name: 'vehicle.pdf', mimeType: 'application/pdf', buffer: MOCK_VEHICLE_REPORT_BYTES })
  await expect(card.locator('[data-check-match]')).toContainText('รถ กข1234 นครราชสีมา')
  await expectNoSeriousA11y(page)
})
