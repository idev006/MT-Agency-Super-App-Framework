<script setup>
import { computed, inject, onBeforeUnmount, watchEffect } from 'vue'
import { assertQrImageRenderer, qrImageKey } from '../../../application/qr/qr-image-port.js'
import { stickerShortCode, vehicleQrLink } from '../../../domain/qr/vehicle-qr-link.js'
import { provinceLabel } from '../../../domain/reference/provinces.js'
import { MARK_MM, cutRect, dashOf, effectiveBleed, layoutRoll, ptToMm } from '../../../domain/qr/roll-layout.js'

// VC-ADR-070: stickers for a print shop that prints on a roll and die-cuts — one page per file, the roll width wide.
// Each sticker: colour to the bleed, the face at its real size (proportional to the 8 cm design), a vector QR, and a
// vector die-cut line on the trim (100% magenta; a named spot colour needs the app-built PDF, PR 3). Positions come
// from layoutRoll — the page shows the same numbers. No name, phone or personal data is printed.
const props = defineProps({
  items: { type: Array, required: true }, // READY export items with .sticker and .size (cm) already resolved by the page
  profile: { type: Object, required: true },
  scale: { type: Number, default: 1 }, // screen preview only; print is always 1:1
  unitMark: { type: String, default: 'ตำรวจภูธรภาค 6' },
  pageId: { type: String, default: 'qr-roll' },
})
const qr = assertQrImageRenderer(inject(qrImageKey))
const byKey = computed(() => new Map(props.items.map((x) => [x.vehicleId, x])))
const layout = computed(() => layoutRoll(props.profile, props.items.map((x) => ({ key: x.vehicleId, size: x.size }))))
const bleed = computed(() => effectiveBleed(props.profile))
const line = computed(() => ({ width: ptToMm(props.profile.lineWidthPt), dash: dashOf(props.profile) }))
const face = (x) => {
  const f = x.size / 8
  return { qr: typeof qr.svgPath === 'function' ? qr.svgPath(vehicleQrLink(x.token), { margin: 2 }) : null, img: qr.dataUrl(vehicleQrLink(x.token), { cellSize: 10, margin: 2 }),
    style: { '--band': x.sticker.hex, '--ink': x.sticker.ink, width: `${x.size * 10}mm`, height: `${x.size * 10}mm`, padding: `${3.5 * f}mm`,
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
        <div v-for="c in f.cells" :key="c.key" class="qr-roll-cell" :style="{ left: `${c.x - bleed}mm`, top: `${c.y - bleed}mm`, padding: `${bleed}mm`, background: byKey.get(c.key).sticker.hex }">
          <article class="qr-face" :style="face(byKey.get(c.key)).style" :data-sticker="c.key" :data-size="c.size">
            <div class="qr-face__head"><strong class="qr-face__plate">{{ byKey.get(c.key).plate }}</strong><span class="qr-face__prov">{{ face(byKey.get(c.key)).provinceName }}</span></div>
            <div class="qr-face__tile">
              <svg v-if="face(byKey.get(c.key)).qr" class="qr-face__qr" :viewBox="`0 0 ${face(byKey.get(c.key)).qr.size} ${face(byKey.get(c.key)).qr.size}`" shape-rendering="crispEdges" role="img" :aria-label="`QR ยานพาหนะ ${byKey.get(c.key).plate}`" data-qr-vector><rect :width="face(byKey.get(c.key)).qr.size" :height="face(byKey.get(c.key)).qr.size" fill="#fff" /><path :d="face(byKey.get(c.key)).qr.d" fill="#000" /></svg>
              <img v-else :src="face(byKey.get(c.key)).img" :alt="`QR ยานพาหนะ ${byKey.get(c.key).plate}`" class="qr-face__qr" />
              <span class="qr-face__code">{{ face(byKey.get(c.key)).shortCode }}</span>
            </div>
            <p class="qr-face__foot">{{ unitMark }} · {{ byKey.get(c.key).sticker.label }}</p>
          </article>
        </div>
        <svg class="qr-roll-cut" :viewBox="`0 0 ${f.widthMm} ${f.lengthMm}`" :style="{ width: `${f.widthMm}mm`, height: `${f.lengthMm}mm` }" aria-hidden="true" data-cut-layer>
          <rect v-for="c in f.cells" :key="c.key" :x="c.x" :y="c.y" v-bind="cutRect(profile, c.size)" fill="none" stroke="#ff00ff" :stroke-width="line.width" :stroke-dasharray="line.dash || null" data-cut-line />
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
.qr-roll-cut { position: absolute; inset: 0; pointer-events: none; }
.qr-face { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: space-between; text-align: center; background: var(--band); color: var(--ink); overflow: hidden; line-height: 1.1; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.qr-face__head { display: flex; flex-direction: column; align-items: center; max-width: 100%; }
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
