// VC-ADR-070 PR 3: the print-shop roll as a PDF the app builds itself (the browser's own print cannot name a spot colour and
// prints RGB). Same positions as the print preview (layoutRoll), profile v2:
//   - one page per file of layoutRoll, the roll width × the file length
//   - each sticker: its colour (CMYK) under the artwork (+ the bleed); its background picture (VC-ADR-075, embedded once per
//     picture, clipped to the artwork's corners); the face (text, white tile) as a high-resolution image drawn by the
//     browser (Thai text shaped correctly — pdf-lib does not position Thai marks); the QR as vector modules (100% K)
//   - the printed black border OUTSIDE the artwork (borderHex as CMYK; black = 100% K) — the shop die-cuts along it
//   - the frame: a CSS-like box (frameBorderMm, frameHex, frameRadiusMm) — or a cut path when frameCut
//   - an optional cut path (cutLine MAGENTA = CMYK 0/100/0/0, SPOT = a Separation colour named by the profile, e.g.
//     CutContour, alternate 100% magenta) on the border's outer edge or centre; solid or dashed, the profile's width
//   - optional registration marks (100% K) in the four corners
//   - VC-ADR-076: flatten (default) = the face comes as ONE opaque JPEG with the picture in it (no transparency in the file —
//     some cutter RIPs refuse it), drawn clipped to the artwork; pagePerFile = one PDF per page (Mimaki print & cut: one page)
// pdf-lib is loaded only when this module is (the print page imports it on the button press).
import {
  PDFDocument, PDFName, PDFNumber, PDFOperator, appendBezierCurve, clip, closePath, endPath, fill, lineTo, moveTo, popGraphicsState,
  pushGraphicsState, rectangle, setDashPattern, setFillingCmykColor, setLineWidth, setStrokingCmykColor, stroke,
} from 'pdf-lib'
import { MARK_MM, borderRing, cutRect, frameRect, grownRect, outsetOf } from '../../domain/qr/roll-layout.js'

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

// the Separation colour space for a cut path: tint 1 = the spot; the alternate shows it as 100% magenta
function spotColourSpace(doc, name) {
  const tint = doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 1, 0, 0], N: 1 })
  return doc.context.obj([PDFName.of('Separation'), PDFName.of(name), PDFName.of('DeviceCMYK'), tint])
}

