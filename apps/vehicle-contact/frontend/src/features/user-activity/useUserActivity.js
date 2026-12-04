// UC-ADMIN-13 PR 3 (VC-ADR-090): the "ประวัติการใช้งาน" tab of one account — a page of rows (kind filter, paging), the
// complete PDF report (which question + range in days or minutes + request letter → download) and the check of a report
// file (its SHA-256 only).
import { computed, ref, unref } from 'vue'
import { assertUserActivityRepository } from '../../application/audit/user-activity-port.js'
import { activityRowView, rangeEdge, rangeEdgeMs, reportFileName } from '../../domain/audit/user-activity.js'
import { createReportCheck, failureOf, rangeOf } from './report-check.js'

const AUTH_FAILURES = new Set(['UNAUTHENTICATED', 'SESSION_EXPIRED', 'SESSION_IDLE_EXPIRED'])
export const REPORT_ERROR_TEXT = Object.freeze({
  REPORT_TOO_LARGE: 'มีรายการมากเกิน 20,000 รายการในช่วงนี้ เลือกช่วงวันที่ให้สั้นลง',
  INVALID_REQUEST: 'ข้อมูลไม่ถูกต้อง ตรวจวันเวลา (เริ่มต้องไม่หลังสิ้นสุด ใส่เวลาต้องใส่วันด้วย) และเลขหนังสือไม่เกิน 200 ตัวอักษร',
  VEHICLE_NOT_FOUND: 'ไม่พบรถทะเบียนนี้ในระบบ (ตรวจทะเบียนและจังหวัด)',
  TIMEOUT: 'ระบบใช้เวลานานเกินไป ลองเลือกช่วงวันที่ให้สั้นลง',
  FORBIDDEN: 'บัญชีนี้ไม่มีสิทธิ์ดูประวัติการใช้งาน',
})

export function useUserActivity({ repository, permissions }) {
  const source = assertUserActivityRepository(repository)
  const canRead = computed(() => (Array.isArray(unref(permissions)) ? unref(permissions) : []).includes('audit.read'))
  const user = ref(null)
  const phase = ref('idle'), rows = ref([]), pagination = ref(null), failure = ref(null)
  const kind = ref(''), page = ref(1), pageSize = ref(25)
  const report = ref({ phase: 'idle', result: null, failure: null })
  const { check, checkFile, resetCheck } = createReportCheck(source)

  async function load() {
    failure.value = null
    if (!canRead.value) { phase.value = 'forbidden'; return false }
    if (!user.value) return false
    phase.value = 'loading'
    try {
      const r = await source.list({ userId: user.value.userId, kinds: kind.value ? [kind.value] : [], page: page.value, pageSize: pageSize.value })
      rows.value = r.rows.map(activityRowView); pagination.value = r.pagination
      phase.value = r.rows.length ? 'success' : 'empty'
      return true
    } catch (error) {
      failure.value = failureOf(error)
      phase.value = failure.value.code === 'FORBIDDEN' ? 'forbidden' : AUTH_FAILURES.has(failure.value.code) ? 'unauthenticated' : 'error'
      return false
    }
  }
  function open(account) {
    user.value = account; kind.value = ''; page.value = 1; rows.value = []; pagination.value = null; phase.value = 'idle'
    report.value = { phase: 'idle', result: null, failure: null }; resetCheck()
    return load()
  }
  const setKind = (value) => { kind.value = value; page.value = 1; return load() }
  const changePage = (value) => { page.value = value; return load() }
  const changePageSize = (value) => { pageSize.value = value; page.value = 1; return load() }

  // {kind, from, fromTime, to, toTime, reference} → the core makes the PDF → the browser downloads it
  async function makeReport({ kind = '', from = '', fromTime = '', to = '', toTime = '', reference = '' }) {
    const range = rangeOf({ from, fromTime, to, toTime }, rangeEdge, rangeEdgeMs)
    if (!range) { report.value = { phase: 'error', result: null, failure: { code: 'INVALID_REQUEST', requestId: '' } }; return false }
    report.value = { phase: 'working', result: null, failure: null }
    try {
      const r = await source.report({ userId: user.value.userId, kinds: kind ? [kind] : [], from: range.from, to: range.to, reference: reference.trim() })
      source.savePdf(r.pdfBase64, reportFileName(r.username || user.value.username, range.from, range.to, kind))
      report.value = { phase: 'done', result: { reportId: r.reportId, title: r.title, rows: r.rows, pages: r.pages, sha256: r.sha256 }, failure: null }
      return true
    } catch (error) {
      report.value = { phase: 'error', result: null, failure: failureOf(error) }; return false
    }
  }

  return { canRead, user, phase, rows, pagination, failure, kind, page, pageSize, report, check, open, load, setKind, changePage, changePageSize, makeReport, checkFile }
}
