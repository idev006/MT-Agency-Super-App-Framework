// VC-ADR-071: a vehicle owner WITHOUT an account opens the campaign link and submits the request himself (desktop + phone).
import { test, expect, expectNoSeriousA11y } from './fixtures.js'
import { PUBLIC_CAMPAIGN } from './mock-api.js'

const LINK = `/#/register?c=${PUBLIC_CAMPAIGN}`

test('PUB-E2E-01 the switch is off: the link explains it cannot be used — nothing to sign in to, no form', async ({ page }) => {
  await page.goto(LINK)
  await expect(page.locator('[data-public-registration]')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ขอลงทะเบียนยานพาหนะ' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('ลิงก์นี้ใช้ยื่นคำขอไม่ได้')
  await expectNoSeriousA11y(page)
})

test('PUB-E2E-02 open: the code comes from the link, 5 steps, the notice must be accepted, the receipt is shown; no session is sent', async ({ page, api }) => {
  test.slow()
  api.setPublic({ enabled: true })
  await page.goto(LINK)
  await expect(page.locator('[data-campaign-ready]')).toContainText('ลงทะเบียนรถ สภ.เมือง')
  await page.getByRole('button', { name: 'ถัดไป' }).click()
  // 2. vehicle
  await page.getByLabel('เลขทะเบียน').fill('ขข 5678')
  await page.getByLabel('จังหวัดของทะเบียน').selectOption({ label: 'นครราชสีมา' })
  await page.getByLabel('ประเภทป้าย').selectOption({ label: 'รถส่วนบุคคล' })
  await page.getByLabel('ประเภทยานพาหนะ').selectOption({ label: 'รถเก๋ง' })
  const brand = page.getByRole('combobox', { name: 'ยี่ห้อ' })
  await brand.fill('Toyota'); await brand.press('Enter')
  await page.getByLabel('รุ่น').fill('Corolla')
  await page.locator('select').filter({ has: page.locator('option', { hasText: 'เลือกสี' }) }).selectOption({ label: 'ขาว' })
  const org = page.getByRole('combobox', { name: 'หน่วยงาน' })
  await org.fill('สภ.เมือง'); await org.press('Enter')
  await page.getByRole('button', { name: 'ถัดไป' }).click()
  // 3. contact
  await page.getByLabel('ชื่อผู้ประสานงาน').fill('สมชาย ใจดี')
  await page.getByLabel('เบอร์โทรศัพท์').fill('081-234-5678')
  await page.getByLabel('ความสัมพันธ์กับรถ').selectOption({ label: 'เจ้าของรถ' })
  await page.getByLabel('ประเภทผู้ใช้รถ').selectOption({ label: 'ส.ต.ต. – ด.ต.' })
  await page.getByRole('button', { name: 'ถัดไป' }).click()
  // 4. five photos
  // a camera-sized JPEG made in the browser (the device checks and compresses it like a phone photo)
  const jpeg = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const x = c.getContext('2d'); x.fillStyle = '#2a6f4f'; x.fillRect(0, 0, 1600, 1200); x.fillStyle = '#fff'; x.fillRect(400, 300, 800, 600); return c.toDataURL('image/jpeg', 0.85).split(',')[1] }), 'base64')
  for (const input of await page.locator('input[type=file]').all()) await input.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: jpeg })
  await expect(page.locator('img[alt$="ที่เลือก"]')).toHaveCount(5)
  await page.getByRole('button', { name: 'ถัดไป' }).click()
  // 5. review: the notice must be accepted first
  await expect(page.locator('[data-public-notice]')).toContainText('ใช้เพื่อการลงทะเบียน')
  const send = page.getByRole('button', { name: 'ส่งคำขอลงทะเบียน' })
  await expect(send).toBeDisabled()
  await page.locator('[data-accept-notice]').check()
  await expectNoSeriousA11y(page)
  await send.click()
  await expect(page.locator('[data-receipt-code]')).toHaveText('P6-7K3Q-9A')
  const intake = api.calls.filter((c) => ['campaigns.validate', 'photos.upload', 'registrations.submit'].includes(c.op))
  expect(intake.length).toBe(7)
  expect(intake.every((c) => !c.hasSession)).toBe(true) // the public path: never a session
  expect(api.calls.find((c) => c.op === 'registrations.submit').payload).toMatchObject({ plate: 'ขข 5678', province: '30', contactPhone: '+66812345678', referenceVersion: 'ref-e2e' })
  // PUB-E2E-03 (UC-REG-04): from the receipt to the status page; a wrong phone reads "not found" (no hint)
  await page.locator('[data-status-link]').click()
  await expect(page.locator('[data-status-receipt]')).toHaveValue('P6-7K3Q-9A')
  await page.locator('[data-status-last4]').fill('0000')
  await page.getByRole('button', { name: 'ตรวจสถานะ' }).click()
  await expect(page.getByRole('alert')).toContainText('ไม่พบคำขอ')
  await page.locator('[data-status-last4]').fill('5678')
  await page.getByRole('button', { name: 'ตรวจสถานะ' }).click()
  await expect(page.locator('[data-status-badge]')).toHaveText('รอเจ้าหน้าที่ตรวจสอบ')
  await expectNoSeriousA11y(page)
})
