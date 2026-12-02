// The words the print page shows for a print profile (VC-ADR-076; split out of QrPrintPage.vue by VC-ADR-077, text unchanged).
import { CUTTER_LABELS, PAPER_LABELS } from './sticker-print.js'

const th = (n) => n.toLocaleString('th-TH')
const baht = (n) => n.toLocaleString('th-TH', { maximumFractionDigits: 2 })

export const paperText = (p) => (p.paper === 'CUSTOM' ? `ขนาด ${p.rollWidthMm} × ${p.maxLengthMm} มม.` : `${PAPER_LABELS[p.paper] || p.paper} ${p.orientation === 'LANDSCAPE' ? 'แนวนอน' : 'แนวตั้ง'}`)

export const profileLabel = (p) => `${p.name} — ${p.media === 'SHEET' ? `กระดาษ ${paperText(p)}` : `ม้วนกว้าง ${p.rollWidthMm / 10} ซม.`}`

// one line under the preview: where it prints, pages / files, area, use of the media, cost
export function rollText(r, p) {
  const len = r.files.reduce((a, f) => a + f.lengthMm, 0)
  const where = p.media === 'SHEET' ? `กระดาษ ${paperText(p)} (${p.rollWidthMm} × ${p.maxLengthMm} มม.) · ${r.files.length} หน้า`
    : `ม้วนกว้าง ${p.rollWidthMm / 10} ซม. · ${r.files.length} ไฟล์ · ยาวรวม ${th(len / 10)} ซม.`
  return `${where} · ${th(r.areaSqm)} ตร.ม. · ใช้พื้นที่จริง ${r.usedPct}%` + (r.cost === null ? '' : ` · ค่าพิมพ์ประมาณ ${baht(r.cost)} บาท`)
}

export const fileStepText = (p) => (p.media === 'SHEET' ? `ไฟล์ขนาดกระดาษ ${paperText(p)} หน้าละแผ่น` : 'ไฟล์ขนาดตามม้วน (1 หน้า = 1 ไฟล์ของร้าน)')

// step 1: what in the file is CMYK and what is a picture (live check 2026-12-02: a browser cannot make a CMYK picture, so the
// face is an RGB image; only the colour layer, QR, border and cut line are CMYK vectors). dpi = the face picture's resolution.
export const colourText = (p, dpi) => (p.flatten === false
  ? `สีพื้น QR ขอบดำ และเส้นตัดเป็นเวกเตอร์ CMYK · ลายบนสติกเกอร์เป็นภาพ RGB ${dpi} dpi (ร้านแปลงเป็น CMYK เอง)`
  : `QR ขอบดำ และเส้นตัดเป็นเวกเตอร์ CMYK · หน้าสติกเกอร์เป็นภาพ RGB ${dpi} dpi (ร้านแปลงเป็น CMYK เอง สีอาจต่างจากจอเล็กน้อย)`)

// step 2: border, cut line, spacing, cutter and file split of this profile
export function cutStepText(p) {
  const border = p.borderMm ? `ขอบดำ ${p.borderMm} มม. อยู่นอกลายของทุกดวง = แนวไดคัท` : `ไม่มีขอบดำ สีพื้นเลยลาย ${p.bleedMm} มม.`
  const cut = p.cutLine === 'NONE' ? 'ไม่มีเส้นตัดในไฟล์ (ตัดตามขอบดำ)'
    : `เส้นตัดในไฟล์เป็นเวกเตอร์${p.cutLine === 'SPOT' ? ` สีพิเศษ ${p.spotName}` : 'สีบานเย็น 100%'} (${p.lineStyle === 'DASHED' ? 'เส้นประ' : 'เส้นทึบ'} ${p.lineWidthPt} pt)${p.borderMm ? (p.cutPosition === 'CENTER' ? ' กลางขอบดำ' : ' ที่ขอบนอกของขอบดำ') : ''}`
  const spacing = p.frame ? `กรอบห่างขอบดำ ${p.paddingMm} มม. กรอบห่างกัน ${p.marginMm} มม.${p.frameCut ? ' (ตัดตามกรอบด้วย)' : ''}` : `ดวงห่างกัน ${p.marginMm} มม.`
  const files = `${p.pagePerFile ? ' · แยกไฟล์ละหน้า' : ''}${p.separateCutFile && p.cutLine !== 'NONE' ? ' · แยกไฟล์พิมพ์ (ไม่มีเส้นตัด) กับไฟล์ตัด' : ''}`
  return `${border} · ${cut} · ${spacing} · เครื่องตัด: ${CUTTER_LABELS[p.cutter] || p.cutter}${files}`
}

// the download name of each PDF the app builds
export function pdfFileName(profile, x, day = new Date().toISOString().slice(0, 10)) {
  const tail = `${x.page ? `-${x.page}-of-${x.pages}` : ''}${x.part === 'print' ? '-print' : x.part === 'cut' ? '-cut' : ''}`
  return `p6-stickers-${profile.id}-${day}${tail}.pdf`
}
