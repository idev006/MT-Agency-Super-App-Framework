// UC-ADMIN-13 (VC-ADR-090): one user's activity, the PDF report and its check — like the core: newest first, a kinds
// filter, the report's SHA-256 remembered so verify answers match only for a file the mock issued.
import { createHash } from 'node:crypto'

const at = (m) => new Date(Date.UTC(2026, 11, 4, 6, 0) - m * 60000).toISOString()
const ROWS = Array.from({ length: 30 }, (_, i) => [
  { kind: 'LOOKUP', action: 'PLATE', result: i % 4 ? 'FOUND' : 'NOT_FOUND', plate: 'กข1234', province: '30', query: '', ip: '203.0.113.9' },
  { kind: 'LOGIN', action: 'LOGIN', result: i % 2 ? 'SUCCESS' : 'FAILED', plate: '', province: '', query: '', ip: '198.51.100.4' },
  { kind: 'CHANGE', action: 'ROLES_CHANGED', result: '', plate: '', province: '', query: '', ip: '' },
][i % 3]).map((r, i) => ({ ...r, eventId: `e${i}`, at: at(i * 7) }))
export const MOCK_REPORT_BYTES = Buffer.from('%PDF-1.3\n% mock activity report\n%%EOF\n')
export const MOCK_VEHICLE_REPORT_BYTES = Buffer.from('%PDF-1.3\n% mock vehicle access report\n%%EOF\n')
const TITLE = { '': 'รายงานการใช้งานระบบของผู้ใช้', LOOKUP: 'รายงานการค้นและเปิดดูข้อมูลรถของผู้ใช้', LOGIN: 'รายงานการเข้าสู่ระบบของผู้ใช้' }
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

export function activityHandlers({ page }) {
  const issued = new Map()
  return {
    'audit.userActivity': (p) => page(ROWS.filter((r) => !p.kinds || p.kinds.includes(r.kind)), p),
    'audit.userActivityReport': (p) => {
      if (p.from && p.to && p.from > p.to) return { error: 'INVALID_REQUEST' }
      const sha256 = sha(MOCK_REPORT_BYTES), reportId = 'UAR-20261204-0000e2e0', title = TITLE[(p.kinds || []).join()] || TITLE['']
      issued.set(sha256, { reportKind: 'USER', title, reportId, userId: p.userId, username: 'staff_03', from: p.from || '', to: p.to || '', reference: p.reference || '', rows: ROWS.length, pages: 2, issuedAt: at(0), issuedBy: 'u-admin' })
      return { reportId, title, userId: p.userId, username: 'staff_03', from: p.from || '', to: p.to || '', reference: p.reference || '', rows: ROWS.length, pages: 2,
        sha256, size: MOCK_REPORT_BYTES.length, fileName: reportId + '.pdf', contentType: 'application/pdf', pdfBase64: MOCK_REPORT_BYTES.toString('base64') }
    },
    'audit.vehicleAccessReport': (p) => {
      if (p.from && p.to && p.from > p.to) return { error: 'INVALID_REQUEST' }
      if (String(p.plate).replace(/\s/g, '') !== 'กข1234') return { error: 'VEHICLE_NOT_FOUND' }
      const sha256 = sha(MOCK_VEHICLE_REPORT_BYTES), reportId = 'VAR-20261204-0000e2e1', title = 'รายงานผู้ค้นและเปิดดูข้อมูลรถ'
      const base = { reportKind: 'VEHICLE', title, reportId, plate: 'กข1234', province: p.province, provinceName: 'นครราชสีมา', from: p.from || '', to: p.to || '', reference: p.reference || '', rows: 12, users: 3, pages: 2 }
      issued.set(sha256, { ...base, issuedAt: at(0), issuedBy: 'u-admin' })
      return { ...base, sha256, size: MOCK_VEHICLE_REPORT_BYTES.length, fileName: reportId + '.pdf', contentType: 'application/pdf', pdfBase64: MOCK_VEHICLE_REPORT_BYTES.toString('base64') }
    },
    'audit.verifyActivityReport': (p) => ({ sha256: p.sha256, match: issued.has(p.sha256), ...(issued.get(p.sha256) || {}) }),
  }
}
