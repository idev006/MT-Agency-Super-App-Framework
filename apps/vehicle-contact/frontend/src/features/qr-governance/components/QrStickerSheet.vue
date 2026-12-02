<script setup>
import { computed, inject, onBeforeUnmount, watchEffect } from 'vue'
import { assertQrImageRenderer, qrImageKey } from '../../../application/qr/qr-image-port.js'
import { stickerShortCode, vehicleQrLink } from '../../../domain/qr/vehicle-qr-link.js'
import { provinceLabel } from '../../../domain/reference/provinces.js'
import { LOGO_FILE, needsHalo } from '../../../domain/qr/sticker-logo.js'
import { stickerOf } from '../../../domain/reference/sticker-categories.js'
import { PAPERS, sheetCapacity } from '../../../domain/qr/sticker-layout.js'

const qrRenderer = assertQrImageRenderer(inject(qrImageKey))
// S5 sticker at its REAL size: 5 × 5 cm or 8 × 8 cm, colour by the vehicle user's category (StickerCategoryPolicy).
// Owner 2026-11-26: the WHOLE sticker is the colour so a guard sees it from far away. Only a white tile sits
// behind the QR (a QR needs a light quiet zone to scan); the plate is printed large on the colour.
//   mode 'office': on the chosen paper with dashed cut guides (print and cut in the office)
//   mode 'sheet' : print shop — many per sheet, each with 3 mm bleed + crop marks
//   mode 'single': print shop — one per page, page = sticker + 3 mm bleed
// Each size starts on its own page. No name, phone or personal data is printed.
const props = defineProps({
  items: { type: Array, required: true }, // READY export items { vehicleId, plate, province, qrId, token, sticker | stickerCategory }
  mode: { type: String, default: 'office' }, // 'office' | 'sheet' | 'single'
  sizeMode: { type: String, default: 'category' }, // 'category' | a size in cm ('5', '8', '10', … — the sizes setting, VC-ADR-070)
  paper: { type: String, default: 'A4' }, // A3 | A4 | A5 (office / sheet)
  unitMark: { type: String, default: 'ตำรวจภูธรภาค 6' },
  logo: { type: String, default: 'HEADER' }, // owner 2026-12-02 design A: the badge at the top left (HEADER) | NONE (sticker_print setting)
})
const showLogo = computed(() => props.logo === 'HEADER')
const logoUrl = `${import.meta.env.BASE_URL}${LOGO_FILE}`
const paperName = computed(() => (PAPERS[props.paper] ? props.paper : 'A4'))
const stickers = computed(() => props.items
  .map((x) => ({ x, cat: x.sticker || stickerOf(x.stickerCategory) })) // VC-ADR-038: the configured colour/size from the server
  .filter(({ cat }) => cat)
  .map(({ x, cat }) => {
    const size = props.sizeMode === 'category' ? cat.size : Number(props.sizeMode) || cat.size
    return { ...x, cat, size, ink: cat.ink, provinceName: provinceLabel(x.province) || x.province,
      shortCode: stickerShortCode(x.qrId), image: qrRenderer.dataUrl(vehicleQrLink(x.token), { cellSize: 10, margin: 2 }) }
  })
  .sort((a, b) => b.size - a.size || a.cat.label.localeCompare(b.cat.label, 'th') || a.plate.localeCompare(b.plate, 'th')))
// VC-ADR-070: any size (biggest first); 5 and 8 keep their tuned CSS, other sizes scale the 8 cm design (--f = size / 8)
const sizes = computed(() => [...new Set(stickers.value.map((s) => s.size))].sort((a, b) => b - a))
const groups = computed(() => sizes.value.map((size) => ({ size, list: stickers.value.filter((s) => s.size === size) })))
const TUNED = new Set([5, 8])
const scaled = (size) => (TUNED.has(size) ? {} : { '--f': size / 8, width: `${size * 10}mm`, height: `${size * 10}mm` })
// one-per-page pages for the sizes without a static @page rule
let pageStyle = null
watchEffect(() => {
  if (typeof document === 'undefined') return
  pageStyle ||= Object.assign(document.createElement('style'), { id: 'qr-sheet-single-pages' })
  if (!pageStyle.isConnected) document.head.appendChild(pageStyle)
  pageStyle.textContent = sizes.value.filter((n) => !TUNED.has(n)).map((n) => `@page qr${n} { size: ${n * 10 + 6}mm ${n * 10 + 6}mm; margin: 0; }`
    + `@media print { .qr-sheet--single .qr-page--${n} { page: qr${n}; } }`).join(' ')
})
onBeforeUnmount(() => pageStyle?.remove())
// Live PDF review 2026-11-26: letting the browser break pages split a sticker / left rows short. Pages are laid out here
// from the same capacity the screen shows (sheetCapacity), each page its own block → print = preview, nothing split.
const pages = computed(() => groups.value.flatMap((g) => {
  const cap = Math.max(1, sheetCapacity(paperName.value, g.size, props.mode))
  const out = []
  for (let i = 0; i < g.list.length; i += cap) out.push({ key: `${g.size}-${i}`, size: g.size, list: g.list.slice(i, i + cap) })
  return out
}))
// crop marks (mm) around one cell in 'sheet' mode: cell = mark zone 4 + bleed 3 + trim + bleed 3 + mark zone 4
const marks = (size) => {
  const w = size * 10 + 14, o = 7, l = 3.5
  return { w, lines: [[0, o, l, o], [w - l, o, w, o], [0, w - o, l, w - o], [w - l, w - o, w, w - o],
    [o, 0, o, l], [w - o, 0, w - o, l], [o, w - l, o, w], [w - o, w - l, w - o, w]] }
}
</script>

