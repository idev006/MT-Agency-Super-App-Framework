// VC-ADR-070 PR 3: one sticker face (colour, plate, province, white tile, short code, footer) drawn by the browser on a
// canvas at print resolution, so Thai text is shaped by the browser. The QR itself is NOT drawn: the PDF draws it as vector
// modules in qrBox (mm, in the face). Proportions = the 8 cm design × size / 8 (QrRollSheet.vue).
import { logoGeometry, needsHalo } from '../../domain/qr/sticker-logo.js'

export const FACE_DPI = 600

export function faceGeometry(sizeCm) {
  const f = sizeCm / 8, S = sizeCm * 10
  const pad = 3.5 * f, plate = 9.5 * f, prov = 4.2 * f, tilePad = 1.5 * f, qr = 44 * f, code = 3 * f, foot = 4 * f
  const headH = 1.1 * plate + 1.1 * prov, tileW = qr + 2 * tilePad, tileH = tilePad + qr + 1.1 * code + 0.5 * f, footH = 1.1 * foot
  const gap = Math.max(0, (S - 2 * pad - headH - tileH - footH) / 2)
  const tileY = pad + headH + gap
  return { S, pad, plate, prov, code, foot, headH, tileW, tileH, tileX: (S - tileW) / 2, tileY, footY: S - pad - footH, radius: tilePad,
    qrBox: { x: (S - qr) / 2, y: tileY + tilePad, size: qr } }
}

// logo (owner 2026-12-02 design A): an ImageBitmap of the Police Region 6 badge, drawn at the top left; null = no badge
export async function renderStickerFace({ item, unitMark, fontFamily, radiusMm = 0, dpi = FACE_DPI, logo = null }) {
  const g = faceGeometry(item.size)
  const px = (mm) => (mm / 25.4) * dpi
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.round(px(g.S))
  const ctx = canvas.getContext('2d')
  if (document.fonts?.ready) await document.fonts.ready
  // the artwork's corners: transparent outside the radius, so the black border round the artwork stays clean
  if (radiusMm > 0) { ctx.beginPath(); ctx.roundRect(0, 0, canvas.width, canvas.height, px(radiusMm)); ctx.clip() }
  ctx.fillStyle = item.sticker.hex
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = item.sticker.ink
  const text = (value, sizeMm, weight, yMm, colour = item.sticker.ink, maxMm = g.S - 2 * g.pad, centreMm = g.S / 2) => {
    ctx.fillStyle = colour; ctx.font = `${weight} ${px(sizeMm)}px ${fontFamily}`
    ctx.fillText(value, px(centreMm), px(yMm), px(maxMm))
  }
  const L = logo ? logoGeometry(item.size) : null
  if (L) {
    if (needsHalo(item.sticker.ink)) {
      ctx.fillStyle = '#ffffff'; ctx.beginPath()
      ctx.roundRect(px(L.x - L.halo), px(L.y - L.halo), px(L.width + 2 * L.halo), px(L.height + 2 * L.halo), px(L.haloRadius)); ctx.fill()
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(logo, px(L.x), px(L.y), px(L.width), px(L.height))
  }
  text(item.plate, g.plate, 800, g.pad, item.sticker.ink, L ? L.textWidth : undefined, L ? L.textCentre : undefined)
  text(item.provinceName || '', g.prov, 600, g.pad + 1.1 * g.plate, item.sticker.ink, L ? L.textWidth : undefined, L ? L.textCentre : undefined)
  // the white tile (rounded) — the QR goes on it as vectors in the PDF
  ctx.fillStyle = '#ffffff'
  ctx.beginPath(); ctx.roundRect(px(g.tileX), px(g.tileY), px(g.tileW), px(g.tileH), px(g.radius)); ctx.fill()
  text(item.shortCode, g.code, 400, g.qrBox.y + g.qrBox.size, '#333333', g.tileW)
  text(`${unitMark} · ${item.sticker.label}`, g.foot, 700, g.footY)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  return { png: new Uint8Array(await blob.arrayBuffer()), qrBox: g.qrBox }
}
