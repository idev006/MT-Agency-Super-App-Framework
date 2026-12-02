import { describe, expect, it, vi } from 'vitest'
import { PROFILE_RANGES, SIZE_RANGE, STICKER_PRINT_DEFAULTS, profileProblems, stickerPrintPayload, toStickerPrint, upgradeProfile, withPaperSize, CUTTERS, CUTTER_PRESETS, applyCutter, PAPERS, PAPER_NAMES, CUSTOM_SHEET_RANGES } from '../src/domain/qr/sticker-print.js'
import { borderRing, cutOffset, cutRect, frameRect, layoutRoll, outsetOf, perRow, ptToMm } from '../src/domain/qr/roll-layout.js'
import { createCoreQrGovernanceRepository } from '../src/infrastructure/qr/core-qr-governance-repository.js'
import { qrSvgPath } from '../src/infrastructure/media/qr-image.js'

const base = STICKER_PRINT_DEFAULTS.profiles[0]

describe('VC-ADR-070 sticker print setting (mirror of the backend rule)', () => {
  it('SP-W-01 ranges and defaults equal the backend exactly; the backend accepts what the form sends', async () => {
    const be = await import('../../backend/core/src/lib/domain/policies/StickerPrintPolicy.js')
    expect(JSON.parse(JSON.stringify(STICKER_PRINT_DEFAULTS))).toEqual(JSON.parse(JSON.stringify(be.STICKER_PRINT_DEFAULTS)))
    expect(PROFILE_RANGES).toEqual(be.PROFILE_RANGES)
    expect(SIZE_RANGE).toEqual(be.SIZE_RANGE)
    const shop = { ...base, id: 'shop-2', name: 'ร้าน B', cutLine: 'SPOT', lineStyle: 'DASHED', corner: 'SQUARE', cornerRadiusMm: 0, pricePerSqm: 180,
      borderMm: 0.75, cutPosition: 'CENTER', frameCut: true }
    const payload = stickerPrintPayload({ sizes: [5, 8, 10], profiles: [base, shop], defaultProfileId: 'shop-2' })
    expect(be.parseStickerPrint(payload, [5, 8]).profiles[1]).toEqual(shop)
  })
  it('SP-W-02 the form checks each field; a server value it cannot read falls back to the defaults', () => {
    expect(profileProblems(base)).toEqual([])
    expect(profileProblems({ ...base, marginMm: 0.25, corner: 'SQUARE', name: '=x', pricePerSqm: -1 })).toEqual(['name', 'marginMm', 'pricePerSqm', 'corner'])
    expect(profileProblems({ ...base, frame: false, frameCut: true, borderHex: 'black', cutPosition: 'INNER' })).toEqual(['cutPosition', 'borderHex', 'frameCut'])
    expect(toStickerPrint(null)).toBe(STICKER_PRINT_DEFAULTS)
    expect(toStickerPrint({ sizes: [5], profiles: [{ ...base, rollWidthMm: 9 }], defaultProfileId: 'roll-120' })).toBe(STICKER_PRINT_DEFAULTS)
    expect(toStickerPrint({ sizes: [10, 5], profiles: [base], defaultProfileId: 'gone' })).toMatchObject({ sizes: [5, 10], defaultProfileId: 'roll-120' })
  })
  it('SP-W-08 a v1 profile (gapMm, from backend 0.9.91–0.9.93) reads as v2 without border or frame, exactly as the backend upgrades it', async () => {
    const be = await import('../../backend/core/src/lib/domain/policies/StickerPrintPolicy.js')
    const v1 = { id: 'roll-120', name: 'ม้วน 120 ซม.', rollWidthMm: 1200, maxLengthMm: 1000, gapMm: 3, bleedMm: 2, corner: 'ROUND', cornerRadiusMm: 3,
      cutLine: 'MAGENTA', spotName: 'CutContour', lineStyle: 'SOLID', lineWidthPt: 0.25, registrationMarks: false, pricePerSqm: null }
    expect(upgradeProfile(v1)).toEqual(be.upgradeProfile(v1))
    expect(toStickerPrint({ sizes: [5, 8], profiles: [v1], defaultProfileId: 'roll-120' }).profiles[0]).toMatchObject({ marginMm: 3, paddingMm: 0, bleedMm: 2, borderMm: 0, frame: false })
  })
  it('SP-W-09 profile v3 (VC-ADR-076): a v2 profile reads as a ROLL with the 5 mm edge (= backend); a sheet takes its paper size; the form keeps v3 on save', async () => {
    const be = await import('../../backend/core/src/lib/domain/policies/StickerPrintPolicy.js')
    const v2 = Object.fromEntries(Object.entries(base).filter(([k]) => !['media', 'paper', 'orientation', 'edgeMm'].includes(k)))
    expect(upgradeProfile(v2)).toEqual(be.upgradeProfile(v2))
    expect(upgradeProfile(v2)).toMatchObject({ media: 'ROLL', edgeMm: 5 })
    const office = STICKER_PRINT_DEFAULTS.profiles[1]
    expect(office).toMatchObject({ id: 'office-a4', media: 'SHEET', paper: 'A4', rollWidthMm: 210, maxLengthMm: 297, edgeMm: 8 })
    expect(profileProblems(office)).toEqual([]) // a sheet is narrower than any roll: its size is not range-checked
    expect(profileProblems({ ...base, media: 'PAPER', paper: 'B4', orientation: 'UP', edgeMm: 2 })).toEqual(['media', 'orientation', 'edgeMm'])
    expect(profileProblems({ ...office, paper: 'B4' })).toContain('paper')
    const a3 = { ...office, id: 'shop-a3', name: 'ร้าน A3', paper: 'A3', orientation: 'LANDSCAPE' }
    expect(withPaperSize(a3)).toMatchObject({ rollWidthMm: 420, maxLengthMm: 297 })
    const payload = stickerPrintPayload({ sizes: [5, 8, 10], profiles: [base, office, a3], defaultProfileId: 'office-a4' })
    expect(payload.profiles[2]).toMatchObject({ media: 'SHEET', paper: 'A3', orientation: 'LANDSCAPE', rollWidthMm: 420, maxLengthMm: 297 })
    expect(be.parseStickerPrint(payload, [5, 8]).profiles).toEqual(payload.profiles) // the server stores what the form sends
    expect(toStickerPrint({ sizes: [5, 8], profiles: [v2, a3], defaultProfileId: 'shop-a3' }).profiles.map((p) => [p.media, p.rollWidthMm])).toEqual([['ROLL', 1200], ['SHEET', 420]])
  })
})

