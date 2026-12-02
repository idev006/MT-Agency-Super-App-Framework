<script setup>
import { computed, inject, onBeforeUnmount, watchEffect } from 'vue'
import { assertQrImageRenderer, qrImageKey } from '../../../application/qr/qr-image-port.js'
import { stickerShortCode, vehicleQrLink } from '../../../domain/qr/vehicle-qr-link.js'
import { provinceLabel } from '../../../domain/reference/provinces.js'
import { stickerOf } from '../../../domain/reference/sticker-categories.js'
import { PAPERS, sheetCapacity } from '../../../domain/qr/sticker-layout.js'
import StickerFace from './StickerFace.vue'

const qrRenderer = assertQrImageRenderer(inject(qrImageKey))
// S5 sticker at its REAL size: 5 × 5 cm or 8 × 8 cm, colour by the vehicle user's category (StickerCategoryPolicy).
// Owner 2026-11-26: the WHOLE sticker is the colour so a guard sees it from far away. Only a white tile sits
// behind the QR (a QR needs a light quiet zone to scan). VC-ADR-075: the face is StickerFace (picture background, Pridi,
// badge, QR at 60 % of the width) — the same design for every size.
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
  logo: { type: String, default: 'HEADER' }, // the badge at the top left (HEADER) | NONE (sticker_print setting, VC-ADR-074)
})
const showLogo = computed(() => props.logo === 'HEADER')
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
// VC-ADR-070: any size (biggest first)
const sizes = computed(() => [...new Set(stickers.value.map((s) => s.size))].sort((a, b) => b - a))
const groups = computed(() => sizes.value.map((size) => ({ size, list: stickers.value.filter((s) => s.size === size) })))
const TUNED = new Set([5, 8]) // sizes with a static @page rule below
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
          <StickerFace class="qr-sticker" :style="{ '--band': s.cat.hex, '--ink': s.ink }" :sticker="s.cat" :size="s.size" :plate="s.plate" :province-name="s.provinceName"
            :short-code="s.shortCode" :unit-mark="unitMark" :show-logo="showLogo" :data-sticker="s.vehicleId" :data-size="s.size" :data-category="s.cat.code">
            <template #qr><img :src="s.image" :alt="`QR ยานพาหนะ ${s.plate}`" class="qr-sticker__qr" /></template>
          </StickerFace>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
/* VC-ADR-075: the face (StickerFace.vue) draws itself at its real size; the sheet only places it. The colour stays the
   sticker's fallback (a type without a picture) and runs into the bleed. White tile behind the QR = its quiet zone. */
.qr-sheet { color: #000; }
.qr-page { display: flex; flex-wrap: wrap; align-items: flex-start; align-content: flex-start; gap: 3mm; }
.qr-page + .qr-page { margin-top: 6mm; padding-top: 6mm; border-top: 1px dashed #9ca3af; } /* screen: where a new printed page starts */
.qr-cell { position: relative; flex: none; }
/* background-COLOR only: the shorthand would reset StickerFace's background-size: cover and show the picture at its
   natural size, cut to its top-left corner (live 2026-12-02) */
.qr-sticker { background-color: var(--band); break-inside: avoid; }
.qr-sticker__tile, .qr-sticker .sticker-face__tile { background: #fff; }
/* owner 2026-12-02: a ~1 mm black border OUTSIDE every sticker — the die-cut follows it (as the roll PDF's border) */
.qr-sticker { outline: 1mm solid #000; outline-offset: 0; }

/* office: the black border is the cut guide; the colour runs to it */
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
