// VC-ADR-075 (owner 2026-12-02, mock-up v5 approved: "เริ่มเขียนโค้ด"): the sticker design — a glossy background picture
// per type of vehicle user, the Pridi font, the Police Region 6 badge at the top left, "ตำรวจภูธรภาค 6" centred on top,
// the QR on a white tile at 55 % of the width (60 % in v5; owner: smaller, clear of the text), then "plate province" on one line and "ระดับ <type>" under it, both on a
// translucent band. ONE geometry for the three renderers (A4 sheet, roll preview, the print-shop PDF), in mm from the
// artwork's top-left corner; every length is a fraction of the sticker's width, so every size is the same design scaled.
import { LOGO_ASPECT } from './sticker-logo.js'

export const STICKER_FONT = 'Pridi' // static SemiBold (600) + Bold (700), SIL OFL — public/fonts/
export const STICKER_FONT_FILES = Object.freeze({ 600: 'fonts/Pridi-SemiBold.ttf', 700: 'fonts/Pridi-Bold.ttf' })
export const FACE_DPI = 600 // the print-file face picture's resolution (the canvas in infrastructure/media and the print page's words)

// the owner's pictures (assets/<colour>.png → public/sticker-bg/<colour>.jpg), by the type's code. A type an admin adds
// later has no picture: its sticker is its plain colour (the colour setting), with the same layout.
const BACKGROUNDS = Object.freeze({ GENERAL_OFFICER: 'red', SENIOR_OFFICER: 'blue', JUNIOR_OFFICER: 'green', NCO: 'yellow', CO_RESIDENT: 'purple', PUBLIC: 'pink' })
export const backgroundFile = (code) => (BACKGROUNDS[code] ? `sticker-bg/${BACKGROUNDS[code]}.jpg` : '')

// fractions of the width W (mock-up v5)
export const DESIGN = Object.freeze({
  pad: 0.03, headRow: 0.105, head: 0.066, logo: 0.15, logoGap: 0.012, gap: 0.02, bandGap: 0.04,
  qr: 0.55, tilePad: 0.018, tileRadius: 0.025, code: 0.03, plate: 0.082, level: 0.05,
})

const light = (ink) => String(ink || '').trim().toLowerCase() === '#ffffff'
// white text gets a soft dark shadow and a dark band; dark text a light band (readable over the glare of the picture)
export const inkStyle = (ink) => (light(ink)
  ? { shadow: 'rgba(0,0,0,0.55)', band: 'rgba(0,0,0,0.25)' }
  : { shadow: '', band: 'rgba(255,255,255,0.35)' })

export function faceLayout(sizeCm, { logo = true } = {}) {
  const W = sizeCm * 10, u = (f) => f * W, D = DESIGN
  const pad = u(D.pad)
  const logoH = u(D.logo), logoW = logoH * LOGO_ASPECT
  const tp = u(D.tilePad), qr = u(D.qr), tileW = qr + 2 * tp
  const tileX = (W - tileW) / 2, tileY = pad + u(D.headRow) + u(D.gap)
  const tileH = tp + qr + u(D.code) * 1.3 + tp * 0.5
  const y0 = tileY + tileH + u(D.bandGap) // owner 2026-12-02: QR 55 %, more room above the text band
  const textW = W - 5 * pad
  return Object.freeze({
    W, radius: u(D.tileRadius),
    logo: logo ? { x: pad, y: pad, width: logoW, height: logoH } : null,
    // texts: centre point (cy = the middle of the em box, canvas textBaseline 'middle'), size and the widest they may run
    head: { cx: W / 2, cy: pad + u(D.headRow) / 2 + u(0.004), size: u(D.head), maxWidth: logo ? W - 2 * (pad + logoW + u(D.logoGap)) : W - 2 * pad },
    tile: { x: tileX, y: tileY, width: tileW, height: tileH },
    qrBox: { x: tileX + tp, y: tileY + tp, size: qr },
    code: { cx: W / 2, cy: tileY + tp + qr + u(D.code) * 0.68, size: u(D.code), maxWidth: tileW },
    band: { x: pad * 1.5, y: y0 - u(0.01), width: W - 3 * pad, height: W - pad * 0.6 - y0 + u(0.01) },
    plate: { cx: W / 2, cy: y0 + u(D.plate) * 0.62, size: u(D.plate), maxWidth: textW },
    level: { cx: W / 2, cy: y0 + u(D.plate) * 1.15 + u(D.level) * 0.62, size: u(D.level), maxWidth: textW },
    shadowBlur: u(0.008), shadowY: u(0.003),
  })
}

// owner 2026-12-02 "หมวดอักษรและเลขทะเบียนต้องเว้นวรรค": the letters, a space, then the number (กข1234 → กข 1234,
// 1กก9999 → 1กก 9999); a plate already spaced, or without that shape, is only trimmed
export const plateSpaced = (plate) => String(plate || '').trim().replace(/\s+/g, ' ').replace(/([ก-ฮ]) ?(\d)/, '$1 $2')
export const plateLine = (plate, provinceName) => [plateSpaced(plate), provinceName].filter(Boolean).join(' ')
export const levelLine = (label) => (label ? `ระดับ ${label}` : '')