describe('VC-ADR-076 cutter presets', () => {
  it('SP-W-10 the presets equal the backend; applying one fills its fields only; a 0.9.55 profile reads as GENERIC, opaque, one file', async () => {
    const be = await import('../../backend/core/src/lib/domain/policies/StickerPrintPolicy.js')
    expect(CUTTERS).toEqual(be.CUTTERS)
    expect(JSON.parse(JSON.stringify(CUTTER_PRESETS))).toEqual(JSON.parse(JSON.stringify(be.CUTTER_PRESETS)))
    const m = applyCutter({ ...base, marginMm: 4 }, 'MIMAKI')
    expect(m).toMatchObject({ cutter: 'MIMAKI', cutLine: 'SPOT', spotName: 'CutContour', pagePerFile: true, flatten: true, registrationMarks: false, marginMm: 4 })
    expect(profileProblems(m)).toEqual([])
    expect(applyCutter(base, 'NOPE').cutter).toBe('GENERIC')
    const old = Object.fromEntries(Object.entries(base).filter(([k]) => !['cutter', 'flatten', 'pagePerFile'].includes(k)))
    expect(upgradeProfile(old)).toEqual(be.upgradeProfile(old))
    expect(profileProblems({ ...base, cutter: 'HP', flatten: 'yes' })).toEqual(['cutter', 'flatten'])
  })
})

