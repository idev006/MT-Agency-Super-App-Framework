// UC-ADMIN-13 PR 3 (VC-ADR-090): how one user's activity rows read on screen — the SAME Thai words as the PDF report
// (the core's ActivityLabels, imported like PlateQuery), so the screen and the file never disagree.
import { KIND_LABEL, actionLabel, ipText, isRangeEdge, rangeEdgeMs, resultLabel, thaiDateTime } from '../../../../backend/core/src/lib/domain/policies/ActivityLabels.js'
import { provinceLabel } from '../reference/provinces.js'

export { thaiDateTime, isRangeEdge, rangeEdgeMs }

export const ACTIVITY_KIND_OPTIONS = Object.freeze([
  { value: '', label: 'ทุกกิจกรรม' },
  { value: 'LOOKUP', label: KIND_LABEL.LOOKUP },
  { value: 'CHANGE', label: KIND_LABEL.CHANGE },
  { value: 'LOGIN', label: KIND_LABEL.LOGIN },
])

// what a user report answers (owner 2026-12-04): everything / what this user looked up / when this user signed in / changes
export const REPORT_KIND_OPTIONS = Object.freeze([
  { value: '', label: 'ทุกกิจกรรมของผู้ใช้', file: 'รายงานการใช้งาน' },
  { value: 'LOOKUP', label: 'คนนี้ค้น / เปิดดูรถอะไรบ้าง', file: 'รายงานการค้นรถ' },
  { value: 'LOGIN', label: 'คนนี้เข้าสู่ระบบเมื่อใดบ้าง', file: 'รายงานการเข้าสู่ระบบ' },
  { value: 'CHANGE', label: 'คนนี้แก้ไข / อนุมัติอะไรบ้าง', file: 'รายงานการแก้ไข' },
])

// a partial search is stored as "series|number|province" (VC-ADR-087)
function searchedText(query) {
  const [series = '', number = '', province = ''] = String(query || '').split('|')
  return [series, number, provinceLabel(province) || province].filter(Boolean).join(' ')
}

export function activityRowView(row) {
  const target = row.query ? `“${searchedText(row.query)}”` : [row.plate, provinceLabel(row.province) || row.province].filter(Boolean).join(' ')
  return {
    key: `${row.kind}:${row.eventId}`,
    at: thaiDateTime(row.at),
    kind: KIND_LABEL[row.kind] || row.kind,
    action: actionLabel(row),
    target: target || '—',
    result: resultLabel(row.result) || '—',
    ip: ipText(row.ip) || '—', // whole, with IPv4 / IPv6 (owner 2026-12-04)
  }
}

export const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
// a day + an optional time (HH:mm) → the core's range edge 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm'; '' when no day
export const rangeEdge = (day, time) => (day ? (time ? `${day}T${time}` : day) : '')

const safe = (s) => String(s || '').replace(/[\\/:*?"<>|\s]+/g, '-')
const rangePart = (from, to) => (from || to ? `${safe(from) || 'แรกสุด'}_ถึง_${safe(to) || 'ปัจจุบัน'}` : 'ทั้งหมด')
// รายงานการใช้งาน_<username>_<from>_ถึง_<to>.pdf (no characters a file system refuses); the kind names the question
export function reportFileName(username, from, to, kind = '') {
  const head = REPORT_KIND_OPTIONS.find((o) => o.value === kind)?.file || REPORT_KIND_OPTIONS[0].file
  return `${head}_${safe(username) || 'ผู้ใช้'}_${rangePart(from, to)}.pdf`
}
// รายงานผู้เปิดดูรถ_<plate>_<province>_<from>_ถึง_<to>.pdf
export function vehicleReportFileName(plate, province, from, to) {
  return `รายงานผู้เปิดดูรถ_${safe(plate) || 'รถ'}${province ? `_${safe(province)}` : ''}_${rangePart(from, to)}.pdf`
}
