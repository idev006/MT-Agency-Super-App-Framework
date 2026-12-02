<script setup>
import { computed, inject, onBeforeUnmount, watchEffect } from 'vue'
import { assertQrImageRenderer, qrImageKey } from '../../../application/qr/qr-image-port.js'
import { stickerShortCode, vehicleQrLink } from '../../../domain/qr/vehicle-qr-link.js'
import { provinceLabel } from '../../../domain/reference/provinces.js'
import { LOGO_FILE, logoGeometry, needsHalo } from '../../../domain/qr/sticker-logo.js'
import { MARK_MM, borderRing, cutRect, dashOf, frameRect, grownRect, layoutRoll, outsetOf, ptToMm } from '../../../domain/qr/roll-layout.js'

// VC-ADR-070: stickers for a print shop that prints on a roll and die-cuts — one page per file, the roll width wide.
// Layers (profile v2, the shop's sample): colour (the artwork, or + the bleed) → the face → the printed black border OUTSIDE
// the artwork (the shop die-cuts along it) → the frame → an optional cut path on top.
// Each sticker: colour to the bleed, the face at its real size (proportional to the 8 cm design), a vector QR, and a
// vector die-cut line on the trim (100% magenta; a named spot colour needs the app-built PDF, PR 3). Positions come
// from layoutRoll — the page shows the same numbers. No name, phone or personal data is printed.
const props = defineProps({
  items: { type: Array, required: true }, // READY export items with .sticker and .size (cm) already resolved by the page
  profile: { type: Object, required: true },
  scale: { type: Number, default: 1 }, // screen preview only; print is always 1:1
  unitMark: { type: String, default: 'ตำรวจภูธรภาค 6' },
  pageId: { type: String, default: 'qr-roll' },
  logo: { type: String, default: 'HEADER' }, // owner 2026-12-02 design A (sticker_print setting): HEADER | NONE
})
const showLogo = computed(() => props.logo === 'HEADER')
const logoUrl = `${import.meta.env.BASE_URL}${LOGO_FILE}`
const qr = assertQrImageRenderer(inject(qrImageKey))
const byKey = computed(() => new Map(props.items.map((x) => [x.vehicleId, x])))
const layout = computed(() => layoutRoll(props.profile, props.items.map((x) => ({ key: x.vehicleId, size: x.size }))))
const ring = computed(() => borderRing(props.profile))
const outset = computed(() => outsetOf(props.profile))
const rect = (c, by) => { const g = grownRect(props.profile, c.size, by); return { x: c.x + g.x, y: c.y + g.y, width: g.width, height: g.height, rx: g.rx } }
const at = (c, g) => ({ x: c.x + g.x, y: c.y + g.y, width: g.width, height: g.height, rx: g.rx })
const line = computed(() => ({ width: ptToMm(props.profile.lineWidthPt), dash: dashOf(props.profile) }))
const face = (x) => {
  const f = x.size / 8
  return { qr: typeof qr.svgPath === 'function' ? qr.svgPath(vehicleQrLink(x.token), { margin: 2 }) : null, img: qr.dataUrl(vehicleQrLink(x.token), { cellSize: 10, margin: 2 }),
    style: { '--band': x.sticker.hex, '--ink': x.sticker.ink, width: `${x.size * 10}mm`, height: `${x.size * 10}mm`, padding: `${3.5 * f + Math.max(0, ring.value?.inset || 0)}mm`, borderRadius: `${props.profile.corner === 'ROUND' ? props.profile.cornerRadiusMm : 0}mm`,
      '--logo-h': `${logoGeometry(x.size).height}mm`, '--logo-w': `${logoGeometry(x.size).width}mm`, '--logo-r': `${logoGeometry(x.size).haloRadius}mm`, '--logo-pad': `${logoGeometry(x.size).halo}mm`,
      '--plate': `${9.5 * f}mm`, '--prov': `${4.2 * f}mm`, '--tile': `${1.5 * f}mm`, '--qr': `${44 * f}mm`, '--code': `${3 * f}mm`, '--foot': `${4 * f}mm` },
    provinceName: provinceLabel(x.province) || x.province, shortCode: stickerShortCode(x.qrId) }
}
const marks = (f) => { // L marks in the four corners of the file (the cutter's sensor), black
  const m = MARK_MM, t = 0.6, w = f.widthMm, h = f.lengthMm, o = 5
  return [[o, o, 1, 1], [w - o, o, -1, 1], [o, h - o, 1, -1], [w - o, h - o, -1, -1]]
    .map(([x, y, sx, sy]) => `M${x} ${y}h${sx * m}v${sy * t}h${-sx * (m - t)}v${sy * (m - t)}h${-sx * t}z`).join('')
}
// one named @page per file (its own size); removed when the sheet goes
let styleEl = null
watchEffect(() => {
  if (typeof document === 'undefined') return
  styleEl ||= Object.assign(document.createElement('style'), { id: `${props.pageId}-pages` })
  if (!styleEl.isConnected) document.head.appendChild(styleEl)
  styleEl.textContent = layout.value.files.map((f, i) => `@page ${props.pageId}-${i} { size: ${f.widthMm}mm ${f.lengthMm}mm; margin: 0; }`
    + `@media print { .qr-roll-frame[data-roll-file="${props.pageId}-${i}"] { page: ${props.pageId}-${i}; } }`).join('\n')
})
onBeforeUnmount(() => styleEl?.remove())
defineExpose({ layout })
</script>

