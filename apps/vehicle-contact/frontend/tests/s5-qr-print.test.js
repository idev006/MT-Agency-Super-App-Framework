// S5 (owner 2026-11-25): "admin ควรเห็น QR ของ รถแต่ละคันได้อย่างสะดวก" + "หน้าที่ผู้ใช้สามารถสั่ง export qr ของรถที่เลือกได้
// เพื่อนำไปให้โรงพิมพ์ จัดพิมพ์". VC-ADR-032: QR = link <app>#/q/<code>; plate printed beside the QR.
import { describe, expect, it, vi } from 'vitest'
import { ssrApp } from './support/ssr-app.js'
import { readFileSync } from 'node:fs'
import { renderToString } from 'vue/server-renderer'
import { codeFromScan, stickerShortCode, vehicleQrLink } from '../src/domain/qr/vehicle-qr-link.js'
import { safeRedirect } from '../src/application/auth/safe-redirect.js'
import { createCoreQrGovernanceRepository } from '../src/infrastructure/qr/core-qr-governance-repository.js'
import QrRollSheet from '../src/features/qr-governance/components/QrRollSheet.vue'
import { STICKER_PRINT_DEFAULTS } from '../src/domain/qr/sticker-print.js'
import { stickerOf } from '../src/domain/reference/sticker-categories.js'
import { useQrScanner } from '../src/features/qr-scanner/useQrScanner.js'

