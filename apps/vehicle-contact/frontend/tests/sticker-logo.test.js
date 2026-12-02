import { describe, expect, it } from 'vitest'
import { LOGO_ASPECT, logoOn } from '../src/domain/qr/sticker-logo.js'
import { DESIGN, backgroundFile, faceLayout, inkStyle, levelLine, plateLine } from '../src/domain/qr/sticker-design.js'
import { faceGeometry } from '../src/infrastructure/media/sticker-face-canvas.js'
import { STICKER_PRINT_DEFAULTS, stickerPrintPayload, toStickerPrint } from '../src/domain/qr/sticker-print.js'
import { DEFAULT_STICKER_CATEGORIES as STICKER_CATEGORIES } from '../src/domain/reference/sticker-categories.js'
import fs from 'node:fs'

const right = (r) => r.x + r.width, bottom = (r) => r.y + r.height
describe('VC-ADR-075 the sticker design (mock-up v5): picture background, Pridi, badge, QR 55 %', () => {
  it('DESIGN-01 every size is the same design scaled; the QR is 55 % of the width, centred, on its white tile', () => {
    for (const cm of [4, 5, 8, 10, 15]) {
      const g = faceLayout(cm), W = cm * 10
      expect(g.W).toBe(W)
      expect(g.qrBox.size).toBeCloseTo(0.55 * W, 9)
      expect(g.qrBox.x + g.qrBox.size / 2).toBeCloseTo(W / 2, 9)
      expect(g.qrBox.x).toBeGreaterThan(g.tile.x); expect(g.qrBox.y).toBeGreaterThan(g.tile.y)
      expect(g.qrBox.x + g.qrBox.size).toBeLessThan(right(g.tile)); expect(g.qrBox.y + g.qrBox.size).toBeLessThan(bottom(g.tile))
      expect(faceLayout(cm).plate.size / W).toBeCloseTo(faceLayout(5).plate.size / 50, 9) // proportional
    }
    expect(faceLayout(5).qrBox.size).toBeCloseTo(27.5, 9)
    expect(faceLayout(8).qrBox.size).toBeCloseTo(44, 9)
  })
  it('DESIGN-02 everything fits in the square, top to bottom: head → tile (QR + code) → band (plate → level)', () => {
    for (const cm of [5, 8, 10]) {
      const g = faceLayout(cm), W = g.W
      expect(g.head.cy + g.head.size / 2).toBeLessThan(g.tile.y)
      expect(g.code.cy + g.code.size / 2).toBeLessThanOrEqual(bottom(g.tile) + 1e-9)
      expect(g.band.y).toBeGreaterThan(bottom(g.tile) - 1e-9)
      expect(g.plate.cy - g.plate.size / 2).toBeGreaterThanOrEqual(g.band.y - 1e-9)
      expect(g.level.cy).toBeGreaterThan(g.plate.cy)
      expect(g.level.cy + g.level.size / 2).toBeLessThanOrEqual(bottom(g.band) + 1e-9)
      expect(bottom(g.band)).toBeLessThan(W)
      for (const t of [g.head, g.code, g.plate, g.level]) { expect(t.cx).toBe(W / 2); expect(t.maxWidth).toBeLessThanOrEqual(W) } // centred
    }
  })
  it('DESIGN-03 the badge: top left, 15 % of the width, beside the QR tile; the header text never runs under it', () => {
    for (const cm of [5, 8, 10]) {
      const g = faceLayout(cm)
      expect([g.logo.x, g.logo.y]).toEqual([DESIGN.pad * g.W, DESIGN.pad * g.W])
      expect(g.logo.height).toBeCloseTo(0.15 * g.W, 9)
      expect(g.logo.width).toBeCloseTo(g.logo.height * LOGO_ASPECT, 9)
      expect(right(g.logo)).toBeLessThan(g.tile.x) // in the margin left of the tile
      expect(right(g.logo)).toBeLessThan(g.head.cx - g.head.maxWidth / 2)
      expect(bottom(g.logo)).toBeLessThan(g.band.y) // above the plate band
    }
    expect(faceLayout(5).logo.height).toBeCloseTo(7.5, 9)
    const none = faceLayout(5, { logo: false })
    expect(none.logo).toBeNull()
    expect(none.head.maxWidth).toBeCloseTo(50 - 2 * DESIGN.pad * 50, 9) // the header may use the full width
    expect(none.qrBox).toEqual(faceLayout(5).qrBox) // the QR does not move
  })
  it('DESIGN-04 a picture for each of the six types, files present; a type an admin adds later is its plain colour', () => {
    for (const c of STICKER_CATEGORIES) {
      const file = backgroundFile(c.code)
      expect(file).toMatch(/^sticker-bg\/(red|blue|green|yellow|purple|pink)\.jpg$/)
      expect(fs.existsSync(new URL(`../public/${file}`, import.meta.url))).toBe(true)
    }
    expect(new Set(STICKER_CATEGORIES.map((c) => backgroundFile(c.code))).size).toBe(6)
    expect(backgroundFile('NEW_TYPE')).toBe('')
    for (const f of ['fonts/Pridi-SemiBold.ttf', 'fonts/Pridi-Bold.ttf', 'fonts/Pridi-OFL.txt']) expect(fs.existsSync(new URL(`../public/${f}`, import.meta.url))).toBe(true)
  })
  it('DESIGN-05 white text gets a shadow and a dark band; dark text a light band and no shadow; the two lines', () => {
    expect(inkStyle('#FFFFFF')).toEqual({ shadow: 'rgba(0,0,0,0.55)', band: 'rgba(0,0,0,0.25)' })
    expect(inkStyle('#111111')).toEqual({ shadow: '', band: 'rgba(255,255,255,0.35)' })
    expect(plateLine('กข 1234', 'พิษณุโลก')).toBe('กข 1234 พิษณุโลก')
    expect(plateLine('กข 1234', '')).toBe('กข 1234')
    // owner 2026-12-02 "หมวดอักษรและเลขทะเบียนต้องเว้นวรรค"
    expect(plateLine('ฑฆ3816', 'กำแพงเพชร')).toBe('ฑฆ 3816 กำแพงเพชร')
    expect(plateLine('1กก9999', 'กรุงเทพมหานคร')).toBe('1กก 9999 กรุงเทพมหานคร')
    expect(plateLine('สธ1001', '')).toBe('สธ 1001')
    expect(plateLine('  กข   1234 ', 'x')).toBe('กข 1234 x')
    expect(plateLine('AB1234', 'x')).toBe('AB1234 x') // not a Thai plate shape: as typed
    expect(levelLine('พ.ต.ต. – พ.ต.อ.')).toBe('ระดับ พ.ต.ต. – พ.ต.อ.')
    expect(faceGeometry(8)).toEqual(faceLayout(8)) // the PDF face uses the same geometry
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
