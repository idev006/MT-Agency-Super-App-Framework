// Vehicle detail (redesigned overview + tabs), QR card, the QR print page and the sticker link flow.
import { test, expect, signIn, expectTableRules, openSettingsTab } from './fixtures.js'

test('registry → vehicle drawer: overview first, primary contact call link, every tab table follows the rules', async ({ page }) => {
  await signIn(page, '/#/app/vehicles/registry')
  await expect(page.getByRole('table', { name: 'ทะเบียนยานพาหนะที่อนุมัติ' })).toBeVisible()
  await expectTableRules(page)
  await page.getByRole('button', { name: 'ดูรายละเอียด' }).first().click()
  const drawer = page.getByRole('dialog', { name: /กข1234/ })
  await expect(drawer.getByRole('tab', { name: 'ภาพรวม' })).toHaveAttribute('aria-selected', 'true')
  await expect(drawer.getByRole('heading', { name: 'ผู้ติดต่อหลัก' })).toBeVisible()
  await expect(drawer.getByRole('link', { name: /โทรหา/ })).toHaveAttribute('href', 'tel:+66800000001')
  for (const tab of ['ประวัติ', 'QR และประวัติ QR', 'ที่มาและคำขอ', 'การเข้าดู']) {
    await drawer.getByRole('tab', { name: tab, exact: true }).click()
    await expectTableRules(page)
  }
  // QR tab: the current QR is shown with a print link (qr.export, audited server-side)
  await drawer.getByRole('tab', { name: 'QR และประวัติ QR' }).click()
  await expect(drawer.locator('[data-current-qr] img')).toBeVisible()
  await expect(drawer.getByRole('link', { name: 'พิมพ์ QR คันนี้' })).toBeVisible()
})

test('QR print: pick vehicles → sheet with READY stickers, others listed with the reason', async ({ page, api }) => {
  await signIn(page, '/#/app/admin/qr-print')
  await expect(page.getByRole('table', { name: 'เลือกรถสำหรับพิมพ์ QR' })).toBeVisible()
  await page.getByRole('button', { name: 'เลือกทั้งหน้า' }).click()
  await expect(page.getByText('เลือกแล้ว 3 / 100 คัน')).toBeVisible()
  await page.getByRole('button', { name: 'สร้างแผ่น QR', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'แผ่น QR พร้อมพิมพ์ 1 ดวง' })).toBeVisible()
  // VC-ADR-076: one layout for every printer; "พิมพ์เอง A4" previews at its real size
  await page.getByRole('combobox', { name: 'พิมพ์ที่' }).selectOption('office-a4')
  const sticker = page.locator('.qr-print-area [data-sticker="v1"]')
  await expect(sticker).toContainText('กข 1234') // owner 2026-12-02: letters, space, number on the sticker
  await expect(sticker).toContainText('ตำรวจภูธรภาค 6')
  await expect(sticker.locator('.qr-face__qr')).toBeVisible() // the QR (vector; the badge is its own img since VC-ADR-074)
  await expect(page.getByText('2 คันพิมพ์ไม่ได้')).toBeVisible()
  await expect(page.getByText(/ต้องออก QR ใหม่ก่อนพิมพ์/)).toBeVisible()
  expect(api.calls.find((c) => c.op === 'qr.export').payload.vehicleIds.sort()).toEqual(['v1', 'v2', 'v3'])
  // red (พล.ต.ต. ขึ้นไป) = 8 × 8 cm by default; the printed size is real: 80 mm at 96 dpi ≈ 302 px
  await expect(sticker).toHaveAttribute('data-size', '8')
  expect(Math.round((await sticker.boundingBox()).width)).toBe(302)
  await expect(page.locator('[data-sheet-summary]')).toContainText('แดง 8 × 8 ซม.: 1 ดวง')
  await page.getByRole('combobox', { name: 'ขนาด' }).selectOption('5')
  expect(Math.round((await sticker.boundingBox()).width)).toBe(189) // 50 mm
  await expect(page.locator('[data-sheet-layout]')).toContainText('กระดาษ A4 แนวตั้ง (210 × 297 มม.) · 1 หน้า')
  // the shop's roll: the same sticker, the roll's width
  await page.getByRole('combobox', { name: 'พิมพ์ที่' }).selectOption('roll-120')
  await expect(page.locator('[data-sheet-layout]')).toContainText('ม้วนกว้าง 120 ซม. · 1 ไฟล์')
  await expect(page.getByRole('combobox', { name: 'รูปแบบ' })).toHaveCount(0) // the old print modes are gone
})

