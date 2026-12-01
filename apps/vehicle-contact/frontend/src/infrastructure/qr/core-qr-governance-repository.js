import { stickerOf, toSticker } from '../../domain/reference/sticker-categories.js'
import { toStickerPrint } from '../../domain/qr/sticker-print.js'
function mapResult(response, tokenExpected) {
  const data = response?.data
  if (!data || typeof data.vehicleId !== 'string') throw Object.assign(new Error('Invalid QR response'), { code: 'INVALID_ENVELOPE' })
  if (tokenExpected && typeof data.token !== 'string') throw Object.assign(new Error('Invalid QR response'), { code: 'INVALID_ENVELOPE' })
  return { ...data, requestId: response.requestId || '' }
}
const why = ({ reason, note } = {}) => ({ reason, ...(String(note || '').trim() ? { note: String(note).trim() } : {}) })
const text = (value) => (typeof value === 'string' ? value : '')
const mapExportItems = (items) => items.map((x) => Object.freeze({
  vehicleId: text(x.vehicleId), status: text(x.status), plate: text(x.plate), province: text(x.province),
  vehicleType: text(x.vehicleType), brand: text(x.brand), model: text(x.model), color: text(x.color), stickerCategory: text(x.stickerCategory),
  sticker: toSticker(x.sticker) || stickerOf(text(x.stickerCategory)),
  qrId: text(x.qrId), issuedAt: text(x.issuedAt),
  token: x.status === 'READY' && /^[a-f0-9]{64}$/.test(text(x.token)) ? x.token : '',
}))

// VC-ADR-036 S3: every QR change carries a reason; history is read-only and never contains a token.
export function createCoreQrGovernanceRepository({ callOperation }) {
  // S5 / VC-ADR-032 B: the ACTIVE code of up to 100 vehicles (qr.manage), for display and printing; VC-ADR-070: with the
  // print-shop profiles and sizes (backend ≥0.9.92; the defaults before that — the printer may not read the settings page)
  async function exportSheet(vehicleIds) {
    const response = await callOperation('qr.export', { vehicleIds })
    const items = response?.data?.items
    if (!Array.isArray(items)) throw Object.assign(new Error('Invalid QR export'), { code: 'INVALID_ENVELOPE' })
    return { stickerPrint: toStickerPrint(response.data.stickerPrint), items: mapExportItems(items) }
  }
  return Object.freeze({
    issue: async (vehicleId, reason) => mapResult(await callOperation('qr.issue', { vehicleId, ...why(reason) }), true),
    revoke: async (vehicleId, reason) => mapResult(await callOperation('qr.revoke', { vehicleId, ...why(reason) }), false),
    replace: async (vehicleId, reason) => mapResult(await callOperation('qr.replace', { vehicleId, ...why(reason) }), true),
    exportCodes: async (vehicleIds) => (await exportSheet(vehicleIds)).items,
    exportSheet,
    // VC-ADR-042: the admin confirms the print → these vehicles leave the "ยังไม่พิมพ์" filter
    async markPrinted(vehicleIds) {
      const response = await callOperation('qr.markPrinted', { vehicleIds })
      const d = response?.data
      if (!d || !Number.isSafeInteger(d.marked)) throw Object.assign(new Error('Invalid mark printed'), { code: 'INVALID_ENVELOPE' })
      return { marked: d.marked, skipped: Array.isArray(d.skipped) ? d.skipped.map(String) : [], printedAt: text(d.printedAt) }
    },
    async history(vehicleId) {
      const response = await callOperation('qr.history', { vehicleId })
      const items = response?.data?.items
      if (!Array.isArray(items)) throw Object.assign(new Error('Invalid QR history'), { code: 'INVALID_ENVELOPE' })
      return items.map((x) => Object.freeze({
        qrId: text(x.qrId), status: text(x.status), issuedAt: text(x.issuedAt), issuedByName: text(x.issuedByName),
        reason: text(x.reason), note: text(x.note), replacesQrId: text(x.replacesQrId), revokedAt: text(x.revokedAt),
        revokedByName: text(x.revokedByName), revokeReason: text(x.revokeReason), revokeNote: text(x.revokeNote),
      }))
    },
  })
}