describe('VC-ADR-070 roll layout (profile v2: black border OUTSIDE the artwork = the die-cut guide, frame, padding, margin)', () => {
  it('SP-W-03 the 120 cm roll: frame box = artwork + 2 × (black border + padding + frame border); frames margin apart; rows, length, area, use, cost', () => {
    expect(perRow(base, 8)).toBe(13) // (1200 - 10 + 3) / (86.5 + 3)
    expect(perRow(base, 10)).toBe(10)
    expect(perRow(base, 5)).toBe(20)
    const items = Array.from({ length: 30 }, (_, i) => ({ key: `v${i}`, size: 8 }))
    const r = layoutRoll({ ...base, pricePerSqm: 200 }, items)
    expect(r.files).toHaveLength(1)
    expect(r.files[0].cells).toHaveLength(30)
    expect(r.files[0].lengthMm).toBe(276) // ceil(5 + 3 × 86.5 + 2 × 3 + 5) — 3 rows of frames
    expect(r.areaSqm).toBe(0.331)
    expect(r.usedPct).toBe(61) // 30 × 82 mm (artwork + black border) squared / area
    expect(r.cost).toBe(66.24)
    expect(r.files[0].cells[0]).toEqual({ key: 'v0', size: 8, x: 8.25, y: 8.25 }) // edge 5 + frame border 0.25 + padding 2 + black border 1
    expect(r.files[0].cells[13]).toEqual({ key: 'v13', size: 8, x: 8.25, y: 97.75 })
  })
  it('SP-W-04 a new file past the length per file; biggest size first, each size its own row; too big → unfit', () => {
    const p = { ...base, maxLengthMm: 200 }
    const items = [...Array.from({ length: 40 }, (_, i) => ({ key: `a${i}`, size: 8 })), { key: 'b', size: 10 }]
    const r = layoutRoll(p, items)
    expect(r.files.length).toBeGreaterThan(1)
    expect(r.files.every((f) => f.lengthMm <= 200)).toBe(true)
    expect(r.files[0].cells[0]).toMatchObject({ key: 'b', size: 10 })
    expect(layoutRoll({ ...base, rollWidthMm: 300 }, [{ key: 'x', size: 15 }, { key: 'y', size: 5 }]).unfit).toEqual([])
    expect(layoutRoll({ ...base, maxLengthMm: 200 }, [{ key: 'x', size: 15 }]).files[0].lengthMm).toBe(167)
    expect(layoutRoll({ ...base, rollWidthMm: 300, registrationMarks: true, maxLengthMm: 180 }, [{ key: 'x', size: 15 }]).unfit.map((x) => x.key)).toEqual(['x'])
  })
  it('SP-W-05 the black border lies outside the artwork; no cut path by default; an optional path runs on its outer edge or centre', () => {
    expect(outsetOf(base)).toBe(1)
    expect(borderRing(base)).toEqual({ offset: 0.5, width: 1 })
    expect(borderRing({ ...base, borderMm: 0 })).toBeNull()
    expect(cutOffset(base)).toBeNull() // owner: the shop cuts along the black border
    expect(cutRect(base, 8)).toBeNull()
    expect(cutOffset({ ...base, cutLine: 'MAGENTA' })).toBe(1)
    expect(cutOffset({ ...base, cutLine: 'SPOT', cutPosition: 'CENTER' })).toBe(0.5)
    expect(cutOffset({ ...base, cutLine: 'MAGENTA', borderMm: 0 })).toBe(0)
    expect(outsetOf({ ...base, borderMm: 0, bleedMm: 5 })).toBe(3.5) // padding 2 + margin 3 / 2
    expect(cutRect({ ...base, cutLine: 'MAGENTA' }, 8)).toEqual({ x: -1, y: -1, width: 82, height: 82, rx: 4 })
    // the frame: a CSS-like box — its stroke centred half its width inside the box, the radius its own setting
    expect(frameRect(base, 8)).toEqual({ x: -3.125, y: -3.125, width: 86.25, height: 86.25, rx: 4.875 })
    expect(frameRect({ ...base, frameRadiusMm: 0 }, 8).rx).toBe(0)
    expect(frameRect({ ...base, frame: false }, 8).width).toBe(86) // no frame: the white space only
    expect(cutRect({ ...base, cutLine: 'MAGENTA', corner: 'SQUARE', cornerRadiusMm: 0 }, 5).rx).toBe(0)
    expect(ptToMm(0.25)).toBeCloseTo(0.0882, 3)
  })
  it('SP-W-06 the QR as one vector path: quiet zone included, only dark modules drawn', () => {
    const { size, d } = qrSvgPath('https://example.test/q/abc', { margin: 2 })
    expect(size).toBeGreaterThan(20)
    expect(d.startsWith('M2 2h1v1h-1z')).toBe(true) // the finder pattern's corner
  })
})

