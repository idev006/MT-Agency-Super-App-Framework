// VC-ADR-070: stickers for a print shop that prints on a roll and die-cuts by a magenta line; every print-shop value is a
// system-admin setting (sizes offered + print-shop profiles).
import { test, expect, signIn, expectNoSeriousA11y, openSettingsTab } from './fixtures.js'

async function rollSheet(page, { signedIn = false } = {}) {
  if (signedIn) await page.goto('/#/app/admin/qr-print')
  else await signIn(page, '/#/app/admin/qr-print')
  await page.getByRole('button', { name: 'เลือกทั้งหน้า' }).click()
  await page.getByRole('button', { name: 'สร้างแผ่น QR', exact: true }).click()
  await expect(page.getByRole('heading', { name: /แผ่น QR พร้อมพิมพ์/ })).toBeVisible()
}

test('SP-E2E-01 roll mode: the 120 cm profile by default, a 1 mm black border outside each sticker (the die-cut guide), a frame, no cut path, vector QR, area + use shown', async ({ page }) => {
  await rollSheet(page)
  const roll = page.locator('.qr-print-area [data-qr-roll]')
  await expect(roll).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'พิมพ์ที่' })).toHaveValue('roll-120')
  await expect(roll.locator('[data-cut-line]')).toHaveCount(0) // owner: the shop cuts along the black border
  await expect(roll.locator('[data-qr-vector]')).toHaveCount(1)
  await expect(page.locator('[data-sheet-layout]')).toContainText('ม้วนกว้าง 120 ซม. · 1 ไฟล์ · ยาวรวม 9.7 ซม.')
  // profile v2 (the shop's sample): a 1 mm black border ring outside the artwork, a frame 2 mm further out
  await expect(roll.locator('[data-border]')).toHaveAttribute('stroke', '#000000')
  await expect(roll.locator('[data-border]')).toHaveAttribute('stroke-width', '1')
  await expect(roll.locator('[data-frame]')).toHaveCount(1)
  await expect(roll.locator('[data-frame]')).toHaveAttribute('width', '86.25')
  await expect(roll.locator('[data-frame]')).toHaveAttribute('rx', '4.875')
  await expect(roll.locator('[data-frame]')).toHaveAttribute('stroke-width', '0.25')
  await expect(page.locator('[data-roll-steps]')).toContainText('ขอบดำ 1 มม. อยู่นอกลายของทุกดวง = แนวไดคัท')
    // the sizes setting drives the size menu: 10 cm is offered
  await page.getByRole('combobox', { name: 'ขนาด' }).selectOption('10')
  await expect(roll.locator('[data-sticker="v1"]')).toHaveAttribute('data-size', '10')
  await expect(page.locator('[data-sheet-layout]')).toContainText('ยาวรวม 11.7 ซม.')
  await expectNoSeriousA11y(page)
})

// VC-ADR-076 (owner "ไม่ว่าจะพิมพ์ที่ไหน ควรออกมาเหมือนกัน"): the office printer uses the same layout and the same app PDF
test('SP-E2E-02 "พิมพ์เอง A4": the same sticker layout on A4 pages (8 mm edge), the PDF is A4, "print at 100 %" shown; no browser print', async ({ page }, info) => {
  test.skip(info.project.name.includes('phone'), 'download checked on desktop')
  test.slow()
  await rollSheet(page)
  await expect(page.getByRole('button', { name: /พิมพ์ \/ บันทึกเป็น PDF/ })).toHaveCount(0)
  await page.getByRole('combobox', { name: 'พิมพ์ที่' }).selectOption('office-a4')
  await expect(page.locator('[data-sheet-layout]')).toContainText('กระดาษ A4 แนวตั้ง (210 × 297 มม.) · 1 หน้า')
  await expect(page.locator('[data-print-100]')).toContainText('มาตราส่วน 100%')
  const file = page.locator('.qr-print-area [data-roll-file]').first()
  const mm = await file.evaluate((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height].map((px) => Math.round(px / (96 / 25.4))))
  expect(mm).toEqual([210, 297]) // the preview at its real size
  await expect(page.locator('.qr-print-area [data-border]').first()).toHaveAttribute('stroke-width', '1')
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-roll-pdf]').click()])
  const pdf = (await import('node:fs')).readFileSync(await download.path()).toString('latin1')
  const boxes = [...pdf.matchAll(/\/MediaBox \[ 0 0 ([\d.]+) ([\d.]+) \]/g)].map((m) => [Math.round(+m[1] / 72 * 25.4), Math.round(+m[2] / 72 * 25.4)])
  expect(boxes).toEqual([[210, 297]])
  expect(pdf).not.toMatch(/\/SMask/) // flatten (default): one opaque image per face, no transparency
  await page.getByRole('button', { name: 'ยังไม่ได้พิมพ์' }).click()
  await expectNoSeriousA11y(page)
})