test('person types + sticker colours (VC-ADR-038): a system admin changes a colour → the print uses it', async ({ page, api }) => {
  test.slow() // two pages + a dialog; under a full parallel run on a cold dev server it went past 30 s (stress run 2026-11-28)
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'รูปและสติกเกอร์')
  const table = page.getByRole('table', { name: 'ประเภทบุคคลและสีสติกเกอร์' })
  await expect(table).toBeVisible()
  await expectTableRules(page)
  await expect(table.getByRole('row')).toHaveCount(7) // header + 6 default types
  // change the colour of "พล.ต.ต. ขึ้นไป" (vehicle v1) to orange
  await table.getByRole('row', { name: /พล\.ต\.ต\. ขึ้นไป/ }).getByRole('button', { name: 'แก้ไข' }).click()
  const dialog = page.getByRole('dialog', { name: 'แก้ไขประเภทบุคคล' })
  await dialog.getByLabel('ชื่อสี').fill('ส้ม')
  await dialog.getByLabel('รหัสสี').fill('#ff7a00')
  await dialog.getByRole('button', { name: 'บันทึก' }).click()
  await expect(page.getByText('บันทึกประเภทบุคคลและสีสติกเกอร์แล้ว')).toBeVisible()
  const sent = api.calls.filter((c) => c.op === 'system.config.update').at(-1).payload.values.sticker_categories
  expect(sent).toHaveLength(6)
  expect(sent[0]).toEqual({ code: 'GENERAL_OFFICER', label: 'พล.ต.ต. ขึ้นไป', colour: 'ส้ม', hex: '#ff7a00', size: 8, active: true })
  // add a new person type
  await page.getByRole('button', { name: 'เพิ่มประเภท' }).click()
  const add = page.getByRole('dialog', { name: 'เพิ่มประเภทบุคคล' })
  await add.getByLabel('ประเภทบุคคล').fill('ข้าราชการบำนาญ')
  await add.getByLabel('ชื่อสี').fill('ฟ้า')
  await add.getByRole('button', { name: 'บันทึก' }).click()
  await expect(table.getByRole('row')).toHaveCount(8)
  // the print page now draws v1 in orange
  await page.goto('/#/app/admin/qr-print')
  await page.getByRole('button', { name: 'เลือกทั้งหน้า' }).click()
  await page.getByRole('button', { name: 'สร้างแผ่น QR', exact: true }).click()
  const sticker = page.locator('.qr-print-area [data-sticker="v1"]')
  await expect(sticker).toHaveCSS('background-color', 'rgb(255, 122, 0)')
  await expect(sticker).toHaveCSS('color', 'rgb(17, 17, 17)') // dark text on orange
})

test('print UX (live review 2026-11-26): select all at once, action bar stays at hand, steps; the file is the app PDF', async ({ page }) => {
  await signIn(page, '/#/app/admin/qr-print')
  await page.getByRole('button', { name: /เลือกทั้งหมด \(3 คัน\)/ }).click()
  await expect(page.getByText('เลือกแล้ว 3 / 100 คัน')).toBeVisible()
  const bar = page.locator('[data-print-bar]')
  await expect(bar).toContainText('เลือกแล้ว 3 คัน')
  await bar.getByRole('button', { name: 'สร้างแผ่น QR (3 คัน)' }).click()
  await expect(page.locator('[data-roll-steps] li')).toHaveCount(4) // pick + file, what is in it, print at 100 %, confirm printed (VC-ADR-042)
  // VC-ADR-076: the browser's own print is gone — the file is the app-built PDF (sticker-print.e2e.js SP-E2E-02 / -04)
  await expect(page.locator('.qr-print-root')).toHaveCount(0)
})

test('print filters (VC-ADR-042): not printed by default; unit / type / plate; confirm printed moves the vehicle out', async ({ page, api }, info) => {
  test.slow() // many filter round trips + print + confirm; same cold-start timeout as above (stress run 2026-11-28)
  await signIn(page, '/#/app/admin/qr-print')
  const table = page.getByRole('table', { name: 'เลือกรถสำหรับพิมพ์ QR' })
  await expect(table).toBeVisible()
  const first = api.calls.find((c) => c.op === 'vehicles.list').payload
  expect(first).toMatchObject({ printState: 'NOT_PRINTED', withFilterOptions: true })
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expectTableRules(page)
  await expect(table).toContainText('สภ.ปากช่อง')
  await page.locator('[data-filter="org"]').selectOption('o2')
  await expect(table.locator('tbody tr')).toHaveCount(2)
  expect(api.calls.filter((c) => c.op === 'vehicles.list').at(-1).payload.organizationId).toBe('o2')
  await expect(page).toHaveURL(/org=o2/)
  await page.locator('[data-filter="type"]').selectOption('GENERAL_OFFICER')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'ล้างตัวกรอง' }).click()
  await page.locator('[data-filter="plate"]').fill('กข 1234')
  await page.getByRole('button', { name: 'ค้นหา', exact: true }).click()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  // print v1, then confirm → it leaves "ยังไม่พิมพ์"
  await page.getByRole('button', { name: 'เลือกทั้งหน้า' }).click()
  await page.getByRole('button', { name: 'สร้างแผ่น QR', exact: true }).click()
  // VC-ADR-076: the file is the app PDF; one file → the confirm dialog follows (phone: confirm by the button)
  if (info.project.name.includes('phone')) await page.locator('[data-confirm-printed-open]').click()
  else await Promise.all([page.waitForEvent('download'), page.locator('[data-roll-pdf]').click()])
  const dialog = page.getByRole('dialog', { name: 'พิมพ์เรียบร้อยแล้วหรือยัง' })
  await expect(dialog).toContainText('พิมพ์ครบ 1 คัน')
  await dialog.locator('[data-confirm-printed]').click()
  await expect(page.locator('[data-mark-result]')).toContainText('บันทึกว่าพิมพ์แล้ว 1 คัน')
  expect(api.calls.find((c) => c.op === 'qr.markPrinted').payload).toEqual({ vehicleIds: ['v1'] })
  await page.locator('[data-filter="plate"]').fill('')
  await page.locator('[data-filter="print"]').selectOption('NOT_PRINTED')
  await expect(table.locator('tbody tr')).toHaveCount(2)
  await page.locator('[data-filter="print"]').selectOption('PRINTED')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table).toContainText('พิมพ์แล้ว')
})
