// The file a print shop gets (owner 2026-12-02: "ในส่วนของการเตรียมไฟล์ เพื่อส่งให้ร้าน คุณสร้าง testcases ให้ครบ และ ทำ automate test").
// Case list: docs/PRINT_FILE_TEST_CASES.md. These are the matrix cases — every paper, orientation, sticker size and cutter preset —
// that the single-example tests (roll-pdf.test.js SP-PDF-*, sticker-print.test.js SP-W-*) do not sweep.
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { CUTTERS, CUTTER_PRESETS, PAPERS, SIZE_RANGE, STICKER_PRINT_DEFAULTS, applyCutter, withPaperSize } from '../src/domain/qr/sticker-print.js'
import { boxOf, layoutRoll, marginOf, perRow } from '../src/domain/qr/roll-layout.js'
import { MM, buildRollPdfFiles } from '../src/infrastructure/media/roll-pdf.js'
import { faceGeometry } from '../src/infrastructure/media/sticker-face-canvas.js'
import { qrSvgPath } from '../src/infrastructure/media/qr-image.js'

const [roll, office] = STICKER_PRINT_DEFAULTS.profiles
const SIZES = Array.from({ length: SIZE_RANGE[1] - SIZE_RANGE[0] + 1 }, (_, i) => SIZE_RANGE[0] + i) // 4 … 15 cm
const sheet = (paper, orientation) => withPaperSize({ ...office, id: `t-${paper}-${orientation}`, paper, orientation })
// a 1 × 1 JPEG: a flattened face (only how often and where it is drawn matters here)
const JPG = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'))
const sticker = { code: 'GENERAL_OFFICER', hex: '#d71920', ink: '#ffffff', label: 'x' }
const items = (sizes) => sizes.map((size, i) => ({ vehicleId: `v${i}`, size, token: 'a'.repeat(64), sticker }))

// the frame box of a cell (the outer edge of what the layout reserves for one sticker), mm
const frameBox = (p, c) => { const inset = (boxOf(p, c.size) - c.size * 10) / 2; return { x: c.x - inset, y: c.y - inset, s: boxOf(p, c.size) } }
const overlaps = (a, b) => a.x < b.x + b.s && b.x < a.x + a.s && a.y < b.y + b.s && b.y < a.y + a.s

function checkLayout(p, list) {
  const layout = layoutRoll(p, list.map((x) => ({ key: x.vehicleId, size: x.size })))
  const m = marginOf(p), placed = layout.files.flatMap((f) => f.cells)
  // PF-L1: every sticker placed once or reported unfit — never lost, never twice
  expect(placed.length + layout.unfit.length).toBe(list.length)
  expect(new Set(placed.map((c) => c.key)).size).toBe(placed.length)
  for (const f of layout.files) {
    // PF-L2: the page is the paper (a sheet) or the roll width and at most the length per file (a roll)
    expect(f.widthMm).toBe(p.rollWidthMm)
    if (p.media === 'SHEET') expect(f.lengthMm).toBe(p.maxLengthMm)
    else expect(f.lengthMm).toBeLessThanOrEqual(p.maxLengthMm)
    expect(f.cells.length).toBeGreaterThan(0) // no blank page
    const boxes = f.cells.map((c) => frameBox(p, c))
    for (const b of boxes) { // PF-L3: inside the page, clear of the edge (the cutter / printer margin + marks)
      expect(b.x).toBeGreaterThanOrEqual(m - 1e-9); expect(b.y).toBeGreaterThanOrEqual(m - 1e-9)
      expect(b.x + b.s).toBeLessThanOrEqual(f.widthMm - m + 1e-9); expect(b.y + b.s).toBeLessThanOrEqual(f.lengthMm - m + 1e-9)
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j])).toBe(false) // PF-L4
  }
  // PF-L5: unfit only when the size truly cannot fit this paper / roll
  for (const u of layout.unfit) expect(perRow(p, u.size) === 0 || boxOf(p, u.size) + 2 * m > p.maxLengthMm).toBe(true)
  return layout
}

describe('PF-L the layout on every paper, orientation and size', () => {
  for (const paper of Object.keys(PAPERS)) for (const orientation of ['PORTRAIT', 'LANDSCAPE']) {
    it(`PF-L1..5 ${paper} ${orientation}: every size 4–15 cm, mixed, on the page, clear of the edge, no overlap`, () => {
      const p = sheet(paper, orientation)
      const [w, h] = orientation === 'LANDSCAPE' ? [...PAPERS[paper]].reverse() : PAPERS[paper]
      expect([p.rollWidthMm, p.maxLengthMm]).toEqual([w, h])
      checkLayout(p, items(SIZES.flatMap((s) => [s, s, s])))
    })
  }
  it('PF-L6 the built-in profiles with the most a sheet holds (100 stickers, mixed sizes)', () => {
    const list = items(Array.from({ length: 100 }, (_, i) => STICKER_PRINT_DEFAULTS.sizes[i % 3]))
    for (const p of [roll, office]) expect(checkLayout(p, list).unfit).toEqual([])
    expect(checkLayout(office, items(Array(100).fill(5))).files.length).toBe(9) // 12 a page → 9 pages
  })
  it('PF-L7 a size bigger than the paper is reported, not cut off: 15 cm does not fit A5 either way, fits A4', () => {
    expect(checkLayout(sheet('A5', 'PORTRAIT'), items([15, 5])).unfit.map((x) => x.size)).toEqual([15])
    expect(checkLayout(sheet('A5', 'LANDSCAPE'), items([15])).unfit.length).toBe(1)
    expect(checkLayout(sheet('A4', 'PORTRAIT'), items([15])).unfit).toEqual([])
    expect(layoutRoll(sheet('A5', 'PORTRAIT'), [{ key: 'a', size: 15 }]).files).toEqual([]) // nothing to print → no page
  })
  it('PF-L8 registration marks keep every sticker out of the mark zone; a roll splits past the length per file', () => {
    checkLayout({ ...office, registrationMarks: true }, items(Array(30).fill(5)))
    const short = { ...roll, maxLengthMm: 300 }
    expect(checkLayout(short, items(Array(60).fill(8))).files.length).toBeGreaterThan(1)
  })
})

