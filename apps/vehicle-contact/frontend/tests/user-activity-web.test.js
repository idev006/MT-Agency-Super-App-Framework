// UC-ADMIN-13 PR 3 (VC-ADR-090): the "ประวัติการใช้งาน" tab — rows in the PDF's own Thai words, the report request and
// download, the file check that sends only a hash, and audit.read only.
import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { ref } from 'vue'
import { activityRowView, rangeEdge, rangeEdgeMs, reportFileName, vehicleReportFileName } from '../src/domain/audit/user-activity.js'
import { createCoreUserActivityRepository, REPORT_TIMEOUT_MS, sha256OfFile } from '../src/infrastructure/audit/core-user-activity-repository.js'
import { useUserActivity } from '../src/features/user-activity/useUserActivity.js'
import { useVehicleAccessReport } from '../src/features/user-activity/useVehicleAccessReport.js'
import { rangeOf } from '../src/features/user-activity/report-check.js'

const page = (items) => ({ items, total: items.length, page: 1, pageSize: 25, totalPages: items.length ? 1 : 0 })
const rows = [
  { kind: 'LOOKUP', eventId: 'a1', at: '2026-12-04T13:00:00.000Z', action: 'PLATE', result: 'FOUND', plate: 'กท1234', province: '10', query: '', ip: '203.0.113.5' },
  { kind: 'LOOKUP', eventId: 'a2', at: '2026-12-04T12:00:00.000Z', action: 'SEARCH', result: 'MATCHES_3', plate: '', province: '', query: 'กท|12|30', ip: '' },
  { kind: 'CHANGE', eventId: 'a3', at: '2026-12-04T11:00:00.000Z', action: 'ORG_DISABLED', result: '', plate: '', province: '', query: '', ip: '' },
  { kind: 'LOGIN', eventId: 'a4', at: '2026-12-04T10:00:00.000Z', action: 'LOGIN', result: 'FAILED', plate: '', province: '', query: '', ip: '198.51.100.7' },
]
const SHA = 'ab'.repeat(32)

function fakeRepo(over = {}) {
  return { list: vi.fn(async () => ({ rows, pagination: page(rows).total ? { total: 4, page: 1, pageSize: 25, totalPages: 1 } : null })),
    report: vi.fn(async () => ({ reportId: 'UAR-20261204-0000abcd', title: 'รายงานการใช้งานระบบของผู้ใช้', username: 'staff', rows: 4, pages: 2, sha256: SHA, pdfBase64: 'JVBERi0=' })),
    vehicleReport: vi.fn(async () => ({ reportId: 'VAR-20261204-0000abcd', title: 'รายงานผู้ค้นและเปิดดูข้อมูลรถ', plate: 'กท1234', provinceName: 'กรุงเทพมหานคร', rows: 12, users: 3, pages: 2, sha256: SHA, pdfBase64: 'JVBERi0=' })),
    verify: vi.fn(async (sha) => ({ match: sha === SHA, reportId: 'UAR-20261204-0000abcd', username: 'staff', from: '', to: '', reference: '', rows: 4, pages: 2, issuedAt: '' })),
    hashFile: vi.fn(async () => SHA), savePdf: vi.fn(), ...over }
}
const admin = ref(['audit.read', 'users.manage'])
const account = { userId: 'u-staff', username: 'staff', displayName: 'ทดสอบ' }

describe('UAW-01 rows read in the report\'s own Thai words', () => {
  it('lookup, partial search, change and sign-in', () => {
    const [plate, search, change, login] = rows.map(activityRowView)
    expect(plate).toMatchObject({ at: '4 ธ.ค. 2569 20:00:00', kind: 'เปิดดูข้อมูลรถ', action: 'ค้นทะเบียน', target: 'กท1234 กรุงเทพมหานคร', result: 'พบ', ip: 'IPv4 203.0.113.5' })
    expect(search).toMatchObject({ action: 'ค้นแบบพิมพ์ไม่ครบ', target: '“กท 12 นครราชสีมา”', result: 'พบ 3 คัน', ip: '—' })
    expect(change).toMatchObject({ kind: 'แก้ไข / อนุมัติ', action: 'ปิดใช้หน่วยงาน', target: '—', result: '—' })
    expect(login).toMatchObject({ kind: 'เข้าสู่ระบบ', result: 'ไม่สำเร็จ' })
  })
  it('the download name says whose report and which range', () => {
    expect(reportFileName('staff', '2026-12-01', '2026-12-04')).toBe('รายงานการใช้งาน_staff_2026-12-01_ถึง_2026-12-04.pdf')
    expect(reportFileName('a b/c', '', '')).toBe('รายงานการใช้งาน_a-b-c_ทั้งหมด.pdf')
    expect(reportFileName('staff', '2026-12-01T08:30', '', 'LOGIN')).toBe('รายงานการเข้าสู่ระบบ_staff_2026-12-01T08-30_ถึง_ปัจจุบัน.pdf')
    expect(reportFileName('staff', '', '', 'LOOKUP')).toBe('รายงานการค้นรถ_staff_ทั้งหมด.pdf')
    expect(vehicleReportFileName('กท1234', 'กรุงเทพมหานคร', '2026-12-01', '')).toBe('รายงานผู้เปิดดูรถ_กท1234_กรุงเทพมหานคร_2026-12-01_ถึง_ปัจจุบัน.pdf')
  })
})

