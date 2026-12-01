// Admin flows an owner checks by hand, automated (desktop + phone): sign-in, admin lists with server
// filters, drawers, create dialogs, and the table rules on every list page.
import { test, expect, signIn, expectTableRules, expectNoSeriousA11y, openSettingsTab } from './fixtures.js'

test('sign-in lands on the dashboard with the admin menu', async ({ page, api }) => {
  await signIn(page)
  await expect(page).toHaveURL(/#\/app\/dashboard/)
  await expect(page.getByRole('heading', { name: 'งานทั้งหมดของคุณ' })).toBeVisible()
  expect(api.calls.map((c) => c.op)).toContain('auth.session')
  await expectNoSeriousA11y(page)
})

test('users: default filter ACTIVE (sent to the server), "ทั้งหมด" shows suspended, drawer opens and Esc closes, create dialog', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/users')
  await expect(page.getByRole('table', { name: 'รายชื่อบัญชีผู้ใช้' })).toBeVisible()
  expect(api.calls.find((c) => c.op === 'users.list').payload.status).toBe('ACTIVE')
  await expectTableRules(page)
  await page.getByRole('combobox', { name: 'สถานะ' }).selectOption({ label: 'ทั้งหมด' })
  await expect(page.getByRole('table', { name: 'รายชื่อบัญชีผู้ใช้' }).getByText('ระงับการใช้งาน').first()).toBeVisible()
  await page.locator('[data-manage-user="u3"]').click()
  await expect(page).toHaveURL(/user=u3/)
  const drawer = page.getByRole('dialog', { name: /จัดการบัญชี/ })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByRole('heading', { name: 'บทบาท' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await page.getByRole('button', { name: 'สร้างบัญชี' }).click()
  await expect(page.getByRole('dialog', { name: 'สร้างบัญชีผู้ใช้' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'สร้างบัญชีผู้ใช้' }).getByRole('combobox')).toContainText('สภ.ปากช่อง')
})

test('organizations and campaigns: tables follow the rules; campaign drawer shares the link', async ({ page }) => {
  await signIn(page, '/#/app/admin/organizations')
  await expect(page.getByRole('table', { name: 'รายการหน่วยงาน' })).toBeVisible()
  await expectTableRules(page)
  await page.goto('/#/app/admin/campaigns')
  await expect(page.getByRole('table', { name: 'รายการแคมเปญ' })).toBeVisible()
  await expectTableRules(page)
  await page.locator('[data-manage-campaign="c1"]').click()
  await expect(page.getByRole('dialog', { name: /แคมเปญ/ }).getByRole('button', { name: 'คัดลอกลิงก์ลงทะเบียน' })).toBeVisible()
})

test('audit: 64-character ids wrap inside their column; the page never scrolls sideways', async ({ page }) => {
  await signIn(page, '/#/app/admin/audit')
  await page.getByRole('button', { name: 'ค้นหา' }).click()
  await expect(page.getByRole('table', { name: 'เหตุการณ์ audit' })).toBeVisible()
  // VC-ADR-064: each row shows the source IP (traffic data under the Computer-Related Crime Act s.26)
  await expect(page.locator('table[aria-label="เหตุการณ์ audit"] thead th').last()).toHaveText('IP')
  await expect(page.locator('[data-audit-ip]').first()).toHaveText(/^203\.0\.113\.\d+$/)
  const report = await expectTableRules(page)
  expect(report.cells).toBeGreaterThan(20)
})

test('system reset (VC-ADR-039): check first → phrase + password → reset; wrong password refused', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'ข้อมูลระบบ')
  const panel = page.locator('[data-system-reset]')
  await expect(panel.getByRole('heading', { name: /ล้างข้อมูลทดสอบ/ })).toBeVisible()
  await expect(page.locator('[data-system-init] [data-init-status="NOT_INITIALIZED"]')).toContainText('ยังไม่ได้ตั้งต้นระบบ')
  await expect(page.locator('[data-system-reset-off]')).toHaveCount(0)
  await expect(panel.getByRole('checkbox', { name: 'เก็บบัญชีผู้ใช้และหน่วยงานทั้งหมด' })).toBeChecked()
  await panel.getByRole('button', { name: '1. ตรวจสอบก่อนลบ' }).click()
  await expect(panel.locator('[data-reset-total]')).toContainText('จะลบ 21 รายการ · ภาพใน Drive 15 ไฟล์ไปถังขยะ')
  await expect(panel.getByRole('table', { name: 'ข้อมูลที่จะลบ' })).toContainText('แคมเปญลงทะเบียน')
  await expect(panel.getByRole('table', { name: 'ข้อมูลที่เก็บไว้' })).toContainText('ข้อมูลอ้างอิง')
  await expectTableRules(page)
  const run = panel.getByRole('button', { name: '2. ลบข้อมูลถาวร' })
  await expect(run).toBeDisabled()
  await panel.getByLabel('พิมพ์ RESET P6VC เพื่อยืนยัน').fill('RESET P6VC')
  await panel.getByLabel('รหัสผ่านของคุณ').fill('wrong-password-1')
  await run.click()
  await expect(panel.getByRole('alert')).toContainText('รหัสผ่านไม่ถูกต้อง')
  await panel.getByLabel('รหัสผ่านของคุณ').fill('e2e-password-123')
  await run.click()
  await expect(panel.locator('[data-reset-result]')).toContainText('รีเซ็ตแล้ว: ลบ 18 รายการ')
  await expect(panel.locator('[data-reset-result]')).toContainText('ย้ายภาพใน Drive ไปถังขยะ 15 ไฟล์')
  const sent = api.calls.filter((c) => c.op === 'system.reset.execute').at(-1).payload
  expect(sent).toEqual({ confirmation: 'RESET P6VC', password: 'e2e-password-123', planDigest: 'd'.repeat(64), keepUsers: true, keepCampaigns: false })
})