async function files(p, list) {
  const layout = layoutRoll(p, list.map((x) => ({ key: x.vehicleId, size: x.size })))
  const out = await buildRollPdfFiles({ profile: p, layout, byKey: new Map(list.map((x) => [x.vehicleId, x])), title: 'P6 stickers test',
    face: async (x) => ({ jpeg: JPG, qrBox: faceGeometry(x.size).qrBox }), qr: () => qrSvgPath('https://example.test/q/abc', { margin: 2 }) })
  return { layout, out: await Promise.all(out.map(async (x) => ({ ...x, text: Buffer.from(x.bytes).toString('latin1'), doc: await PDFDocument.load(x.bytes) }))) }
}
const count = (t, re) => (t.match(re) || []).length

describe('PF-P the PDF for every cutter preset', () => {
  const list = items([...Array(14).fill(5), ...Array(4).fill(8), 10, 10])
  for (const cutter of CUTTERS) {
    it(`PF-P1..6 ${cutter}: the files, pages, cut colour, every sticker once, opaque, no fonts, opens again`, async () => {
      const p = applyCutter(office, cutter), preset = CUTTER_PRESETS[cutter]
      const { layout, out } = await files(p, list)
      const pages = layout.files.length, cut = preset.cutLine !== 'NONE'
      // PF-P1: one file, or one per page; with a separate cut file, a print + a cut file for each
      const parts = preset.separateCutFile && cut ? ['print', 'cut'] : ['all']
      expect(out.length).toBe((preset.pagePerFile && pages > 1 ? pages : 1) * parts.length)
      expect([...new Set(out.map((x) => x.part))]).toEqual(parts)
      for (const f of out) {
        // PF-P2: a valid PDF the shop software can open: loads again, not encrypted, every page the paper size
        expect(f.text.startsWith('%PDF-')).toBe(true)
        expect(f.text).not.toMatch(/\/Encrypt/)
        expect(f.doc.getTitle()).toMatch(/^P6 stickers test/)
        for (const pg of f.doc.getPages()) expect([Math.round(pg.getWidth() / MM), Math.round(pg.getHeight() / MM)]).toEqual([210, 297])
        // PF-P3: no fonts to miss at the shop (the Thai text is inside the face picture); no transparency (flatten)
        expect(f.text).not.toMatch(/\/Type \/Font\b/) // (pdf-lib leaves an empty /Font << >> in each page's resources)
        expect(f.text).not.toMatch(/\/SMask/)
        // PF-P4: the cut colour the cutter reads — a named spot (Separation), plain magenta, or none
        if (f.part === 'print' || !cut) expect(f.text).not.toMatch(/Separation/)
        else if (preset.cutLine === 'SPOT') expect(f.text).toContain(`/Separation /${preset.spotName} /DeviceCMYK`)
        // PF-P5: every sticker printed exactly once (one face picture each); a cut file prints nothing
        const faces = count(f.text, /\/Filter \/DCTDecode/g)
        if (f.part === 'cut') expect(faces).toBe(0)
        else expect(faces).toBe(f.doc.getPageCount() === pages ? list.length : layout.files[f.page - 1].cells.length)
      }
      // PF-P6: the stickers across all printed files = the stickers picked
      expect(out.filter((f) => f.part !== 'cut').reduce((a, f) => a + count(f.text, /\/Filter \/DCTDecode/g), 0)).toBe(list.length)
    })
  }
  it('PF-P7 the spot colour name typed by an admin is written as a valid PDF name (a space becomes #20)', async () => {
    const { out } = await files({ ...applyCutter(office, 'ROLAND'), spotName: 'Cut Contour' }, items([5]))
    expect(out[0].text).toContain('/Separation /Cut#20Contour /DeviceCMYK')
  })
  it('PF-P8 the roll profile: one file as long as its content, the full 120 cm width', async () => {
    const { layout, out } = await files(roll, items(Array(40).fill(8)))
    expect(out.length).toBe(1)
    const sizes = out[0].doc.getPages().map((pg) => [Math.round(pg.getWidth() / MM), Math.round(pg.getHeight() / MM)])
    expect(sizes).toEqual(layout.files.map((f) => [1200, f.lengthMm]))
  })
})
