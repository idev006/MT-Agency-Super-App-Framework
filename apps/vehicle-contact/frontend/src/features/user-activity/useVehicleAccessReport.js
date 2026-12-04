// UC-ADMIN-13 (VC-ADR-090, owner 2026-12-04 "ใครเปิดดูรถคันนี้"): who looked up / opened ONE vehicle (plate + province) in a
// range of days or minutes → the core makes the signed-off PDF → the browser downloads it; plus the check of a report file.
import { computed, ref, unref } from 'vue'
import { assertUserActivityRepository } from '../../application/audit/user-activity-port.js'
import { rangeEdge, rangeEdgeMs, vehicleReportFileName } from '../../domain/audit/user-activity.js'
import { createReportCheck, failureOf, rangeOf } from './report-check.js'

export function useVehicleAccessReport({ repository, permissions }) {
  const source = assertUserActivityRepository(repository)
  const canRead = computed(() => (Array.isArray(unref(permissions)) ? unref(permissions) : []).includes('audit.read'))
  const report = ref({ phase: 'idle', result: null, failure: null })
  const { check, checkFile } = createReportCheck(source)
  const fail = (code) => { report.value = { phase: 'error', result: null, failure: { code, requestId: '' } }; return false }

  async function makeReport({ plate = '', province = '', from = '', fromTime = '', to = '', toTime = '', reference = '' }) {
    const range = rangeOf({ from, fromTime, to, toTime }, rangeEdge, rangeEdgeMs)
    if (!range || !plate.trim() || !province) return fail('INVALID_REQUEST')
    report.value = { phase: 'working', result: null, failure: null }
    try {
      const r = await source.vehicleReport({ plate: plate.trim(), province, from: range.from, to: range.to, reference: reference.trim() })
      source.savePdf(r.pdfBase64, vehicleReportFileName(r.plate || plate.trim(), r.provinceName || province, range.from, range.to))
      report.value = { phase: 'done', result: { reportId: r.reportId, title: r.title, rows: r.rows, users: r.users, pages: r.pages, sha256: r.sha256 }, failure: null }
      return true
    } catch (error) {
      report.value = { phase: 'error', result: null, failure: failureOf(error) }; return false
    }
  }
  return { canRead, report, check, makeReport, checkFile }
}
