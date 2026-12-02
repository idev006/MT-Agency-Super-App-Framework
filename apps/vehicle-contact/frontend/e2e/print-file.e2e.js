// The file a print shop gets, end to end in a real browser (owner 2026-12-02: "ในส่วนของการเตรียมไฟล์ เพื่อส่งให้ร้าน คุณสร้าง
// testcases ให้ครบ และ ทำ automate test"). Case list: docs/PRINT_FILE_TEST_CASES.md. The mock has 3 vehicles: v1 READY,
// v2 / v3 cannot print (REISSUE_NEEDED, NO_ACTIVE_QR).
import { readFileSync } from 'node:fs'
import { test, expect, signIn } from './fixtures.js'
import { CORE_URL } from '../playwright.config.js'

async function sheet(page) {
  await signIn(page, '/#/app/admin/qr-print')
  await page.getByRole('button', { name: 'เลือกทั้งหน้า' }).click()
  await page.getByRole('button', { name: 'สร้างแผ่น QR', exact: true }).click()
  await expect(page.getByRole('heading', { name: /แผ่น QR พร้อมพิมพ์/ })).toBeVisible()
}
async function downloadPdf(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-roll-pdf]').click()])
  return { name: download.suggestedFilename(), pdf: readFileSync(await download.path()).toString('latin1') }
}
// the embedded JPEG pictures: [width px, height px]
const jpegs = (pdf) => [...pdf.matchAll(/<<([^>]*?\/Filter \/DCTDecode[^>]*?)>>/g)].map((m) => [+/\/Width (\d+)/.exec(m[1])[1], +/\/Height (\d+)/.exec(m[1])[1]])

test('PF-E2E-01 only the vehicles that can print go in the file; the others are listed with why; the step says what is CMYK', async ({ page }) => {
  await sheet(page)
  await expect(page.getByRole('heading', { name: 'แผ่น QR พร้อมพิมพ์ 1 ดวง' })).toBeVisible()
  const warn = page.getByRole('status').filter({ hasText: 'คันพิมพ์ไม่ได้' })
  await expect(warn).toContainText('2 คันพิมพ์ไม่ได้')
  await expect(warn).toContainText('ต้องออก QR ใหม่ก่อนพิมพ์')
  await expect(warn).toContainText('ยังไม่มี QR ที่ใช้งานอยู่')
  await expect(warn.getByRole('link', { name: 'ไปออก QR' })).toHaveCount(2)
  await expect(page.locator('.qr-print-area [data-sticker]')).toHaveCount(1)
  await expect(page.locator('[data-colour-text]')).toContainText('เวกเตอร์ CMYK')
  await expect(page.locator('[data-colour-text]')).toContainText('ภาพ RGB 600 dpi')
  await expect(page.locator('[data-print-100]')).toContainText('Actual size')
})

test('PF-E2E-02 the PDF the shop opens: one sticker face at 600 dpi or more, opaque, no fonts, not locked, the profile and date in the file name', async ({ page }, info) => {
  test.skip(info.project.name.includes('phone'), 'download checked on desktop')
  test.slow()
  await sheet(page)
  await page.getByRole('combobox', { name: 'พิมพ์ที่' }).selectOption('office-a4')
  const size = Number(await page.locator('.qr-print-area [data-sticker="v1"]').getAttribute('data-size'))
  const { name, pdf } = await downloadPdf(page)
  expect(name).toMatch(/^p6-stickers-office-a4-\d{4}-\d{2}-\d{2}\.pdf$/)
  expect(pdf.startsWith('%PDF-')).toBe(true)
  expect(pdf).not.toMatch(/\/Encrypt/)
  expect(pdf).not.toMatch(/\/Type \/Font\b/) // the Thai text is inside the face picture: the shop needs no font
  expect(pdf).not.toMatch(/\/SMask/)
  const faces = jpegs(pdf)
  expect(faces.length).toBe(1) // v1 only
  const minPx = Math.floor((size * 10 / 25.4) * 600)
  for (const [w, h] of faces) { expect(w).toBeGreaterThanOrEqual(minPx); expect(h).toBe(w) }
  await page.getByRole('button', { name: 'ยังไม่ได้พิมพ์' }).click()
  await expect(page.getByRole('dialog', { name: 'พิมพ์เรียบร้อยแล้วหรือยัง' })).toHaveCount(0)
})

test('PF-E2E-03 "พิมพ์แล้ว บันทึก" marks only the vehicles in the file, shows the result and goes back to the list', async ({ page, api }) => {
  await sheet(page)
  await page.locator('[data-confirm-printed-open]').click()
  const dialog = page.getByRole('dialog', { name: 'พิมพ์เรียบร้อยแล้วหรือยัง' })
  await expect(dialog).toContainText('พิมพ์ครบ 1 คัน')
  await dialog.locator('[data-confirm-printed]').click()
  await expect(page.locator('[data-mark-result]')).toContainText('บันทึกว่าพิมพ์แล้ว 1 คัน')
  expect(api.calls.filter((c) => c.op === 'qr.markPrinted').map((c) => c.payload)).toEqual([{ vehicleIds: ['v1'] }])
  await expect(page.getByRole('button', { name: 'สร้างแผ่น QR', exact: true })).toBeVisible() // back to step 1
})

test('PF-E2E-04 saving "printed" fails → the error shows in the dialog, nothing is marked; a retry saves', async ({ page, api }) => {
  let failOnce = true
  await page.route(`${CORE_URL}**`, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}')
    if (failOnce && `${body.group}.${body.action}` === 'qr.markPrinted') {
      failOnce = false
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, data: null, error: { code: 'E2E_DOWN', message: 'e2e' }, requestId: 'e2e' }) })
    }
    return route.fallback()
  })
  await sheet(page)
  await page.locator('[data-confirm-printed-open]').click()
  const dialog = page.getByRole('dialog', { name: 'พิมพ์เรียบร้อยแล้วหรือยัง' })
  await dialog.locator('[data-confirm-printed]').click()
  await expect(dialog.getByRole('alert')).toContainText('บันทึกไม่สำเร็จ')
  await expect(page.locator('[data-mark-result]')).toHaveCount(0)
  expect(api.calls.filter((c) => c.op === 'qr.markPrinted')).toHaveLength(0) // the failed call never reached the store
  await dialog.locator('[data-confirm-printed]').click()
  await expect(page.locator('[data-mark-result]')).toContainText('บันทึกว่าพิมพ์แล้ว 1 คัน')
})

test('PF-E2E-05 "กลับไปเลือกรถ" leaves the sheet without marking anything; the codes are gone from the page', async ({ page, api }) => {
  await sheet(page)
  await page.getByRole('button', { name: 'กลับไปเลือกรถ' }).click()
  await expect(page.getByRole('button', { name: 'สร้างแผ่น QR', exact: true })).toBeVisible()
  await expect(page.locator('.qr-print-area')).toHaveCount(0)
  expect(api.calls.some((c) => c.op === 'qr.markPrinted')).toBe(false)
})