test('SP-E2E-03 a system admin adds a print shop (spot CutContour, dashed, square) → the print page offers it and says the spot colour needs the app PDF', async ({ page, api }) => {
  test.slow()
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'รูปและสติกเกอร์')
  const card = page.locator('[data-sticker-print]')
  await expect(card).toContainText('ม้วน 120 ซม.')
  await expect(card.locator('[data-size-chip]')).toHaveCount(3)
  await card.locator('[data-print-profile-add]').click()
  const form = page.locator('[data-print-profile-form]')
  await form.locator('[data-profile-field="name"]').fill('ร้าน B แผ่น A3')
  await form.locator('[data-profile-field="rollWidthMm"]').fill('330')
  await form.locator('[data-profile-field="maxLengthMm"]').fill('480')
  await form.locator('[data-profile-field="cutLine"]').selectOption('SPOT')
  await form.locator('[data-profile-field="lineStyle"]').selectOption('DASHED')
  await form.locator('[data-profile-field="corner"]').selectOption('SQUARE')
  await form.locator('[data-profile-field="pricePerSqm"]').fill('180')
  await form.locator('[data-profile-field="frameCut"]').check()
  await expect(form.locator('[data-profile-preview]')).toContainText('เส้นกรอบถูกตัดด้วย')
  await expectNoSeriousA11y(page)
  await form.locator('[data-print-profile-save]').click()
  await expect(card.locator('[data-sticker-print-saved]')).toBeVisible()
  const sent = api.calls.filter((c) => c.op === 'system.config.update').at(-1).payload.values.sticker_print
  expect(sent.profiles.at(-1)).toMatchObject({ name: 'ร้าน B แผ่น A3', rollWidthMm: 330, cutLine: 'SPOT', spotName: 'CutContour', lineStyle: 'DASHED', corner: 'SQUARE', cornerRadiusMm: 0, pricePerSqm: 180, borderMm: 1, frame: true, frameCut: true, paddingMm: 2, marginMm: 3 })
  const newId = sent.profiles.at(-1).id // after the two default profiles (VC-ADR-076: + office-a4)
  expect(newId).toBe('shop-3')
  await expect(card.locator(`[data-print-profile="${newId}"]`)).toContainText('สีพิเศษ CutContour')
  // a size an active person type uses (8 cm) has no remove button; 10 cm (unused) does
  await expect(card.getByRole('button', { name: 'เอาขนาด 8 ซม. ออก' })).toHaveCount(0)
  await expect(card.getByRole('button', { name: 'เอาขนาด 10 ซม. ออก' })).toHaveCount(1)
  // the print page offers the new profile
  await rollSheet(page, { signedIn: true })
  await page.getByRole('combobox', { name: 'พิมพ์ที่' }).selectOption(newId)
  await expect(page.locator('[data-sheet-layout]')).toContainText('ม้วนกว้าง 33 ซม.')
  await expect(page.locator('[data-sheet-layout]')).toContainText('ค่าพิมพ์ประมาณ')
  await expect(page.locator('.qr-print-area [data-cut-line="sticker"]')).toHaveAttribute('stroke-dasharray', '2 1')
  await expect(page.locator('.qr-print-area [data-cut-line="frame"]')).toHaveAttribute('stroke', '#ff00ff') // the cutter follows the frame too
  await expect(page.locator('[data-roll-steps]')).toContainText('CutContour')
})

test('SP-E2E-04 PR 3: "สร้างไฟล์ PDF สำหรับร้าน" downloads the app-built PDF — roll-sized page, black border, no cut path by default', async ({ page }, info) => {
  test.skip(info.project.name.includes('phone'), 'download checked on desktop')
  test.slow()
  await rollSheet(page)
  const read = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-roll-pdf]').click()])
    expect(download.suggestedFilename()).toMatch(/^p6-stickers-[a-z0-9-]+-\d{4}-\d{2}-\d{2}\.pdf$/)
    return (await import('node:fs')).readFileSync(await download.path()).toString('latin1')
  }
  const pdf = await read()
  const box = [...pdf.matchAll(/\/MediaBox \[ 0 0 ([\d.]+) ([\d.]+) \]/g)].map((m) => [Math.round(+m[1] / 72 * 25.4), Math.round(+m[2] / 72 * 25.4)])
  expect(box).toEqual([[1200, 97]])
  expect(pdf).not.toMatch(/Separation/)
  expect(pdf).toMatch(/\/Subtype \/Image/) // the face drawn by the browser
  await expect(page.getByRole('dialog', { name: 'พิมพ์เรียบร้อยแล้วหรือยัง' })).toBeVisible() // then confirm printed
  await page.getByRole('button', { name: 'ยังไม่ได้พิมพ์' }).click()
  // the spot colour (CutContour) and the magenta path are checked in tests/roll-pdf.test.js (SP-PDF-01 / -02)
})