const CODE = 'ab'.repeat(32)
const here = { origin: 'https://idev006.github.io', pathname: '/MT-Agency-Super-App-Framework/apps/vehicle-contact/frontend/' }
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('S5 QR link, export and print', () => {
  it('the QR is a link to THIS app with the code in the hash; only that link or the bare code is accepted', () => {
    const link = vehicleQrLink(CODE, here)
    expect(link).toBe(`${here.origin}${here.pathname}#/q/${CODE}`)
    expect(codeFromScan(link, here)).toBe(CODE)
    expect(codeFromScan(CODE.toUpperCase(), here)).toBe(CODE)
    expect(codeFromScan(`https://evil.example/#/q/${CODE}`, here)).toBe('')
    expect(codeFromScan(`${here.origin}${here.pathname}#/q/${CODE}x`, here)).toBe('')
    expect(codeFromScan('https://x/#/register?c=' + CODE, here)).toBe('')
    expect(stickerShortCode('a1b2c3d4e5f6')).toBe('A1B2C3D4')
  })

  it('sign-in returns only to an in-app page (a scanned sticker survives the sign-in)', () => {
    expect(safeRedirect(`/app/vehicles/qr?t=${CODE}`)).toBe(`/app/vehicles/qr?t=${CODE}`)
    for (const bad of ['https://evil.example', '//evil.example', '/signin', 'javascript:alert(1)', '/app/../x', undefined]) expect(safeRedirect(bad)).toBe('')
    expect(read('../src/router/index.js')).toContain("{ path: '/q/:code', name: 'qr-link'")
  })

  it('the repository maps qr.export and keeps a code only for READY items', async () => {
    const callOperation = vi.fn().mockResolvedValue({ data: { items: [
      { vehicleId: 'v1', status: 'READY', plate: 'กข1', province: '65', qrId: 'q1', token: CODE },
      { vehicleId: 'v2', status: 'REISSUE_NEEDED', plate: 'กข2', token: CODE },
    ] } })
    const items = await createCoreQrGovernanceRepository({ callOperation }).exportCodes(['v1', 'v2'])
    expect(callOperation).toHaveBeenCalledWith('qr.export', { vehicleIds: ['v1', 'v2'] })
    expect(items[0].token).toBe(CODE)
    expect(items[1].token).toBe('')
  })

  // VC-ADR-076: one layout for every printer — the preview is QrRollSheet (the A4 browser-print sheet is gone)
  const office = STICKER_PRINT_DEFAULTS.profiles.find((p) => p.id === 'office-a4')
  const sheet = (items, profile = office) => renderToString(ssrApp(QrRollSheet, { items: items.map((x) => ({ ...x, sticker: stickerOf(x.stickerCategory), size: x.size || stickerOf(x.stickerCategory).size })), profile }))
  it('a sticker shows the QR, the plate, province, unit mark and short code', async () => {
    const html = await sheet([{ vehicleId: 'v1', plate: 'กข1234', province: '65', qrId: 'a1b2c3d4ffff', token: CODE, stickerCategory: 'NCO' }])
    expect(html).toContain('data:image/gif;base64,')
    expect(html).toContain('กข 1234') // owner 2026-12-02: letters, space, number
    expect(html).toContain('ตำรวจภูธรภาค 6')
    expect(html).toContain('A1B2C3D4')
  })

  it('owner 2026-11-26: colour + size by category at the real size; the colour under the artwork; a white tile behind the QR; the 1 mm black border', async () => {
    const html = await sheet([
      { vehicleId: 'r', plate: 'ก1', province: '30', qrId: 'q1', token: CODE, stickerCategory: 'GENERAL_OFFICER' },
      { vehicleId: 'y', plate: 'ก2', province: '30', qrId: 'q2', token: CODE, stickerCategory: 'NCO', size: 5 },
    ])
    expect(html).toMatch(/data-sticker="r" data-size="8"/)
    expect(html).toMatch(/data-sticker="y" data-size="5"/)
    expect(html).toContain('width:80mm;height:80mm;')
    expect(html).toContain('width:50mm;height:50mm;')
    expect(html).toContain('fill="#d71920"') // the colour layer under the artwork
    expect(html).toContain('color:#111111') // yellow → dark text
    expect(html).toContain('พล.ต.ต. ขึ้นไป')
    expect(html).toMatch(/data-border[^>]*|stroke="#000000"/)
    expect(read('../src/features/qr-governance/components/StickerFace.vue')).toMatch(/\.sticker-face__tile \{[^}]*background: #fff/) // quiet zone for the scanner
  })

  it('the sticker categories mirror the backend policy exactly', async () => {
    const { STICKER_CATEGORIES: fe } = await import('../src/domain/reference/sticker-categories.js')
    const { STICKER_CATEGORIES: be } = await import('../../backend/core/src/lib/domain/policies/StickerCategoryPolicy.js')
    expect(JSON.parse(JSON.stringify(fe))).toEqual(JSON.parse(JSON.stringify(be)))
  })

  it('the in-app scanner accepts the sticker link of this app', async () => {
    globalThis.location = { ...here, href: here.origin + here.pathname }
    const scanner = { start: vi.fn(), stop: vi.fn().mockResolvedValue(), scanFile: vi.fn() }
    let decode
    scanner.start.mockImplementation(async ({ onDecode }) => { decode = onDecode; return { devices: [] } })
    const onDecoded = vi.fn()
    const work = useQrScanner({ scanner, elementId: 'r', onDecoded })
    await work.start()
    await decode(vehicleQrLink(CODE, here))
    expect(onDecoded).toHaveBeenCalledWith(CODE)
    delete globalThis.location
  })

  it('the print page: pick vehicles (max 100), export, pick where to print → the app PDF (VC-ADR-076: no browser print); QR card in the vehicle detail', () => {
    // VC-ADR-077: the page wires the picker (step 1) and the sheet panel (steps 2-4)
    const page = ['../src/pages/QrPrintPage.vue', '../src/features/qr-governance/components/QrPrintPicker.vue', '../src/features/qr-governance/components/QrPrintSheetPanel.vue'].map(read).join('\n')
    expect(page).toContain('qrRepository.exportCodes(')
    expect(page).toContain('const MAX = 100')
    expect(page).toContain('<QrRollSheet')
    expect(page).not.toContain('<QrStickerSheet')
    expect(page).not.toContain('globalThis.print')
    expect(page).toContain('data-print-100') // "print at 100 %" note
    expect(page).toContain('rollPdf.build(')
    expect(read('../src/router/index.js')).toMatch(/name: 'qr-print'.*requiredPermissions: \['qr\.manage', 'vehicle\.list'\]/)
    const tabs = read('../src/features/vehicle-search/components/VehicleDetailTabs.vue')
    expect(tabs).toContain('QR ปัจจุบัน')
    expect(tabs).toContain("name: 'qr-print', query: { vehicle: vehicle.vehicleId }")
  })
})
