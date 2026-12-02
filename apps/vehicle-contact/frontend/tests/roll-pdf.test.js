import { describe, expect, it } from 'vitest'
import { inflateSync } from 'node:zlib'
import { CUTTER_PRESETS, STICKER_PRINT_DEFAULTS } from '../src/domain/qr/sticker-print.js'
import { layoutRoll } from '../src/domain/qr/roll-layout.js'
import { MM, buildRollPdf, buildRollPdfFiles, hexToCmyk } from '../src/infrastructure/media/roll-pdf.js'
import { faceGeometry } from '../src/infrastructure/media/sticker-face-canvas.js'
import { qrSvgPath } from '../src/infrastructure/media/qr-image.js'

// a 1 × 1 white PNG (the face image is drawn by the browser; here only its placement matters)
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64'))
const base = STICKER_PRINT_DEFAULTS.profiles[0]
const item = { vehicleId: 'v1', size: 8, token: 'a'.repeat(64), sticker: { code: 'GENERAL_OFFICER', hex: '#d71920', ink: '#ffffff', label: 'x' } }
// a 1 × 1 JPEG (the type's picture; here only how often it is embedded and where it is drawn matters)
const JPG = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'))

async function build(profile, items = [item], background) {
  const layout = layoutRoll(profile, items.map((x) => ({ key: x.vehicleId, size: x.size })))
  const bytes = await buildRollPdf({ profile, layout, byKey: new Map(items.map((x) => [x.vehicleId, x])), background,
    face: async (x) => ({ png: PNG, qrBox: faceGeometry(x.size).qrBox }), qr: () => qrSvgPath('https://example.test/q/abc', { margin: 2 }) })
  const text = Buffer.from(bytes).toString('latin1')
  // the page content streams (Flate) → the operators
  const ops = [...text.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((m) => { try { return inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1') } catch { return m[1] } }).join('\n')
  return { text, ops, layout }
}

describe('VC-ADR-070 PR 3: the app-built roll PDF', () => {
  it('SP-PDF-00 the default profile (the shop sample): 1 mm black border outside the artwork in 100% K, a grey frame box, NO cut path', async () => {
    const { text, ops } = await build(base)
    const box = [...text.matchAll(/\/MediaBox \[ 0 0 ([\d.]+) ([\d.]+) \]/g)].map((m) => [Math.round(+m[1] / MM), Math.round(+m[2] / MM)])
    expect(box).toEqual([[1200, 97]]) // 5 + 0.25 + 2 + 1 + 80 + 1 + 2 + 0.25 + 5 = 96.5 → 97
    expect(text).not.toMatch(/Separation/)
    expect(ops).not.toMatch(/0 1 0 0 K/) // no magenta: the shop cuts along the black border
    expect(ops).toMatch(/0 0 0 1 K\n2\.834\d* w/) // the black border: 100% K stroke, 1 mm
    expect(ops).toMatch(/0\.708\d* w/) // the frame border 0.25 mm
  })
  it('SP-PDF-01 a spot-colour profile: one page per file at the roll size; the cut line in a Separation colour named CutContour', async () => {
    const { text, ops } = await build({ ...base, cutLine: 'SPOT', spotName: 'CutContour' })
    const box = [...text.matchAll(/\/MediaBox \[ 0 0 ([\d.]+) ([\d.]+) \]/g)].map((m) => [Math.round(+m[1] / MM), Math.round(+m[2] / MM)])
    expect(box).toEqual([[1200, 97]])
    expect(text).toMatch(/\/Separation \/CutContour \/DeviceCMYK/)
    expect(ops).toMatch(/\/CS0 CS\s+1 SCN/)
    expect(ops).toMatch(/0\.25 w/)
    expect(ops).toMatch(/ c\n/) // rounded corners as curves
    expect(ops).toMatch(/0 0\.884 0\.851 0\.157 k/) // the red #d71920 as CMYK fill
  })
  it('SP-PDF-02 a plain magenta profile: CMYK 0/100/0/0 stroke, no spot colour; dashed + square + registration marks', async () => {
    const { text, ops } = await build({ ...base, cutLine: 'MAGENTA', lineStyle: 'DASHED', corner: 'SQUARE', cornerRadiusMm: 0, registrationMarks: true })
    expect(text).not.toMatch(/Separation/)
    expect(ops).toMatch(/0 1 0 0 K/)
    expect(ops).toMatch(/\[5\.669\d* 2\.834\d*\] 0 d/)
    expect(ops).toMatch(/0 0 0 1 k/) // QR modules + marks in 100% K
  })
  it('SP-PDF-03 colours convert to CMYK; the QR sits inside the face tile', () => {
    expect(hexToCmyk('#ffffff')).toEqual([0, 0, 0, 0])
    expect(hexToCmyk('#000000')).toEqual([0, 0, 0, 1])
    expect(hexToCmyk('#ff00ff')).toEqual([0, 1, 0, 0])
    const g = faceGeometry(8) // VC-ADR-075: 55 % of the width, centred
    expect(g.qrBox.size).toBeCloseTo(44, 9)
    expect(g.qrBox.x).toBeCloseTo(18, 9)
    expect(g.qrBox.y + g.qrBox.size).toBeLessThan(g.band.y)
    expect(faceGeometry(10).qrBox.size).toBeCloseTo(55, 9)
  })
  it('SP-PDF-04 VC-ADR-075: each type\'s picture is fetched and embedded ONCE, drawn under every face of that type, clipped to the artwork', async () => {
    const asked = []
    const items = [item, { ...item, vehicleId: 'v2' }, { ...item, vehicleId: 'v3', sticker: { ...item.sticker, code: 'NEW_TYPE' } }]
    const { text, ops } = await build(base, items, async (x) => { asked.push(x.sticker.code); return x.sticker.code === 'NEW_TYPE' ? null : JPG })
    expect(asked).toEqual(['GENERAL_OFFICER', 'NEW_TYPE']) // once per type
    expect((text.match(/\/Filter \/DCTDecode/g) || []).length).toBe(1) // one JPEG object for two red stickers
    expect((ops.match(/W\s+n/g) || []).length).toBe(2) // two pictures drawn, each inside a clip
  })
  it('SP-PDF-05 without pictures (older callers) nothing is clipped or embedded as JPEG', async () => {
    const { text, ops } = await build(base)
    expect(text).not.toMatch(/DCTDecode/)
    expect(ops).not.toMatch(/W\s+n/)
  })
})

// VC-ADR-076: one layout wherever it is printed — a sheet of paper, the edge per profile, opaque faces, one file per page
describe('VC-ADR-076 sheets, opaque faces, one file per page', () => {
  const office = STICKER_PRINT_DEFAULTS.profiles.find((p) => p.id === 'office-a4')
  const many = (n, size = 5) => Array.from({ length: n }, (_, i) => ({ ...item, vehicleId: 'v' + i, size }))
  it('SP-PDF-06 the office A4 profile: every page the whole A4 (210 × 297 mm), the 8 mm edge, the same sticker geometry as the roll', async () => {
    const items = many(20)
    const layout = layoutRoll(office, items.map((x) => ({ key: x.vehicleId, size: x.size })))
    expect(layout.files.length).toBe(2) // 3 per row × 4 rows on A4 = 12 a page
    expect(layout.files.every((f) => f.widthMm === 210 && f.lengthMm === 297)).toBe(true)
    expect(layout.files[0].cells[0]).toMatchObject({ x: 11.25, y: 11.25 }) // edge 8 + frame 0.25 + padding 2 + border 1
    const roll = layoutRoll(base, items.map((x) => ({ key: x.vehicleId, size: x.size })))
    expect(roll.files[0].cells[1].x - roll.files[0].cells[0].x).toBe(layout.files[0].cells[1].x - layout.files[0].cells[0].x) // same pitch
    const { text } = await build(office, items)
    const box = [...text.matchAll(/\/MediaBox \[ 0 0 ([\d.]+) ([\d.]+) \]/g)].map((m) => [Math.round(+m[1] / MM), Math.round(+m[2] / MM)])
    expect(box).toEqual([[210, 297], [210, 297]])
  })
  it('SP-PDF-07 flatten: a face given as JPEG is embedded as JPEG, clipped, with no PNG / soft mask (no transparency) and no separate picture', async () => {
    const layout = layoutRoll(base, [{ key: 'v1', size: 8 }])
    let pictures = 0
    const bytes = await buildRollPdf({ profile: base, layout, byKey: new Map([['v1', item]]), background: async () => { pictures++; return JPG },
      face: async (x) => ({ jpeg: JPG, qrBox: faceGeometry(x.size).qrBox }), qr: () => qrSvgPath('https://example.test/q/abc', { margin: 2 }) })
    const text = Buffer.from(bytes).toString('latin1')
    expect((text.match(/\/Filter \/DCTDecode/g) || []).length).toBe(1)
    expect(text).not.toMatch(/\/SMask/)
    expect(pictures).toBe(0) // the picture is already in the face
  })
  it('SP-PDF-08 pagePerFile: one PDF per page (Mimaki print & cut: one page per job); otherwise one PDF', async () => {
    const items = many(20)
    const layout = layoutRoll(office, items.map((x) => ({ key: x.vehicleId, size: x.size })))
    const args = { layout, byKey: new Map(items.map((x) => [x.vehicleId, x])), face: async (x) => ({ png: PNG, qrBox: faceGeometry(x.size).qrBox }), qr: () => null }
    const split = await buildRollPdfFiles({ ...args, profile: { ...office, pagePerFile: true } })
    expect(split.map((x) => [x.page, x.pages])).toEqual([[1, 2], [2, 2]])
    for (const x of split) expect((Buffer.from(x.bytes).toString('latin1').match(/\/Type \/Page\b/g) || []).length).toBe(1)
    const one = await buildRollPdfFiles({ ...args, profile: office })
    expect(one.map((x) => [x.page, x.pages])).toEqual([[0, 2]])
  })
})

// owner 2026-12-02 "ทำให้รองรับ Konica minolta 84HC": a sheet press + a separate cutter
describe('VC-ADR-076 digital press: a print file and a cut file', () => {
  it('SP-PDF-09 separateCutFile: the print file has no cut colour (a press would print it), the cut file only the cut paths on the same page', async () => {
    const press = { ...STICKER_PRINT_DEFAULTS.profiles[1], id: 'press', paper: 'SRA3', rollWidthMm: 320, maxLengthMm: 450, ...CUTTER_PRESETS.DIGITAL_PRESS, cutter: 'DIGITAL_PRESS' }
    const items = [item]
    const layout = layoutRoll(press, items.map((x) => ({ key: x.vehicleId, size: x.size })))
    const files = await buildRollPdfFiles({ profile: press, layout, byKey: new Map(items.map((x) => [x.vehicleId, x])),
      face: async (x) => ({ jpeg: JPG, qrBox: faceGeometry(x.size).qrBox }), qr: () => qrSvgPath('https://example.test/q/abc', { margin: 2 }) })
    expect(files.map((x) => x.part)).toEqual(['print', 'cut'])
    const [print, cut] = files.map((x) => Buffer.from(x.bytes).toString('latin1'))
    expect(print).not.toMatch(/Separation/)
    expect(print).toMatch(/DCTDecode/)
    expect(cut).toMatch(/\/Separation \/CutContour \/DeviceCMYK/)
    expect(cut).not.toMatch(/\/Subtype \/Image/) // nothing printed in the cut file
    const box = (t) => [...t.matchAll(/\/MediaBox \[ 0 0 ([\d.]+) ([\d.]+) \]/g)].map((m) => [Math.round(+m[1] / MM), Math.round(+m[2] / MM)])
    expect(box(print)).toEqual([[320, 450]]); expect(box(cut)).toEqual([[320, 450]]) // the same page: the cut lands on the print
    // no cut path at all → one file, whatever separateCutFile says
    const none = await buildRollPdfFiles({ profile: { ...press, cutLine: 'NONE' }, layout, byKey: new Map(items.map((x) => [x.vehicleId, x])),
      face: async (x) => ({ jpeg: JPG, qrBox: faceGeometry(x.size).qrBox }), qr: () => null })
    expect(none.map((x) => x.part)).toEqual(['all'])
  })
})