<template>
  <div class="qr-roll" data-qr-roll :data-cut-kind="profile.cutLine" :data-line-style="profile.lineStyle">
    <div v-for="(f, i) in layout.files" :key="i" class="qr-roll-frame" :data-roll-file="`${pageId}-${i}`" :style="{ width: `${f.widthMm * scale}mm`, height: `${f.lengthMm * scale}mm` }">
      <div class="qr-roll-file" :data-file="i + 1" :style="{ width: `${f.widthMm}mm`, height: `${f.lengthMm}mm`, transform: scale === 1 ? '' : `scale(${scale})` }">
        <svg class="qr-roll-layer" :viewBox="`0 0 ${f.widthMm} ${f.lengthMm}`" :style="{ width: `${f.widthMm}mm`, height: `${f.lengthMm}mm` }" aria-hidden="true" data-colour-layer>
          <rect v-for="c in f.cells" :key="c.key" v-bind="rect(c, outset)" :fill="byKey.get(c.key).sticker.hex" />
        </svg>
        <div v-for="c in f.cells" :key="c.key" class="qr-roll-cell" :style="{ left: `${c.x}mm`, top: `${c.y}mm` }">
          <article class="qr-face" :style="face(byKey.get(c.key)).style" :data-sticker="c.key" :data-size="c.size">
            <div class="qr-face__head" :class="{ 'qr-face__head--logo': showLogo }"><img v-if="showLogo" :src="logoUrl" alt="" class="qr-face__logo" :class="{ 'qr-face__logo--halo': needsHalo(byKey.get(c.key).sticker.ink) }" data-sticker-logo /><div class="qr-face__text"><strong class="qr-face__plate">{{ byKey.get(c.key).plate }}</strong><span class="qr-face__prov">{{ face(byKey.get(c.key)).provinceName }}</span></div></div>
            <div class="qr-face__tile">
              <svg v-if="face(byKey.get(c.key)).qr" class="qr-face__qr" :viewBox="`0 0 ${face(byKey.get(c.key)).qr.size} ${face(byKey.get(c.key)).qr.size}`" shape-rendering="crispEdges" role="img" :aria-label="`QR ยานพาหนะ ${byKey.get(c.key).plate}`" data-qr-vector><rect :width="face(byKey.get(c.key)).qr.size" :height="face(byKey.get(c.key)).qr.size" fill="#fff" /><path :d="face(byKey.get(c.key)).qr.d" fill="#000" /></svg>
              <img v-else :src="face(byKey.get(c.key)).img" :alt="`QR ยานพาหนะ ${byKey.get(c.key).plate}`" class="qr-face__qr" />
              <span class="qr-face__code">{{ face(byKey.get(c.key)).shortCode }}</span>
            </div>
            <p class="qr-face__foot">{{ unitMark }} · {{ byKey.get(c.key).sticker.label }}</p>
          </article>
        </div>
        <svg class="qr-roll-cut" :viewBox="`0 0 ${f.widthMm} ${f.lengthMm}`" :style="{ width: `${f.widthMm}mm`, height: `${f.lengthMm}mm` }" aria-hidden="true" data-cut-layer>
          <template v-if="ring"><rect v-for="c in f.cells" :key="'b' + c.key" v-bind="rect(c, ring.offset)" fill="none" :stroke="profile.borderHex" :stroke-width="ring.width" data-border /></template>
          <template v-if="profile.frame && (profile.frameBorderMm > 0 || profile.frameCut)"><rect v-for="c in f.cells" :key="'f' + c.key" v-bind="at(c, frameRect(profile, c.size))" fill="none" :stroke="profile.frameCut ? '#ff00ff' : profile.frameHex" :stroke-width="profile.frameCut ? line.width : profile.frameBorderMm" :stroke-dasharray="profile.frameCut ? line.dash || null : null" data-frame :data-cut-line="profile.frameCut ? 'frame' : null" /></template>
          <rect v-for="c in (cutRect(profile, 5) ? f.cells : [])" :key="c.key" v-bind="at(c, cutRect(profile, c.size))" fill="none" stroke="#ff00ff" :stroke-width="line.width" :stroke-dasharray="line.dash || null" data-cut-line="sticker" />
          <path v-if="profile.registrationMarks" :d="marks(f)" fill="#000" data-reg-marks />
        </svg>
      </div>
    </div>
  </div>