describe('UAW-02 the repository sends what the core expects', () => {
  it('list (kinds only when chosen), report (no empty fields, long wait), verify (hash only)', async () => {
    const callOperation = vi.fn(async (op) => ({ requestId: 'r', data: op === 'audit.userActivity' ? page(rows)
      : op !== 'audit.verifyActivityReport' ? { reportId: 'R', username: 'staff', rows: 4, pages: 2, sha256: SHA, pdfBase64: 'JVBERi0=' } : { match: true, reportId: 'R' } }))
    const repo = createCoreUserActivityRepository({ callOperation })
    expect((await repo.list({ userId: 'u1', kinds: [], page: 1, pageSize: 25 })).rows).toHaveLength(4)
    await repo.list({ userId: 'u1', kinds: ['LOGIN'], page: 2, pageSize: 10 })
    await repo.report({ userId: 'u1', from: '2026-12-01', to: '', reference: '' })
    await repo.report({ userId: 'u1', kinds: ['LOOKUP'], from: '', to: '2026-12-04T17:00', reference: 'x' })
    await repo.vehicleReport({ plate: 'กท 1234', province: '10', from: '', to: '', reference: '' })
    await repo.verify(SHA)
    expect(callOperation.mock.calls.map(([op, p, o]) => [op, p, o?.timeoutMs])).toEqual([
      ['audit.userActivity', { userId: 'u1', page: 1, pageSize: 25 }, undefined],
      ['audit.userActivity', { userId: 'u1', kinds: ['LOGIN'], page: 2, pageSize: 10 }, undefined],
      ['audit.userActivityReport', { userId: 'u1', from: '2026-12-01' }, REPORT_TIMEOUT_MS],
      ['audit.userActivityReport', { userId: 'u1', kinds: ['LOOKUP'], to: '2026-12-04T17:00', reference: 'x' }, REPORT_TIMEOUT_MS],
      ['audit.vehicleAccessReport', { plate: 'กท 1234', province: '10' }, REPORT_TIMEOUT_MS],
      ['audit.verifyActivityReport', { sha256: SHA }, undefined],
    ])
  })
  it('a report without a proper hash is refused', async () => {
    const repo = createCoreUserActivityRepository({ callOperation: async () => ({ data: { pdfBase64: 'x', sha256: 'nope' } }) })
    await expect(repo.report({ userId: 'u1' })).rejects.toMatchObject({ code: 'INVALID_ENVELOPE' })
  })
})

describe('UAW-03 the file hash is computed in the browser, exactly', () => {
  it('equals the SHA-256 of the bytes', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.3 test')
    const file = { arrayBuffer: async () => bytes.buffer }
    expect(await sha256OfFile(file, globalThis.crypto.subtle)).toBe(createHash('sha256').update(bytes).digest('hex'))
  })
})

describe('UAW-04 only audit.read sees the activity', () => {
  it('without the permission nothing is asked', async () => {
    const repo = fakeRepo()
    const work = useUserActivity({ repository: repo, permissions: ref(['users.manage']) })
    await work.open(account)
    expect([work.canRead.value, work.phase.value, repo.list.mock.calls.length]).toEqual([false, 'forbidden', 0])
  })
  it('with it: rows, the kind filter goes to the core and back to page 1', async () => {
    const repo = fakeRepo()
    const work = useUserActivity({ repository: repo, permissions: admin })
    await work.open(account)
    expect([work.phase.value, work.rows.value.length]).toEqual(['success', 4])
    await work.changePage(2); await work.setKind('LOGIN')
    expect(repo.list.mock.calls.at(-1)[0]).toEqual({ userId: 'u-staff', kinds: ['LOGIN'], page: 1, pageSize: 25 })
  })
})

