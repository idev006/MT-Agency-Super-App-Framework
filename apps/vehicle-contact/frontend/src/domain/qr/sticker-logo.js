// Owner 2026-12-02 (design A approved): the Police Region 6 badge at the top left of a sticker, beside the plate and province.
// ONE geometry for the three renderers (A4 sheet, roll preview, the print-shop PDF): mm in the face, proportional to the 8 cm
// design (as faceGeometry). The QR, the plate size and the sticker size do not change; the plate + province are centred in the
// width the badge leaves. On a dark colour (white ink) the badge gets a white rounded halo, else its navy blends in.
export const LOGO_FILE = 'police6-logo.png' // served from the web app's public folder
export const LOGO_ASPECT = 1242 / 1266 // width / height of the badge artwork

export function logoGeometry(sizeCm) {
  const f = sizeCm / 8
  const pad = 3.5 * f, plate = 9.5 * f, prov = 4.2 * f
  const height = 0.98 * (1.1 * plate + 1.1 * prov) // the head's height
  const width = height * LOGO_ASPECT
  const gap = 1 * f
  return Object.freeze({ x: pad, y: pad, width, height, halo: 0.06 * height, haloRadius: 0.18 * height,
    // the text column right of the badge: its centre and the width the plate may use (from the face's left edge, mm)
    textCentre: pad + width + gap + (sizeCm * 10 - pad - (pad + width + gap)) / 2, textWidth: sizeCm * 10 - 2 * pad - width - gap })
}

export const logoOn = (setting) => (setting && setting.logo ? setting.logo : 'HEADER') === 'HEADER'
// white text on the sticker colour = a dark colour → the badge sits on a white halo
export const needsHalo = (ink) => String(ink || '').trim().toLowerCase() === '#ffffff'