<template>
  <div class="qr-sheet" :class="[`qr-sheet--${mode}`, `qr-sheet--paper-${paperName}`]" :data-paper="paperName" data-qr-sheet>
    <div v-for="(g, n) in pages" :key="g.key" class="qr-page" :class="`qr-page--${g.size}`" :data-page="n + 1" :data-group-size="g.size">
      <div v-for="s in g.list" :key="s.vehicleId" class="qr-cell" :class="`qr-cell--${s.size}`" :style="{ '--band': s.cat.hex }">
        <svg v-if="mode === 'sheet'" class="qr-marks" :viewBox="`0 0 ${marks(s.size).w} ${marks(s.size).w}`" aria-hidden="true">
          <line v-for="(m, i) in marks(s.size).lines" :key="i" :x1="m[0]" :y1="m[1]" :x2="m[2]" :y2="m[3]" stroke="#000" stroke-width="0.15" />
        </svg>
        <div class="qr-bleed">
          <article class="qr-sticker" :class="TUNED.has(s.size) ? `qr-sticker--${s.size}` : 'qr-sticker--scaled'" :style="{ '--band': s.cat.hex, '--ink': s.ink, ...scaled(s.size) }" :data-sticker="s.vehicleId" :data-size="s.size" :data-category="s.cat.code">
            <div class="qr-sticker__head" :class="{ 'qr-sticker__head--logo': showLogo }">
              <img v-if="showLogo" :src="logoUrl" alt="" class="qr-sticker__logo" :class="{ 'qr-sticker__logo--halo': needsHalo(s.ink) }" data-sticker-logo />
              <div class="qr-sticker__text">
                <strong class="qr-sticker__plate">{{ s.plate }}</strong>
                <span class="qr-sticker__province">{{ s.provinceName }}</span>
              </div>
            </div>
            <div class="qr-sticker__tile">
              <img :src="s.image" :alt="`QR ยานพาหนะ ${s.plate}`" class="qr-sticker__qr" />
              <span class="qr-sticker__code">{{ s.shortCode }}</span>
            </div>
            <p class="qr-sticker__foot">{{ unitMark }} · {{ s.cat.label }}</p>
          </article>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
/* Real-world units (mm). Whole sticker = category colour; white tile only behind the QR.
   5 cm: padding 2.2, plate 5.6, QR 26 on a 28 mm tile. 8 cm: padding 3.5, plate 9.5, QR 44 on a 47 mm tile. */