describe('UAW-05 the report: checks the range first, downloads under a clear name, shows the hash', () => {
  it('from after to → nothing sent', async () => {
    const repo = fakeRepo(); const work = useUserActivity({ repository: repo, permissions: admin }); await work.open(account)
    expect(await work.makeReport({ from: '2026-12-05', to: '2026-12-01', reference: '' })).toBe(false)
    expect([work.report.value.failure.code, repo.report.mock.calls.length]).toEqual(['INVALID_REQUEST', 0])
  })
  it('ok → savePdf with the name, result with the hash; too large → the Thai advice', async () => {
    const repo = fakeRepo(); const work = useUserActivity({ repository: repo, permissions: admin }); await work.open(account)
    expect(await work.makeReport({ from: '2026-12-01', to: '', reference: ' ตช 1/2569 ' })).toBe(true)
    expect(repo.report.mock.calls[0][0]).toEqual({ userId: 'u-staff', kinds: [], from: '2026-12-01', to: '', reference: 'ตช 1/2569' })
    expect(repo.savePdf).toHaveBeenCalledWith('JVBERi0=', 'รายงานการใช้งาน_staff_2026-12-01_ถึง_ปัจจุบัน.pdf')
    expect(work.report.value.result).toEqual({ reportId: 'UAR-20261204-0000abcd', title: 'รายงานการใช้งานระบบของผู้ใช้', rows: 4, pages: 2, sha256: SHA })
    repo.report.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'REPORT_TOO_LARGE' }))
    expect(await work.makeReport({})).toBe(false)
    expect(work.report.value.failure.code).toBe('REPORT_TOO_LARGE')
  })
})

describe('UAW-06 the file check sends only the hash', () => {
  it('match and no match', async () => {
    const repo = fakeRepo(); const work = useUserActivity({ repository: repo, permissions: admin }); await work.open(account)
    await work.checkFile({ name: 'a.pdf' })
    expect([work.check.value.result.match, repo.verify.mock.calls[0]]).toEqual([true, [SHA]])
    repo.hashFile.mockResolvedValueOnce('cd'.repeat(32))
    await work.checkFile({ name: 'b.pdf' })
    expect([work.check.value.fileName, work.check.value.result.match]).toEqual(['b.pdf', false])
  })
})

describe('UAW-07 which question + a range in minutes', () => {
  it('the range is checked by the core\'s own rule: a day covers the whole day, a time that minute', () => {
    const r = (x) => rangeOf(x, rangeEdge, rangeEdgeMs)
    expect(r({ from: '2026-12-04', to: '2026-12-04', toTime: '09:00' })).toEqual({ from: '2026-12-04', to: '2026-12-04T09:00' })
    expect(r({ from: '2026-12-04', fromTime: '10:00', to: '2026-12-04', toTime: '09:00' })).toBeNull()
    expect(r({ from: '2026-12-05', to: '2026-12-04', toTime: '23:00' })).toBeNull()
    expect(r({ fromTime: '10:00' })).toBeNull() // a time needs its day
    expect(r({ from: '2026-02-30' })).toBeNull()
    expect(r({})).toEqual({ from: '', to: '' })
  })
  it('the kind goes to the core and names the file', async () => {
    const repo = fakeRepo(); const work = useUserActivity({ repository: repo, permissions: admin }); await work.open(account)
    expect(await work.makeReport({ kind: 'LOGIN', from: '2026-12-01', fromTime: '08:30', to: '2026-12-01', toTime: '17:00' })).toBe(true)
    expect(repo.report.mock.calls[0][0]).toEqual({ userId: 'u-staff', kinds: ['LOGIN'], from: '2026-12-01T08:30', to: '2026-12-01T17:00', reference: '' })
    expect(repo.savePdf.mock.calls[0][1]).toBe('รายงานการเข้าสู่ระบบ_staff_2026-12-01T08-30_ถึง_2026-12-01T17-00.pdf')
  })
})

describe('UAW-08 who looked up one vehicle', () => {
  it('needs audit.read, a plate and a province; downloads under the plate; the check is shared', async () => {
    expect(useVehicleAccessReport({ repository: fakeRepo(), permissions: ref(['users.manage']) }).canRead.value).toBe(false)
    const repo = fakeRepo(); const work = useVehicleAccessReport({ repository: repo, permissions: admin })
    expect(await work.makeReport({ plate: ' ', province: '10' })).toBe(false)
    expect([work.report.value.failure.code, repo.vehicleReport.mock.calls.length]).toEqual(['INVALID_REQUEST', 0])
    expect(await work.makeReport({ plate: ' กท 1234 ', province: '10', from: '2026-12-01', reference: ' ตช 2 ' })).toBe(true)
    expect(repo.vehicleReport.mock.calls[0][0]).toEqual({ plate: 'กท 1234', province: '10', from: '2026-12-01', to: '', reference: 'ตช 2' })
    expect(repo.savePdf).toHaveBeenCalledWith('JVBERi0=', 'รายงานผู้เปิดดูรถ_กท1234_กรุงเทพมหานคร_2026-12-01_ถึง_ปัจจุบัน.pdf')
    expect(work.report.value.result).toMatchObject({ reportId: 'VAR-20261204-0000abcd', rows: 12, users: 3 })
    repo.vehicleReport.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'VEHICLE_NOT_FOUND' }))
    expect(await work.makeReport({ plate: 'ขค9', province: '10' })).toBe(false)
    expect(work.report.value.failure.code).toBe('VEHICLE_NOT_FOUND')
    await work.checkFile({ name: 'v.pdf' })
    expect(work.check.value.result.match).toBe(true)
  })
})