// layout: layoutRoll(...) · byKey: Map key → { sticker: {hex}, ... } · face(item) → { png | jpeg: Uint8Array, qrBox: {x, y, size} mm in the
// artwork } (jpeg = flattened: opaque, the picture already in it)
// qr(item) → { size, d } (module path, qr-image.js qrSvgPath) · background(item) → JPEG bytes of the type's picture, or null
// (a type without a picture); called once per picture — the same bytes are embedded once and drawn under every face
// part (VC-ADR-076, separateCutFile): 'all' = everything · 'print' = everything but the cut paths (a press must not print
// them) · 'cut' = only the cut paths (+ marks) on the same page size, for the separate cutter
export async function buildRollPdf({ profile, layout, byKey, face, qr, background = async () => null, title = 'P6 stickers', part = 'all' }) {
  const doc = await PDFDocument.create()
  doc.setTitle(title); doc.setCreator('P6 Vehicle Contact'); doc.setProducer('P6 Vehicle Contact (pdf-lib)')
  const hasCut = part !== 'print' && (profile.cutLine !== 'NONE' || (profile.frame && profile.frameCut))
  const drawArt = part !== 'cut'
  const spot = hasCut && profile.cutLine === 'SPOT' ? doc.context.register(spotColourSpace(doc, profile.spotName)) : null
  const ring = borderRing(profile), outset = outsetOf(profile)
  const pictures = new Map() // the type's code → the embedded picture (or null)
  const pictureOf = async (item) => {
    const code = item.sticker.code || ''
    if (!pictures.has(code)) { const bytes = await background(item); pictures.set(code, bytes ? await doc.embedJpg(bytes) : null) }
    return pictures.get(code)
  }
  for (const file of layout.files) {
    const W = pt(file.widthMm), H = pt(file.lengthMm)
    const page = doc.addPage([W, H])
    // a rect of layoutRoll's top-down mm (relative to a cell's artwork corner) → PDF pt
    const box = (cell, g) => [pt(cell.x + g.x), H - pt(cell.y + g.y + g.height), pt(g.width), pt(g.height), pt(g.rx)]
    for (const cell of drawArt ? file.cells : []) {
      const item = byKey.get(cell.key)
      // colour under the artwork (+ the bleed without a border)
      page.pushOperators(pushGraphicsState(), setFillingCmykColor(...hexToCmyk(item.sticker.hex)),
        ...roundRect(...box(cell, grownRect(profile, cell.size, outset))), fill(), popGraphicsState())
      const s = cell.size * 10
      // the background picture, clipped to the artwork (its rounded corners)
      const f = await face(item)
      const picture = f.jpeg ? null : await pictureOf(item)
      if (picture) {
        page.pushOperators(pushGraphicsState(), ...roundRect(...box(cell, grownRect(profile, cell.size, 0))), clip(), endPath())
        page.drawImage(picture, { x: pt(cell.x), y: H - pt(cell.y + s), width: pt(s), height: pt(s) })
        page.pushOperators(popGraphicsState())
      }
      // the face (text + white tile, corners clipped to the artwork radius) as an image, then the QR as vector modules
      if (f.jpeg) { // flattened: one opaque image, its corners clipped to the artwork (a clip, not transparency)
        const img = await doc.embedJpg(f.jpeg)
        page.pushOperators(pushGraphicsState(), ...roundRect(...box(cell, grownRect(profile, cell.size, 0))), clip(), endPath())
        page.drawImage(img, { x: pt(cell.x), y: H - pt(cell.y + s), width: pt(s), height: pt(s) })
        page.pushOperators(popGraphicsState())
      } else {
        const img = await doc.embedPng(f.png)
        page.drawImage(img, { x: pt(cell.x), y: H - pt(cell.y + s), width: pt(s), height: pt(s) })
      }
      const code = qr(item)
      if (code) {
        const m = f.qrBox.size / code.size, ops = [pushGraphicsState(), setFillingCmykColor(0, 0, 0, 1)]
        for (const [, c, r] of code.d.matchAll(/M(\d+) (\d+)h1v1h-1z/g))
          ops.push(rectangle(pt(cell.x + f.qrBox.x + c * m), H - pt(cell.y + f.qrBox.y + (Number(r) + 1) * m), pt(m) + 0.01, pt(m) + 0.01))
        ops.push(fill(), popGraphicsState())
        page.pushOperators(...ops)
      }
    }
    const ops = []
    // the black border outside the artwork (the die-cut guide)
    if (ring && drawArt) {
      ops.push(pushGraphicsState(), setStrokingCmykColor(...hexToCmyk(profile.borderHex)), setLineWidth(pt(ring.width)))
      for (const cell of file.cells) ops.push(...roundRect(...box(cell, grownRect(profile, cell.size, ring.offset))), stroke())
      ops.push(popGraphicsState())
    }
    // the frame (printed), unless it is a cut path
    if (drawArt && profile.frame && !profile.frameCut && profile.frameBorderMm > 0) {
      ops.push(pushGraphicsState(), setStrokingCmykColor(...hexToCmyk(profile.frameHex)), setLineWidth(pt(profile.frameBorderMm)))
      for (const cell of file.cells) ops.push(...roundRect(...box(cell, frameRect(profile, cell.size))), stroke())
      ops.push(popGraphicsState())
    }
    // cut paths, last (on top): the sticker's (optional) and the frame's (frameCut)
    if (hasCut) {
      ops.push(pushGraphicsState(), setLineWidth(profile.lineWidthPt))
      if (profile.lineStyle === 'DASHED') ops.push(setDashPattern([pt(2), pt(1)], 0))
      if (spot) {
        page.node.Resources().set(PDFName.of('ColorSpace'), doc.context.obj({ CS0: spot }))
        ops.push(PDFOperator.of('CS', [PDFName.of('CS0')]), PDFOperator.of('SCN', [PDFNumber.of(1)]))
      } else ops.push(PDFOperator.of('K', [0, 1, 0, 0].map((n) => PDFNumber.of(n))))
      for (const cell of file.cells) {
        const c = cutRect(profile, cell.size)
        if (c) ops.push(...roundRect(...box(cell, c)), stroke())
        if (profile.frame && profile.frameCut) ops.push(...roundRect(...box(cell, frameRect(profile, cell.size))), stroke())
      }
      ops.push(popGraphicsState())
    }
    if (profile.registrationMarks) {
      const o = 5, mk = MARK_MM, t = 0.6, w = file.widthMm, h = file.lengthMm
      ops.push(pushGraphicsState(), setFillingCmykColor(0, 0, 0, 1))
      for (const [x, y, sx, sy] of [[o, o, 1, 1], [w - o, o, -1, 1], [o, h - o, 1, -1], [w - o, h - o, -1, -1]]) {
        const bx = Math.min(x, x + sx * mk), by = Math.min(y, y + sy * t), vx = Math.min(x, x + sx * t), vy = Math.min(y, y + sy * mk)
        ops.push(rectangle(pt(bx), H - pt(by + t), pt(mk), pt(t)), rectangle(pt(vx), H - pt(vy + mk), pt(t), pt(mk)))
      }
      ops.push(fill(), popGraphicsState())
    }
    if (ops.length) page.pushOperators(...ops)
  }
  return doc.save({ useObjectStreams: false })
}
// the files to hand the shop: one PDF, or one per page when the profile asks (pagePerFile); with separateCutFile (a press + a
// separate cutter) each of them twice: the print file (no cut path) and the cut file → [{ bytes, page, pages, part }]
export async function buildRollPdfFiles(args) {
  const { profile, layout } = args, n = layout.files.length
  const parts = profile.separateCutFile && (profile.cutLine !== 'NONE' || (profile.frame && profile.frameCut)) ? ['print', 'cut'] : ['all']
  const groups = !profile.pagePerFile || n <= 1 ? [{ files: layout.files, page: 0 }] : layout.files.map((f, i) => ({ files: [f], page: i + 1 }))
  const out = []
  for (const g of groups)
    for (const part of parts)
      out.push({ bytes: await buildRollPdf({ ...args, part, layout: { ...layout, files: g.files }, title: `${args.title || 'P6 stickers'}${g.page ? ` ${g.page}/${n}` : ''}${part === 'all' ? '' : ` (${part})`}` }), page: g.page, pages: n, part })
  return out
}