.qr-sheet { color: #000; }
.qr-page { display: flex; flex-wrap: wrap; align-items: flex-start; align-content: flex-start; gap: 3mm; }
.qr-page + .qr-page { margin-top: 6mm; padding-top: 6mm; border-top: 1px dashed #9ca3af; } /* screen: where a new printed page starts */
.qr-cell { position: relative; flex: none; }
.qr-sticker { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: space-between; text-align: center; background: var(--band); color: var(--ink); overflow: hidden; break-inside: avoid; line-height: 1.1; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.qr-sticker--5 { width: 50mm; height: 50mm; padding: 2.2mm; }
.qr-sticker--8 { width: 80mm; height: 80mm; padding: 3.5mm; }
.qr-sticker__head { display: flex; flex-direction: column; align-items: center; min-width: 0; max-width: 100%; }
.qr-sticker__text { display: flex; flex-direction: column; align-items: center; min-width: 0; max-width: 100%; }
/* owner 2026-12-02 design A: the badge left of the plate + province (domain/qr/sticker-logo.js holds the same proportions) */
.qr-sticker__head--logo { flex-direction: row; align-self: stretch; gap: 0.6mm; }
.qr-sticker__head--logo .qr-sticker__text { flex: 1; }
.qr-sticker__logo { flex: none; display: block; object-fit: contain; }
.qr-sticker__logo--halo { background: #fff; }
.qr-sticker--5 .qr-sticker__logo { height: 8.8mm; width: 8.6mm; border-radius: 1.6mm; }
.qr-sticker--8 .qr-sticker__logo { height: 14.8mm; width: 14.5mm; border-radius: 2.6mm; }
.qr-sticker--scaled .qr-sticker__logo { height: calc(14.8mm * var(--f)); width: calc(14.5mm * var(--f)); border-radius: calc(2.6mm * var(--f)); }
.qr-sticker__logo--halo { padding: 0.5mm; box-sizing: border-box; }
.qr-sticker__plate { font-weight: 800; letter-spacing: 0.1mm; white-space: nowrap; }
.qr-sticker--5 .qr-sticker__plate { font-size: 5.6mm; }
.qr-sticker--8 .qr-sticker__plate { font-size: 9.5mm; }
.qr-sticker__province { font-weight: 600; white-space: nowrap; }
.qr-sticker--5 .qr-sticker__province { font-size: 2.6mm; }
.qr-sticker--8 .qr-sticker__province { font-size: 4.2mm; }
.qr-sticker__tile { display: flex; flex-direction: column; align-items: center; background: #fff; color: #333; }
.qr-sticker--5 .qr-sticker__tile { padding: 1mm 1mm 0.4mm; border-radius: 1mm; }
.qr-sticker--8 .qr-sticker__tile { padding: 1.5mm 1.5mm 0.5mm; border-radius: 1.5mm; }
.qr-sticker__qr { display: block; image-rendering: pixelated; }
.qr-sticker--5 .qr-sticker__qr { width: 26mm; height: 26mm; }
.qr-sticker--8 .qr-sticker__qr { width: 44mm; height: 44mm; }
.qr-sticker__code { font-family: ui-monospace, monospace; }
/* VC-ADR-070: any other size = the 8 cm design × --f */
.qr-sticker--scaled { padding: calc(3.5mm * var(--f)); }
.qr-sticker--scaled .qr-sticker__plate { font-size: calc(9.5mm * var(--f)); }
.qr-sticker--scaled .qr-sticker__province { font-size: calc(4.2mm * var(--f)); }
.qr-sticker--scaled .qr-sticker__tile { padding: calc(1.5mm * var(--f)) calc(1.5mm * var(--f)) calc(0.5mm * var(--f)); border-radius: calc(1.5mm * var(--f)); }
.qr-sticker--scaled .qr-sticker__qr { width: calc(44mm * var(--f)); height: calc(44mm * var(--f)); }
.qr-sticker--scaled .qr-sticker__code { font-size: calc(3mm * var(--f)); }
.qr-sticker--scaled .qr-sticker__foot { font-size: calc(4mm * var(--f)); }
.qr-sticker--5 .qr-sticker__code { font-size: 2mm; }
.qr-sticker--8 .qr-sticker__code { font-size: 3mm; }
.qr-sticker__foot { margin: 0; max-width: 100%; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.qr-sticker--5 .qr-sticker__foot { font-size: 2.4mm; }
.qr-sticker--8 .qr-sticker__foot { font-size: 4mm; }

/* office: dashed cut guide on the trim line, colour runs to the guide */
.qr-sheet--office .qr-cell { outline: 0.2mm dashed #6b7280; }
/* print shop: bleed = the colour runs 3 mm past the trim line */
.qr-sheet--sheet .qr-bleed, .qr-sheet--single .qr-bleed { padding: 3mm; background: var(--band); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.qr-sheet--sheet .qr-page { gap: 0; }
.qr-sheet--sheet .qr-cell { padding: 4mm; }
.qr-marks { position: absolute; inset: 0; width: 100%; height: 100%; }
.qr-sheet--single .qr-page { gap: 6mm; }

/* The print copy is teleported to <body> (.qr-print-root); printing shows only that copy. */
.qr-print-root { display: none; }
@page sheetA3 { size: A3; margin: 8mm; }
@page sheetA4 { size: A4; margin: 8mm; }
@page sheetA5 { size: A5; margin: 8mm; }
@page qr5 { size: 56mm 56mm; margin: 0; }
@page qr8 { size: 86mm 86mm; margin: 0; }
@media print {
  body:has(> .qr-print-root) > *:not(.qr-print-root) { display: none !important; }
  html:has(.qr-print-root), body:has(> .qr-print-root) { background: #fff !important; } /* live PDF 2026-11-26: grey app background */
  .qr-print-root { display: block; background: #fff; }
  .qr-page { margin: 0 !important; padding-top: 0 !important; border-top: 0 !important; break-after: page; break-inside: avoid; }
  .qr-page:last-child { break-after: auto; }
  .qr-sheet--paper-A3 .qr-page { page: sheetA3; }
  .qr-sheet--paper-A4 .qr-page { page: sheetA4; }
  .qr-sheet--paper-A5 .qr-page { page: sheetA5; }
  .qr-sheet--single .qr-page--5 { page: qr5; }
  .qr-sheet--single .qr-page--8 { page: qr8; }
}
</style>
