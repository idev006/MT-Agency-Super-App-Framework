// VC-ADR-070 PR 3: the print-shop roll as a PDF the app builds itself (the browser's own print cannot name a spot colour).
//   - one page per file of layoutRoll, the roll width × the file length
//   - each sticker: its colour as CMYK to the bleed, the face (text, white tile) as a high-resolution image drawn by the
//     browser (Thai text shaped correctly — pdf-lib does not position Thai marks), the QR as vector modules (100% K)
//   - the die-cut line: a vector path on the trim, stroked in a Separation colour named by the profile (e.g. CutContour;
//     alternate 100% magenta) or, for a MAGENTA profile, plain CMYK 0/100/0/0; solid or dashed, the profile's width
//   - optional registration marks (100% K) in the four corners
// pdf-lib is loaded only when this module is (the print page imports it on the button press).
import {
  PDFDocument, PDFName, PDFNumber, PDFOperator, appendBezierCurve, closePath, fill, lineTo, moveTo, popGraphicsState,
  pushGraphicsState, rectangle, setDashPattern, setFillingCmykColor, setLineWidth, stroke,
} from 'pdf-lib'
import { MARK_MM, cutRect, effectiveBleed } from '../../domain/qr/roll-layout.js'

export const MM = 72 / 25.4
const pt = (mm) => mm * MM

export function hexToCmyk(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const k = 1 - Math.max(r, g, b)
  if (k >= 1) return [0, 0, 0, 1]
  const round = (v) => Math.round(v * 1000) / 1000
  return [round((1 - r - k) / (1 - k)), round((1 - g - k) / (1 - k)), round((1 - b - k) / (1 - k)), round(k)]
}

// rounded rectangle path (pt, PDF coordinates: origin bottom-left)
function roundRect(x, y, w, h, r) {
  if (!r) return [rectangle(x, y, w, h)]
  const c = r * 0.5523
  return [moveTo(x + r, y), lineTo(x + w - r, y), appendBezierCurve(x + w - r + c, y, x + w, y + r - c, x + w, y + r),
    lineTo(x + w, y + h - r), appendBezierCurve(x + w, y + h - r + c, x + w - r + c, y + h, x + w - r, y + h),
    lineTo(x + r, y + h), appendBezierCurve(x + r - c, y + h, x, y + h - r + c, x, y + h - r),
    lineTo(x, y + r), appendBezierCurve(x, y + r - c, x + r - c, y, x + r, y), closePath()]
}

// the Separation colour space for the cut line: tint 1 = the spot; the alternate shows it as 100% magenta
function spotColourSpace(doc, name) {
  const tint = doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 1, 0, 0], N: 1 })
  return doc.context.obj([PDFName.of('Separation'), PDFName.of(name), PDFName.of('DeviceCMYK'), tint])
}

// layout: layoutRoll(...) · byKey: Map key → { sticker: {hex}, ... } · face(item) → { png: Uint8Array, qrBox: {x, y, size} mm in the face }
// qr(item) → { size, d } (module path, qr-image.js qrSvgPath)
export async function buildRollPdf({ profile, layout, byKey, face, qr, title = 'P6 stickers' }) {
  const doc = await PDFDocument.create()
  doc.setTitle(title); doc.setCreator('P6 Vehicle Contact'); doc.setProducer('P6 Vehicle Contact (pdf-lib)')
  const spot = profile.cutLine === 'SPOT' ? doc.context.register(spotColourSpace(doc, profile.spotName)) : null
  const eb = effectiveBleed(profile)
  for (const file of layout.files) {
    const W = pt(file.widthMm), H = pt(file.lengthMm)
    const page = doc.addPage([W, H])
    const yOf = (yMm, hMm) => H - pt(yMm + hMm) // top-down mm → PDF bottom-left pt
    for (const cell of file.cells) {
      const item = byKey.get(cell.key), s = cell.size * 10
      // colour to the bleed
      page.pushOperators(pushGraphicsState(), setFillingCmykColor(...hexToCmyk(item.sticker.hex)),
        rectangle(pt(cell.x - eb), yOf(cell.y - eb, s + 2 * eb), pt(s + 2 * eb), pt(s + 2 * eb)), fill(), popGraphicsState())
      // the face (text + white tile) as an image, then the QR as vector modules on the tile
      const f = await face(item)
      const img = await doc.embedPng(f.png)
      page.drawImage(img, { x: pt(cell.x), y: yOf(cell.y, s), width: pt(s), height: pt(s) })
      const code = qr(item)
      if (code) {
        const m = f.qrBox.size / code.size, ops = [pushGraphicsState(), setFillingCmykColor(0, 0, 0, 1)]
        for (const [, c, r] of code.d.matchAll(/M(\d+) (\d+)h1v1h-1z/g))
          ops.push(rectangle(pt(cell.x + f.qrBox.x + c * m), yOf(cell.y + f.qrBox.y + r * m, m), pt(m) + 0.01, pt(m) + 0.01))
        ops.push(fill(), popGraphicsState())
        page.pushOperators(...ops)
      }
    }
    // the die-cut lines, last (on top)
    const ops = [pushGraphicsState(), setLineWidth(profile.lineWidthPt)]
    if (profile.lineStyle === 'DASHED') ops.push(setDashPattern([pt(2), pt(1)], 0))
    if (spot) {
      page.node.Resources().set(PDFName.of('ColorSpace'), doc.context.obj({ CS0: spot }))
      ops.push(PDFOperator.of('CS', [PDFName.of('CS0')]), PDFOperator.of('SCN', [PDFNumber.of(1)]))
    } else ops.push(PDFOperator.of('K', [0, 1, 0, 0].map((n) => PDFNumber.of(n))))
    for (const cell of file.cells) {
      const r = cutRect(profile, cell.size)
      ops.push(...roundRect(pt(cell.x), yOf(cell.y, r.height), pt(r.width), pt(r.height), pt(r.rx)), stroke())
    }
    ops.push(popGraphicsState())
    if (profile.registrationMarks) {
      const o = 5, mk = MARK_MM, t = 0.6, w = file.widthMm, h = file.lengthMm
      ops.push(pushGraphicsState(), setFillingCmykColor(0, 0, 0, 1))
      for (const [x, y, sx, sy] of [[o, o, 1, 1], [w - o, o, -1, 1], [o, h - o, 1, -1], [w - o, h - o, -1, -1]]) {
        ops.push(rectangle(pt(Math.min(x, x + sx * mk)), yOf(Math.min(y, y + sy * t), t), pt(mk), pt(t)),
          rectangle(pt(Math.min(x, x + sx * t)), yOf(Math.min(y, y + sy * mk), mk), pt(t), pt(mk)))
      }
      ops.push(fill(), popGraphicsState())
    }
    page.pushOperators(...ops)
  }
  return doc.save({ useObjectStreams: false })
}