describe('VC-ADR-070 qr.export carries the print setting', () => {
  it('SP-W-07 exportSheet maps items + stickerPrint; an older backend gives the defaults; exportCodes still returns the list', async () => {
    const data = { items: [{ vehicleId: 'v1', status: 'READY', token: 'a'.repeat(64) }], stickerPrint: { sizes: [8, 10], profiles: [base], defaultProfileId: 'roll-120' } }
    const callOperation = vi.fn().mockResolvedValue({ data })
    const repo = createCoreQrGovernanceRepository({ callOperation })
    const sheet = await repo.exportSheet(['v1'])
    expect(sheet.stickerPrint.sizes).toEqual([8, 10])
    expect(sheet.items[0].token).toBe('a'.repeat(64))
    callOperation.mockResolvedValue({ data: { items: data.items } })
    expect((await repo.exportSheet(['v1'])).stickerPrint).toBe(STICKER_PRINT_DEFAULTS)
    expect((await repo.exportCodes(['v1']))[0].vehicleId).toBe('v1')
  })
})

describe('VC-ADR-076 digital press papers', () => {
  it('SP-W-11 SRA3, 13 x 19 in and a custom sheet equal the backend; a custom sheet keeps its typed size within its own ranges', async () => {
    const be = await import('../../backend/core/src/lib/domain/policies/StickerPrintPolicy.js')
    expect(JSON.parse(JSON.stringify(PAPERS))).toEqual(JSON.parse(JSON.stringify(be.PAPERS)))
    expect(PAPER_NAMES).toEqual(be.PAPER_NAMES)
    expect(CUSTOM_SHEET_RANGES).toEqual(be.CUSTOM_SHEET_RANGES)
    const office = STICKER_PRINT_DEFAULTS.profiles[1]
    const long = { ...office, id: 'press-long', paper: 'CUSTOM', rollWidthMm: 330, maxLengthMm: 1300 }
    expect(profileProblems(long)).toEqual([])
    expect(withPaperSize(long)).toMatchObject({ rollWidthMm: 330, maxLengthMm: 1300 })
    expect(profileProblems({ ...long, rollWidthMm: 99 })).toEqual(['rollWidthMm'])
    expect(withPaperSize({ ...office, paper: 'SRA3PLUS' })).toMatchObject({ rollWidthMm: 330, maxLengthMm: 483 })
    const payload = stickerPrintPayload({ sizes: [5, 8, 10], profiles: [base, long], defaultProfileId: 'roll-120' })
    expect(be.parseStickerPrint(payload, [5, 8]).profiles[1]).toMatchObject({ paper: 'CUSTOM', rollWidthMm: 330, maxLengthMm: 1300, separateCutFile: false })
  })
})