test('after the system init (VC-ADR-063): UC-ADMIN-05 shows when and the backup; UC-ADMIN-04 is off for good, no reset button', async ({ page, api }) => {
  api.data.lifecycle.init = { status: 'INITIALIZED', at: '2026-11-29T13:14:20.085Z', runLabel: 'init-20261129', backupUri: 'gs://p6vc-init-backup-x/init-20261129' }
  api.data.lifecycle.testDataReset = { available: false, reason: 'SYSTEM_INITIALIZED' }
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'ข้อมูลระบบ')
  const init = page.locator('[data-system-init]')
  await expect(init.getByRole('heading', { name: /ตั้งต้นระบบก่อนใช้งานจริง/ })).toBeVisible()
  await expect(init.locator('[data-init-status="INITIALIZED"]')).toContainText('ตั้งต้นระบบแล้ว เมื่อ 29 พ.ย. 2569 20:14 น.')
  await expect(init).toContainText('init-20261129')
  await expect(init).toContainText('gs://p6vc-init-backup-x/init-20261129')
  await expect(page.locator('[data-system-reset-off] [data-reset-off-reason]')).toContainText('ปิดถาวร เพราะระบบตั้งต้นแล้ว')
  await expect(page.locator('[data-system-reset]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '1. ตรวจสอบก่อนลบ' })).toHaveCount(0)
  expect(api.calls.some((c) => c.op.startsWith('system.reset.'))).toBe(false)
})

test('log policy (VC-ADR-040/064): required logs locked (searches + sign-ins by law); switching a log off asks first; days checked; the whole list is sent', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'การบันทึกประวัติ')
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'การบันทึกประวัติ' }) })
  await expect(card.getByRole('table', { name: 'การบันทึกประวัติ' })).toBeVisible()
  await expectTableRules(page)
  for (const code of ['LOOKUP', 'CONTACT', 'CHANGE', 'LOGIN']) await expect(card.locator(`[data-log-locked="${code}"]`)).toContainText('บันทึกเสมอ')
  for (const code of ['LOOKUP', 'CONTACT', 'LOGIN']) await expect(card.locator(`[data-log-legal="${code}"]`)).toContainText('พ.ร.บ.คอมพิวเตอร์ฯ มาตรา 26')
  await expect(card.locator('[data-log-toggle="LOOKUP"]')).toHaveCount(0)
  await expect(card.locator('[data-log-toggle="PHOTO"]')).not.toBeChecked()
  await expect(card.getByRole('table', { name: 'การบันทึกประวัติ' })).toContainText('1,240')
  const save = card.locator('[data-log-save]')
  await expect(save).toBeDisabled()
  await card.locator('[data-log-days="LOOKUP"]').fill('5')
  await expect(save).toBeDisabled() // below the 90-day minimum
  await card.locator('[data-log-days="LOOKUP"]').fill('180')
  await card.locator('[data-log-toggle="PHOTO"]').check()
  await card.locator('[data-log-forever="CHANGE"]').check()
  await save.click() // turning a log ON needs no confirmation
  await expect(card.getByRole('status')).toContainText('บันทึกการตั้งค่าการบันทึกประวัติแล้ว')
  const sentOn = api.calls.filter((c) => c.op === 'system.config.update').at(-1).payload.values.log_policy
  expect(sentOn).toEqual([{ code: 'LOOKUP', enabled: true, days: 180 }, { code: 'CONTACT', enabled: true, days: 365 }, { code: 'PHOTO', enabled: true, days: 90 },
    { code: 'CHANGE', enabled: true, days: 0 }, { code: 'LOGIN', enabled: true, days: 90 }])
  await card.locator('[data-log-toggle="PHOTO"]').uncheck()
  await save.click()
  const dialog = page.getByRole('dialog', { name: 'ยืนยันการหยุดบันทึก' })
  await expect(dialog).toContainText('ดูรูปรถ')
  await dialog.locator('[data-log-confirm]').click()
  await expect(card.getByRole('status')).toContainText('บันทึกการตั้งค่าการบันทึกประวัติแล้ว')
  const sent = api.calls.filter((c) => c.op === 'system.config.update').at(-1).payload.values.log_policy
  expect(sent.find((x) => x.code === 'PHOTO')).toEqual({ code: 'PHOTO', enabled: false, days: 90 })
  await expect(card.locator('[data-log-toggle="PHOTO"]')).not.toBeChecked()
})

