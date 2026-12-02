// VC-ADR-077: the print page's words moved to domain/qr/print-texts.js unchanged
import { describe, expect, it } from 'vitest'
import { CUTTER_PRESETS, STICKER_PRINT_DEFAULTS } from '../src/domain/qr/sticker-print.js'
import { colourText, cutStepText, fileStepText, pdfFileName, profileLabel, rollText } from '../src/domain/qr/print-texts.js'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

const [roll, office] = STICKER_PRINT_DEFAULTS.profiles

describe('print page texts', () => {
  it('PT-01 profile label and file step for a roll and a sheet', () => {
    expect(profileLabel(roll)).toBe(`${roll.name} — ม้วนกว้าง 120 ซม.`)
    expect(profileLabel(office)).toMatch(/^พิมพ์เอง A4 — กระดาษ .*A4.* แนวตั้ง$/)
    expect(fileStepText(roll)).toBe('ไฟล์ขนาดตามม้วน (1 หน้า = 1 ไฟล์ของร้าน)')
    expect(fileStepText(office)).toMatch(/^ไฟล์ขนาดกระดาษ .*แนวตั้ง หน้าละแผ่น$/)
  })

  it('PT-02 the cut step names the border, the cut line, the spacing, the cutter and the file split', () => {
    expect(cutStepText(office)).toContain('ขอบดำ 1 มม. อยู่นอกลายของทุกดวง = แนวไดคัท')
    expect(cutStepText(office)).toContain('ไม่มีเส้นตัดในไฟล์ (ตัดตามขอบดำ)')
    const press = { ...office, ...CUTTER_PRESETS.DIGITAL_PRESS, cutter: 'DIGITAL_PRESS' }
    expect(cutStepText(press)).toContain('สีพิเศษ CutContour')
    expect(cutStepText(press)).toContain('แยกไฟล์พิมพ์ (ไม่มีเส้นตัด) กับไฟล์ตัด')
  })

  it('PT-04 the colour words say what the file really holds (live check 2026-12-02: the face is an RGB picture)', () => {
    expect(colourText(office, 600)).toBe('QR ขอบดำ และเส้นตัดเป็นเวกเตอร์ CMYK · หน้าสติกเกอร์เป็นภาพ RGB 600 dpi (ร้านแปลงเป็น CMYK เอง สีอาจต่างจากจอเล็กน้อย)')
    expect(colourText({ ...office, flatten: false }, 600)).toMatch(/^สีพื้น QR ขอบดำ และเส้นตัดเป็นเวกเตอร์ CMYK · ลายบนสติกเกอร์เป็นภาพ RGB 600 dpi/)
    expect(colourText(office, 600)).not.toMatch(/^สีเป็น CMYK/)
    expect(read('../src/features/qr-governance/components/QrPrintSheetPanel.vue')).not.toContain('สีเป็น CMYK')
  })

  it('PT-03 the layout line and the PDF names', () => {
    expect(rollText({ files: [{ lengthMm: 297 }, { lengthMm: 297 }], areaSqm: 0.12, usedPct: 40, cost: null }, office)).toMatch(/· 2 หน้า · 0\.12 ตร\.ม\. · ใช้พื้นที่จริง 40%$/)
    expect(rollText({ files: [{ lengthMm: 1000 }], areaSqm: 1.2, usedPct: 70, cost: 150 }, roll)).toContain('ม้วนกว้าง 120 ซม. · 1 ไฟล์ · ยาวรวม 100 ซม.')
    expect(pdfFileName(office, { page: 2, pages: 3, part: 'cut' }, '2026-12-02')).toBe('p6-stickers-office-a4-2026-12-02-2-of-3-cut.pdf')
    expect(pdfFileName(roll, { part: 'all' }, '2026-12-02')).toBe('p6-stickers-roll-120-2026-12-02.pdf')
  })
})
