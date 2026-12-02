<script setup>
import { computed, onMounted, ref } from 'vue'
import { LOGO_FILE } from '../../../domain/qr/sticker-logo.js'
import { backgroundFile, faceLayout, inkStyle, levelLine, plateLine } from '../../../domain/qr/sticker-design.js'
import { loadStickerFonts, stickerFontStack, textWidthEm } from '../sticker-fonts.js'

// VC-ADR-075: one sticker face at its real size (mm), the design of domain/qr/sticker-design.js — the same geometry the
// print-shop PDF draws on a canvas (infrastructure/media/sticker-face-canvas.js). Used by the A4 sheet and the roll preview;
// the QR comes in the "qr" slot (an image on the sheet, vector modules on the roll). No name, phone or personal data.
const props = defineProps({
  sticker: { type: Object, required: true }, // { code, hex, ink, label }
  size: { type: Number, required: true }, // cm
  plate: { type: String, default: '' },
  provinceName: { type: String, default: '' },
  shortCode: { type: String, default: '' },
  unitMark: { type: String, default: 'ตำรวจภูธรภาค 6' },
  showLogo: { type: Boolean, default: true },
  radiusMm: { type: Number, default: 0 },
})
const base = import.meta.env.BASE_URL
const fontsReady = ref(false)
onMounted(() => loadStickerFonts().then((ok) => { fontsReady.value = ok }))

const L = computed(() => faceLayout(props.size, { logo: props.showLogo }))
const ink = computed(() => inkStyle(props.sticker.ink))
const mm = (v) => `${Math.round(v * 1000) / 1000}mm`
const box = (r) => ({ left: mm(r.x), top: mm(r.y), width: mm(r.width), height: mm(r.height) })
// a centred line: shrinks to its width like canvas fillText(maxWidth) (measured once the font is in)
const line = (t, value, weight) => {
  if (!fontsReady.value) return { left: mm(t.cx - t.maxWidth / 2), width: mm(t.maxWidth), top: mm(t.cy - t.size), height: mm(t.size * 2), lineHeight: mm(t.size * 2), fontSize: mm(t.size), fontWeight: weight }
  const em = textWidthEm(value, weight) // re-measured once Pridi is in (fontsReady)
  const size = em > 0 ? Math.min(t.size, t.maxWidth / em) : t.size
  return { left: mm(t.cx - t.maxWidth / 2), width: mm(t.maxWidth), top: mm(t.cy - t.size), height: mm(t.size * 2), lineHeight: mm(t.size * 2), fontSize: mm(size), fontWeight: weight }
}
const plateText = computed(() => plateLine(props.plate, props.provinceName))
const levelText = computed(() => levelLine(props.sticker.label))
const rootStyle = computed(() => {
  const bg = backgroundFile(props.sticker.code)
  return {
    width: mm(L.value.W), height: mm(L.value.W), borderRadius: mm(props.radiusMm), color: props.sticker.ink,
    backgroundColor: props.sticker.hex, backgroundImage: bg ? `url(${base}${bg})` : 'none', backgroundSize: '100% 100%', backgroundPosition: 'center', backgroundRepeat: 'no-repeat', fontFamily: fontsReady.value ? stickerFontStack() : undefined,
    '--shadow': ink.value.shadow ? `0 ${mm(L.value.shadowY)} ${mm(L.value.shadowBlur)} ${ink.value.shadow}` : 'none',
  }
})
</script>

<template>
  <article class="sticker-face" :style="rootStyle" :data-background="backgroundFile(sticker.code) || 'plain'">
    <img v-if="L.logo" :src="`${base}${LOGO_FILE}`" alt="" class="sticker-face__logo" :style="box(L.logo)" data-sticker-logo />
    <div class="sticker-face__line sticker-face__head" :style="line(L.head, unitMark, 600)">{{ unitMark }}</div>
    <div class="sticker-face__tile" :style="{ ...box(L.tile), borderRadius: mm(L.radius) }" />
    <div class="sticker-face__qr" :style="{ left: mm(L.qrBox.x), top: mm(L.qrBox.y), width: mm(L.qrBox.size), height: mm(L.qrBox.size) }"><slot name="qr" /></div>
    <div class="sticker-face__line sticker-face__code" :style="line(L.code, shortCode, 600)">{{ shortCode }}</div>
    <div class="sticker-face__band" :style="{ ...box(L.band), borderRadius: mm(L.radius), background: ink.band }" />
    <div class="sticker-face__line sticker-face__plate" :style="line(L.plate, plateText, 700)" data-sticker-plate>{{ plateText }}</div>
    <div class="sticker-face__line sticker-face__level" :style="line(L.level, levelText, 600)" data-sticker-level>{{ levelText }}</div>
  </article>
</template>

<style>
.sticker-face { position: relative; box-sizing: border-box; overflow: hidden; background-size: cover; background-position: center; -webkit-print-color-adjust: exact; print-color-adjust: exact; break-inside: avoid; }
.sticker-face > * { position: absolute; box-sizing: border-box; margin: 0; }
.sticker-face__logo { display: block; object-fit: contain; }
.sticker-face__line { text-align: center; white-space: nowrap; overflow: visible; text-shadow: var(--shadow); }
.sticker-face__tile { background: #fff; box-shadow: 0 0 0.6mm rgba(0, 0, 0, 0.3); }
.sticker-face__qr > * { display: block; width: 100%; height: 100%; image-rendering: pixelated; }
.sticker-face__code { color: #333; text-shadow: none; }
</style>
