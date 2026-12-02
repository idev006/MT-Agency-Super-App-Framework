// VC-ADR-070 PR 3 / VC-ADR-075: one sticker face drawn by the browser on a canvas at print resolution, so Thai text is shaped
// by the browser. The geometry is domain/qr/sticker-design.js (the same as StickerFace.vue on screen).
// The face is the FOREGROUND only, on a transparent canvas: the badge, the texts, the white tile and the translucent band.
// The background picture is NOT drawn here — the PDF embeds each picture once and draws it under every face of that type
// (a picture per face would make the file huge). The QR is NOT drawn either: the PDF draws it as vector modules in qrBox.
import { STICKER_FONT, faceLayout, inkStyle, levelLine, plateLine } from '../../domain/qr/sticker-design.js'

export { FACE_DPI } from '../../domain/qr/sticker-design.js' // the face picture's resolution (one value for the canvas and the print page)
import { FACE_DPI } from '../../domain/qr/sticker-design.js'

export const faceGeometry = (sizeCm, opts) => faceLayout(sizeCm, opts)

// the sticker font must be in before a canvas draws with it (the print page registered it, StickerFace / sticker-fonts.js)
export async function stickerFontsLoaded() {
  if (typeof document === 'undefined' || !document.fonts?.load) return
  await Promise.all([document.fonts.load(`600 10px ${STICKER_FONT}`), document.fonts.load(`700 10px ${STICKER_FONT}`)]).catch(() => undefined)
}

// logo: an ImageBitmap of the Police Region 6 badge (null = no badge) · plain: true = a type without a picture, so the
// face carries its colour itself (as before) · flat (VC-ADR-076): the colour + the type's picture (an ImageBitmap, or null)
// drawn IN the face and the result an opaque JPEG — no transparency in the PDF
export async function renderStickerFace({ item, unitMark, fontFamily, radiusMm = 0, dpi = FACE_DPI, logo = null, plain = false, flat = false, picture = null }) {
  const g = faceLayout(item.size, { logo: Boolean(logo) })
  const px = (mm) => (mm / 25.4) * dpi
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.round(px(g.W))
  const ctx = canvas.getContext('2d')
  await stickerFontsLoaded()
  if (document.fonts?.ready) await document.fonts.ready
  const font = `${STICKER_FONT}, ${fontFamily}`
  // the artwork's corners: transparent outside the radius, so the black border round the artwork stays clean
  if (flat) { // opaque: the colour, then the picture, over the whole square (the PDF clips the corners)
    ctx.fillStyle = item.sticker.hex; ctx.fillRect(0, 0, canvas.width, canvas.height)
    if (picture) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(picture, 0, 0, canvas.width, canvas.height) }
  } else if (radiusMm > 0) { ctx.beginPath(); ctx.roundRect(0, 0, canvas.width, canvas.height, px(radiusMm)); ctx.clip() }
  if (plain && !flat) { ctx.fillStyle = item.sticker.hex; ctx.fillRect(0, 0, canvas.width, canvas.height) }
  const ink = inkStyle(item.sticker.ink)
  const shadow = (on) => {
    ctx.shadowColor = on && ink.shadow ? ink.shadow : 'transparent'
    ctx.shadowBlur = on && ink.shadow ? px(g.shadowBlur) : 0
    ctx.shadowOffsetY = on && ink.shadow ? px(g.shadowY) : 0
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  const text = (t, value, weight, colour = item.sticker.ink, withShadow = true) => {
    if (!value) return
    shadow(withShadow); ctx.fillStyle = colour; ctx.font = `${weight} ${px(t.size)}px ${font}`
    ctx.fillText(value, px(t.cx), px(t.cy), px(t.maxWidth))
    shadow(false)
  }
  if (g.logo) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(logo, px(g.logo.x), px(g.logo.y), px(g.logo.width), px(g.logo.height)) }
  text(g.head, unitMark, 600)
  // the white tile (rounded, a soft shadow) — the QR goes on it as vectors in the PDF
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = px(0.6); ctx.fillStyle = '#ffffff'
  ctx.beginPath(); ctx.roundRect(px(g.tile.x), px(g.tile.y), px(g.tile.width), px(g.tile.height), px(g.radius)); ctx.fill(); ctx.restore()
  text(g.code, item.shortCode, 600, '#333333', false)
  // the translucent band behind the plate + level lines
  ctx.fillStyle = ink.band; ctx.beginPath(); ctx.roundRect(px(g.band.x), px(g.band.y), px(g.band.width), px(g.band.height), px(g.radius)); ctx.fill()
  text(g.plate, plateLine(item.plate, item.provinceName), 700)
  text(g.level, levelLine(item.sticker.label), 600)
  if (flat) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), qrBox: g.qrBox }
  }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  return { png: new Uint8Array(await blob.arrayBuffer()), qrBox: g.qrBox }
}
