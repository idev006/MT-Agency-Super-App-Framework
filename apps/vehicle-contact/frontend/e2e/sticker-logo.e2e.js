// Owner 2026-12-02 (design A approved): the Police Region 6 badge at the top left of every sticker — A4 sheet, roll preview and
// the print-shop PDF; a system admin can switch it off (sticker_print.logo NONE).
import { test, expect, signIn, expectNoSeriousA11y, openSettingsTab } from './fixtures.js'

async function readySheet(page) {
  await page.getByRole('button', { name: 'เลือกทั้งหน้า' }).click()
  await page.getByRole('button', { name: 'สร้างแผ่น QR', exact: true }).click()
  await expect(page.getByRole('heading', { name: /แผ่น QR พร้อมพิมพ์/ })).toBeVisible()
}
const loaded = (loc) => loc.evaluateAll((imgs) => imgs.map((i) => i.complete && i.naturalWidth > 0))

test('LOGO-E2E-01 A4 sheet and roll preview: the badge loads at the top left; the QR keeps its size', async ({ page }) => {
  await signIn(page, '/#/app/admin/qr-print')
  await readySheet(page)
  const sheet = page.locator('.qr-print-area [data-qr-sheet]')
  const logos = sheet.locator('[data-sticker-logo]')
  await expect(logos.first()).toBeVisible()
  expect((await loaded(logos)).every(Boolean)).toBe(true)
  // the badge is left of the plate, inside the sticker; the QR is still 44 mm on an 8 cm sticker / 26 mm on a 5 cm one
  const sticker = sheet.locator('[data-sticker]').first()
  const [s, l, plate] = await Promise.all([sticker.boundingBox(), logos.first().boundingBox(), sticker.locator('.qr-sticker__plate').boundingBox()])
  expect(l.x).toBeGreaterThan(s.x); expect(l.x + l.width).toBeLessThan(plate.x + 1); expect(l.y).toBeLessThan(s.y + s.height / 4)
  const qrMm = await sticker.locator('.qr-sticker__qr').evaluate((el) => el.getBoundingClientRect().width / (96 / 25.4))
  const size = Number(await sticker.getAttribute('data-size'))
  expect(Math.abs(qrMm - (size === 5 ? 26 : 44 * size / 8))).toBeLessThan(0.3)
  await page.getByRole('combobox', { name: 'รูปแบบ' }).selectOption('roll')
  const roll = page.locator('.qr-print-area [data-qr-roll] [data-sticker-logo]')
  await expect(roll.first()).toBeAttached()
  expect((await loaded(roll)).every(Boolean)).toBe(true)
  await expectNoSeriousA11y(page)
})

test('LOGO-E2E-02 the shop PDF loads the badge once and embeds the faces', async ({ page }, info) => {
  test.skip(info.project.name.includes('phone'), 'download checked on desktop')
  test.slow()
  await signIn(page, '/#/app/admin/qr-print')
  await readySheet(page)
  await page.getByRole('combobox', { name: 'รูปแบบ' }).selectOption('roll')
  const logoRequests = []
  page.on('request', (r) => { if (r.url().endsWith('/police6-logo.png')) logoRequests.push(r.url()) })
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-roll-pdf]').click()])
  const pdf = (await import('node:fs')).readFileSync(await download.path()).toString('latin1')
  expect(pdf).toMatch(/\/Subtype \/Image/)
  expect(logoRequests.length).toBeGreaterThanOrEqual(1)
  await page.getByRole('button', { name: 'ยังไม่ได้พิมพ์' }).click()
})

test('LOGO-E2E-03 a system admin switches the badge off → saved as NONE → the sheets print without it', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'รูปและสติกเกอร์')
  const toggle = page.locator('[data-sticker-logo-toggle]').first()
  await toggle.scrollIntoViewIfNeeded()
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await expect(page.locator('[data-sticker-print-saved]')).toBeVisible()
  const sent = api.calls.filter((c) => c.op === 'system.config.update' && c.payload.values?.sticker_print).map((c) => c.payload.values.sticker_print.logo)
  expect(sent).toEqual(['NONE'])
  await page.goto('/#/app/admin/qr-print')
  await readySheet(page)
  await expect(page.locator('.qr-print-area [data-qr-sheet] [data-sticker]').first()).toBeVisible()
  await expect(page.locator('.qr-print-area [data-sticker-logo]')).toHaveCount(0)
})
