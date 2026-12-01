import { describe, expect, it, vi } from 'vitest'
import { PROFILE_RANGES, SIZE_RANGE, STICKER_PRINT_DEFAULTS, profileProblems, stickerPrintPayload, toStickerPrint } from '../src/domain/qr/sticker-print.js'
import { cutRect, effectiveBleed, layoutRoll, perRow, ptToMm } from '../src/domain/qr/roll-layout.js'
import { createCoreQrGovernanceRepository } from '../src/infrastructure/qr/core-qr-governance-repository.js'
import { qrSvgPath } from '../src/infrastructure/media/qr-image.js'

const base = STICKER_PRINT_DEFAULTS.profiles[0]

describe('VC-ADR-070 sticker print setting (mirror of the backend rule)', () => {
  it('SP-W-01 ranges and defaults equal the backend exactly; the backend accepts what the form sends', async () => {
    const be = await import('../../backend/core/src/lib/domain/policies/StickerPrintPolicy.js')
    expect(JSON.parse(JSON.stringify(STICKER_PRINT_DEFAULTS))).toEqual(JSON.parse(JSON.stringify(be.STICKER_PRINT_DEFAULTS)))
    expect(PROFILE_RANGES).toEqual(be.PROFILE_RANGES)
    expect(SIZE_RANGE).toEqual(be.SIZE_RANGE)
    const shop = { ...base, id: 'shop-2', name: 'ร้าน B', cutLine: 'SPOT', lineStyle: 'DASHED', corner: 'SQUARE', cornerRadiusMm: 0, pricePerSqm: 180 }
    const payload = stickerPrintPayload({ sizes: [5, 8, 10], profiles: [base, shop], defaultProfileId: 'shop-2' })
    expect(be.parseStickerPrint(payload, [5, 8]).profiles[1]).toEqual(shop)
  })
  it('SP-W-02 the form checks each field; a server value it cannot read falls back to the defaults', () => {
    expect(profileProblems(base)).toEqual([])
    expect(profileProblems({ ...base, gapMm: 0.5, corner: 'SQUARE', name: '=x', pricePerSqm: -1 })).toEqual(['name', 'gapMm', 'pricePerSqm', 'corner'])
    expect(toStickerPrint(null)).toBe(STICKER_PRINT_DEFAULTS)
    expect(toStickerPrint({ sizes: [5], profiles: [{ ...base, rollWidthMm: 9 }], defaultProfileId: 'roll-120' })).toBe(STICKER_PRINT_DEFAULTS)
    expect(toStickerPrint({ sizes: [10, 5], profiles: [base], defaultProfileId: 'gone' })).toMatchObject({ sizes: [5, 10], defaultProfileId: 'roll-120' })
  })
})

describe('VC-ADR-070 roll layout', () => {
  it('SP-W-03 the 120 cm roll: 8 cm stickers per row, rows, length, area, use, cost', () => {
    expect(perRow(base, 8)).toBe(14) // (1200 - 10 + 3) / 83
    expect(perRow(base, 10)).toBe(11)
    const items = Array.from({ length: 30 }, (_, i) => ({ key: `v${i}`, size: 8 }))
    const r = layoutRoll({ ...base, pricePerSqm: 200 }, items)
    expect(r.files).toHaveLength(1)
    expect(r.files[0].cells).toHaveLength(30)
    expect(r.files[0].lengthMm).toBe(5 + 3 * 80 + 2 * 3 + 5) // 3 rows
    expect(r.areaSqm).toBe(0.307)
    expect(r.usedPct).toBe(62) // 30 × 0.0064 / 0.3072
    expect(r.cost).toBe(61.44)
    expect(r.files[0].cells[14]).toEqual({ key: 'v14', size: 8, x: 5, y: 88 })
  })
  it('SP-W-04 a new file past the length per file; biggest size first, each size its own row; too big → unfit', () => {
    const p = { ...base, maxLengthMm: 200 }
    const items = [...Array.from({ length: 40 }, (_, i) => ({ key: `a${i}`, size: 8 })), { key: 'b', size: 10 }]
    const r = layoutRoll(p, items)
    expect(r.files.length).toBeGreaterThan(1)
    expect(r.files.every((f) => f.lengthMm <= 200)).toBe(true)
    expect(r.files[0].cells[0]).toMatchObject({ key: 'b', size: 10 })
    expect(layoutRoll({ ...base, rollWidthMm: 300 }, [{ key: 'x', size: 15 }, { key: 'y', size: 5 }]).unfit.map((x) => x.key)).toEqual([])
    expect(layoutRoll({ ...base, maxLengthMm: 200 }, [{ key: 'x', size: 15 }]).files[0].lengthMm).toBe(160)
    expect(layoutRoll({ ...base, rollWidthMm: 300, registrationMarks: true, maxLengthMm: 180 }, [{ key: 'x', size: 15 }]).unfit.map((x) => x.key)).toEqual(['x'])
  })
  it('SP-W-05 bleed never reaches the next cut line; cut path radius and line width', () => {
    expect(effectiveBleed({ ...base, bleedMm: 5, gapMm: 3 })).toBe(1.5)
    expect(cutRect(base, 8)).toEqual({ width: 80, height: 80, rx: 3 })
    expect(cutRect({ ...base, corner: 'SQUARE', cornerRadiusMm: 0 }, 5).rx).toBe(0)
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