// VC-ADR-076 (owner "เตรียมไว้ดีกว่า จะได้ไม่ต้อง build บ่อยๆ"): a shop's sheet + its cutter software, set by a system admin
test('SP-E2E-05 a system admin adds a shop that prints A3 landscape on a Mimaki: the preset fills the cut colour + one file per page; the print page lays out A3', async ({ page, api }) => {
  test.slow()
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'รูปและสติกเกอร์')
  const card = page.locator('[data-sticker-print]')
  await expect(card.locator('[data-print-profile="office-a4"] [data-profile-media]')).toContainText('กระดาษ A4 แนวตั้ง (210 × 297 มม.)')
  await card.locator('[data-print-profile-add]').click()
  const form = page.locator('[data-print-profile-form]')
  await form.locator('[data-profile-field="name"]').fill('ร้าน C A3 Mimaki')
  await form.locator('[data-profile-field="media"]').selectOption('SHEET')
  await expect(form.locator('[data-profile-field="rollWidthMm"]')).toHaveCount(0) // a sheet's size is its paper's
  await form.locator('[data-profile-field="paper"]').selectOption('A3')
  await form.locator('[data-profile-field="orientation"]').selectOption('LANDSCAPE')
  await form.locator('[data-profile-field="cutter"]').selectOption('MIMAKI')
  await expect(form.locator('[data-profile-field="cutLine"]')).toHaveValue('SPOT')
  await expect(form.locator('[data-profile-field="spotName"]')).toHaveValue('CutContour')
  await expect(form.locator('[data-profile-field="pagePerFile"]')).toBeChecked()
  await expect(form.locator('[data-profile-field="registrationMarks"]')).not.toBeChecked()
  await expectNoSeriousA11y(page)
  await form.locator('[data-print-profile-save]').click()
  await expect(card.locator('[data-sticker-print-saved]')).toBeVisible()
  const sent = api.calls.filter((c) => c.op === 'system.config.update').at(-1).payload.values.sticker_print.profiles.at(-1)
  expect(sent).toMatchObject({ media: 'SHEET', paper: 'A3', orientation: 'LANDSCAPE', rollWidthMm: 420, maxLengthMm: 297, cutter: 'MIMAKI', cutLine: 'SPOT', spotName: 'CutContour', pagePerFile: true, flatten: true, registrationMarks: false })
  await rollSheet(page, { signedIn: true })
  await page.getByRole('combobox', { name: 'พิมพ์ที่' }).selectOption(sent.id)
  await expect(page.locator('[data-sheet-layout]')).toContainText('กระดาษ A3 แนวนอน (420 × 297 มม.) · 1 หน้า')
  await expect(page.locator('[data-roll-steps]')).toContainText('Mimaki (RasterLink) · แยกไฟล์ละหน้า')
})

// owner 2026-12-02 "ทำให้รองรับ Konica minolta 84HC": a sheet press (long custom sheet) + a separate cutter
test('SP-E2E-06 a digital press shop: a custom 330 × 1300 mm sheet, the press preset → a print file and a separate cut file', async ({ page, api }) => {
  test.slow()
  await signIn(page, '/#/app/admin/settings')
  await openSettingsTab(page, 'รูปและสติกเกอร์')
  const card = page.locator('[data-sticker-print]')
  await card.locator('[data-print-profile-add]').click()
  const form = page.locator('[data-print-profile-form]')
  await form.locator('[data-profile-field="name"]').fill('ร้าน D Konica')
  await form.locator('[data-profile-field="media"]').selectOption('SHEET')
  await form.locator('[data-profile-field="paper"]').selectOption('CUSTOM')
  await expect(form.locator('[data-profile-field="orientation"]')).toHaveCount(0)
  await form.locator('[data-profile-field="rollWidthMm"]').fill('330')
  await form.locator('[data-profile-field="maxLengthMm"]').fill('1300')
  await form.locator('[data-profile-field="cutter"]').selectOption('DIGITAL_PRESS')
  await expect(form.locator('[data-profile-field="separateCutFile"]')).toBeChecked()
  await expect(form.locator('[data-profile-field="spotName"]')).toHaveValue('CutContour')
  await form.locator('[data-print-profile-save]').click()
  await expect(card.locator('[data-sticker-print-saved]')).toBeVisible()
  const sent = api.calls.filter((c) => c.op === 'system.config.update').at(-1).payload.values.sticker_print.profiles.at(-1)
  expect(sent).toMatchObject({ media: 'SHEET', paper: 'CUSTOM', rollWidthMm: 330, maxLengthMm: 1300, cutter: 'DIGITAL_PRESS', separateCutFile: true })
  await expect(card.locator(`[data-print-profile="${sent.id}"] [data-profile-media]`)).toContainText('กระดาษกำหนดขนาดเอง 330 × 1300 มม.')
})