test('rejected requests (VC-ADR-065): the system admin sets the days 30–3,650; a change warns that rejected requests are recomputed', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'การบันทึกประวัติ')
  const card = page.locator('[data-rejected-settings]')
  const input = card.locator('[data-rejected-days]'), save = card.locator('[data-rejected-save]')
  await expect(input).toHaveValue('90')
  await expect(save).toBeDisabled()
  await input.fill('20')
  await expect(card.getByRole('alert')).toContainText('ตั้งได้ 30 ถึง')
  await expect(save).toBeDisabled()
  await input.fill('120')
  await expect(card.locator('[data-rejected-notice]')).toContainText('คำนวณวันลบใหม่')
  await save.click()
  await expect(card.getByRole('status')).toContainText('บันทึกระยะเก็บคำขอที่ถูกปฏิเสธแล้ว')
  expect(api.calls.filter((c) => c.op === 'system.config.update').at(-1).payload).toEqual({ values: { rejected_request_days: 120 } })
  await expect(input).toHaveValue('120')
})

test('photo rules (VC-ADR-055): the admin picks landscape / portrait / both and the size limits; bad values cannot be saved', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'รูปและสติกเกอร์')
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'กฎของรูปถ่าย' }) })
  await expect(card).toBeVisible()
  await expect(card.locator('[data-photo-orientation="ANY"]')).toBeChecked()
  await expect(card.locator('[data-photo-max-mb]')).toHaveValue('1.5')
  const save = card.locator('[data-photo-save]')
  await expect(save).toBeDisabled()
  await card.locator('[data-photo-orientation="LANDSCAPE"]').check()
  await card.locator('[data-photo-min-side]').fill('5000')
  await expect(save).toBeDisabled() // above the 2000 px limit
  await card.locator('[data-photo-min-side]').fill('900')
  await card.locator('[data-photo-max-mb]').fill('1')
  await save.click()
  await expect(card.getByRole('status')).toContainText('บันทึกกฎของรูปถ่ายแล้ว')
  const sent = api.calls.filter((c) => c.op === 'system.config.update').at(-1).payload.values.photo_policy
  expect(sent).toEqual({ maxSide: 1600, quality: 0.82, maxBytes: 1000000, thumbSide: 320, minSide: 900, orientation: 'LANDSCAPE' })
  await expect(card.locator('[data-photo-orientation="LANDSCAPE"]')).toBeChecked()
  await page.screenshot({ path: 'e2e-results/photo-rules-settings.png', fullPage: false })
})


test('F12 the session ends while in use (idle): the next page goes to sign-in with a plain notice (no red error code)', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/users')
  await expect(page.getByRole('heading', { name: 'ผู้ใช้และสิทธิ์' })).toBeVisible()
  api.state.sessionExpired = true
  await page.goto('/#/app/admin/organizations')
  await expect(page).toHaveURL(/#\/signin\?reason=session-expired/)
  await expect(page.locator('[data-session-expired]')).toContainText('เซสชันหมดอายุ')
  await expect(page.locator('form [role=alert]')).toHaveCount(0) // no red error code
  await expectNoSeriousA11y(page)
})