</template>

<style>
.qr-roll { display: grid; gap: 6mm; color: #000; }
.qr-roll-frame { position: relative; overflow: hidden; outline: 1px solid #d1d5db; background: #fff; }
.qr-roll-file { position: relative; transform-origin: 0 0; background: #fff; }
.qr-roll-cell { position: absolute; box-sizing: content-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.qr-roll-cut, .qr-roll-layer { position: absolute; inset: 0; pointer-events: none; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.qr-face { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: space-between; text-align: center; background: var(--band); color: var(--ink); overflow: hidden; line-height: 1.1; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.qr-face__head { display: flex; flex-direction: column; align-items: center; max-width: 100%; }
.qr-face__text { display: flex; flex-direction: column; align-items: center; min-width: 0; max-width: 100%; }
.qr-face__head--logo { flex-direction: row; align-self: stretch; gap: calc(var(--plate) / 9.5); }
.qr-face__head--logo .qr-face__text { flex: 1; }
.qr-face__logo { flex: none; display: block; width: var(--logo-w); height: var(--logo-h); object-fit: contain; box-sizing: border-box; }
.qr-face__logo--halo { background: #fff; padding: var(--logo-pad); border-radius: var(--logo-r); }
.qr-face__plate { font-size: var(--plate); font-weight: 800; letter-spacing: 0.1mm; white-space: nowrap; }
.qr-face__prov { font-size: var(--prov); font-weight: 600; white-space: nowrap; }
.qr-face__tile { display: flex; flex-direction: column; align-items: center; padding: var(--tile) var(--tile) calc(var(--tile) / 3); border-radius: var(--tile); background: #fff; color: #333; }
.qr-face__qr { display: block; width: var(--qr); height: var(--qr); image-rendering: pixelated; }
.qr-face__code { font-family: ui-monospace, monospace; font-size: var(--code); }
.qr-face__foot { margin: 0; max-width: 100%; font-size: var(--foot); font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media print {
  .qr-print-root .qr-roll { display: block; }
  .qr-print-root .qr-roll-frame { width: auto !important; height: auto !important; outline: 0; overflow: visible; break-after: page; }
  .qr-print-root .qr-roll-frame:last-child { break-after: auto; }
  .qr-print-root .qr-roll-file { transform: none !important; }
}
</style>
