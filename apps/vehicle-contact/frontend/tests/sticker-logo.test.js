import { describe, expect, it } from 'vitest'
import { LOGO_ASPECT, logoGeometry, logoOn, needsHalo } from '../src/domain/qr/sticker-logo.js'
import { faceGeometry } from '../src/infrastructure/media/sticker-face-canvas.js'
import { STICKER_PRINT_DEFAULTS, stickerPrintPayload, toStickerPrint } from '../src/domain/qr/sticker-print.js'

describe('the badge on the sticker (owner 2026-12-02, design A)', () => {
  it('LOGO-01 the badge fills the head height at the top left; the text column is what it leaves; the QR box is untouched', () => {
    for (const cm of [5, 8, 10]) {
      const L = logoGeometry(cm), g = faceGeometry(cm)
      expect(L.height).toBeCloseTo(0.98 * g.headH, 6)
      expect(L.width).toBeCloseTo(L.height * LOGO_ASPECT, 6)
      expect([L.x, L.y]).toEqual([g.pad, g.pad])
      expect(L.x + L.width).toBeLessThan(L.textCentre - L.textWidth / 2 + 1e-9) // the text never runs under the badge
      expect(L.textCentre + L.textWidth / 2).toBeCloseTo(g.S - g.pad, 6)
      expect(L.y + L.height).toBeLessThanOrEqual(g.tileY) // above the white QR tile
      expect(g.qrBox.size).toBeCloseTo(44 * cm / 8, 9) // the QR keeps its size
    }
    expect(logoGeometry(8).height).toBeCloseTo(14.77, 2)
    expect(logoGeometry(5).height).toBeCloseTo(9.23, 2)
  })
  it('LOGO-02 a white halo on dark colours (white ink) only', () => {
    expect(needsHalo('#FFFFFF')).toBe(true)
    expect(needsHalo('#111111')).toBe(false)
    expect(needsHalo('')).toBe(false)
  })
  it('LOGO-03 the setting: HEADER by default (also from an older backend); NONE kept; the payload carries it', () => {
    expect(STICKER_PRINT_DEFAULTS.logo).toBe('HEADER')
    const fromOld = toStickerPrint({ sizes: [5, 8], profiles: STICKER_PRINT_DEFAULTS.profiles, defaultProfileId: 'roll-120' })
    expect(fromOld.logo).toBe('HEADER')
    expect(logoOn(fromOld)).toBe(true)
    const off = toStickerPrint({ ...fromOld, logo: 'NONE' })
    expect(off.logo).toBe('NONE'); expect(logoOn(off)).toBe(false)
    expect(toStickerPrint({ ...fromOld, logo: 'SIDEWAYS' }).logo).toBe('HEADER')
    expect(stickerPrintPayload(off).logo).toBe('NONE')
  })
})
