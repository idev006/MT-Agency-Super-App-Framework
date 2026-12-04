// UC-ADMIN-13 (VC-ADR-090): audit.userActivity (a page of one user's rows), audit.userActivityReport (the PDF, its SHA-256
// recorded by the core), audit.vehicleAccessReport (who opened one vehicle, 0.9.133) and audit.verifyActivityReport (only
// the hash of a file is sent; the file never leaves the browser).
import { callPaginatedOperation, mapPaginatedData } from '../api/pagination-contract.js'

// the core reads every row of the range and draws the PDF (≈ 6 s for 20,000 rows); allow up to the Cloud Run limit
export const REPORT_TIMEOUT_MS = 58_000
const text = (v) => (typeof v === 'string' ? v : '')
const invalid = (what) => Object.assign(new Error(`Invalid ${what} response`), { code: 'INVALID_ENVELOPE' })
// a report the core issued: the PDF + the SHA-256 it recorded
function issued(response) {
  const d = response.data
  if (!d || typeof d.pdfBase64 !== 'string' || !/^[0-9a-f]{64}$/.test(d.sha256 || '')) throw invalid('report')
  return { reportId: text(d.reportId), title: text(d.title), username: text(d.username), plate: text(d.plate), provinceName: text(d.provinceName),
    rows: Number(d.rows) || 0, users: Number(d.users) || 0, pages: Number(d.pages) || 0, sha256: d.sha256, pdfBase64: d.pdfBase64, requestId: response.requestId }
}

function mapRow(row) {
  return { kind: text(row.kind), eventId: text(row.eventId), at: text(row.at), action: text(row.action), result: text(row.result),
    plate: text(row.plate), province: text(row.province), query: text(row.query), ip: text(row.ip) }
}

export function createCoreUserActivityRepository({ callOperation, subtle = globalThis.crypto?.subtle, doc = globalThis.document }) {
  return Object.freeze({
    hashFile: (file) => sha256OfFile(file, subtle), // the browser side of the file check
    savePdf: (base64, fileName) => downloadPdf(base64, fileName, doc),
    async list({ userId, kinds, page = 1, pageSize = 25 }) {
      const response = await callPaginatedOperation({ callOperation, operation: 'audit.userActivity', payload: { userId, ...(kinds?.length ? { kinds } : {}) }, page, pageSize })
      const result = mapPaginatedData(response.data, mapRow)
      return { rows: result.items, pagination: result.pagination, requestId: response.requestId }
    },
    async report({ userId, kinds, from, to, reference }) {
      const response = await callOperation('audit.userActivityReport', { userId, ...(kinds?.length ? { kinds } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}),
        ...(reference ? { reference } : {}) }, { timeoutMs: REPORT_TIMEOUT_MS })
      return issued(response)
    },
    async vehicleReport({ plate, province, from, to, reference }) {
      const response = await callOperation('audit.vehicleAccessReport', { plate, province, ...(from ? { from } : {}), ...(to ? { to } : {}),
        ...(reference ? { reference } : {}) }, { timeoutMs: REPORT_TIMEOUT_MS })
      return issued(response)
    },
    async verify(sha256) {
      const response = await callOperation('audit.verifyActivityReport', { sha256 })
      const d = response.data
      if (!d || typeof d.match !== 'boolean') throw invalid('verify')
      return { match: d.match, reportKind: text(d.reportKind), reportId: text(d.reportId), title: text(d.title), username: text(d.username),
        plate: text(d.plate), province: text(d.province), from: text(d.from), to: text(d.to),
        reference: text(d.reference), rows: Number(d.rows) || 0, pages: Number(d.pages) || 0, issuedAt: text(d.issuedAt) }
    },
  })
}

// SHA-256 (hex) of a file the user picked — computed in the browser
export async function sha256OfFile(file, subtle = globalThis.crypto?.subtle) {
  const digest = await subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// hand the PDF to the browser as a download
export function downloadPdf(base64, fileName, doc = globalThis.document) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  const a = doc.createElement('a')
  a.href = url; a.download = fileName; doc.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
