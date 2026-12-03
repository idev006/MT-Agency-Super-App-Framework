// VC-ADR-078 PR 5 (UC-ADMIN-10): the whole-system restore — the plan answer, the run, the set names and the repository
// payloads (= the core DTO: kind RESTORE + setId on preview / requestCode / start).
import { describe, expect, it, vi } from 'vitest'
import { restoreRows, toRestorePreview } from '../src/domain/settings/restore-all.js'
import { RESTORE_UNTOUCHED, progressSteps, toLifecycleRun } from '../src/domain/settings/system-mode.js'
import { backupDateText } from '../src/domain/settings/backup-review.js'
import { createCoreSystemLifecycleRepository } from '../src/infrastructure/settings/core-system-lifecycle-repository.js'

const plan = { kind: 'RESTORE', mode: 'DEMO', phrase: 'กู้ข้อมูลทั้งระบบ', planDigest: 'r'.repeat(64), setId: '20261203', writes: 132, createTotal: 1, replaceTotal: 0,
  deleteTotal: 2, notInSet: ['vc_new'], usersOnline: 3, allowed: true, nextAllowedAt: '', maskedEmail: 'o***@x.org', running: false,
  tables: [{ table: 'vc_users', backupRows: 9, create: 0, replace: 0, delete: 1, same: 8, kept: 1, expected: 9 },
    { table: 'vc_campaigns', backupRows: 7, create: 0, replace: 0, delete: 0, same: 7, kept: 0, expected: 7 }, { bad: 1 }] }

describe('RA-UI whole-system restore (UC-ADMIN-10)', () => {
  it('RA-UI-01 the plan answer is checked; only tables where something happens are listed', () => {
    const p = toRestorePreview(plan)
    expect(p.tables).toHaveLength(2)
    expect(restoreRows(p).map((r) => r.table)).toEqual(['vc_users'])
    expect(p.notInSet).toEqual(['vc_new'])
    expect(toRestorePreview({ ...plan, kind: 'DEMO' })).toBeNull()
    expect(toRestorePreview({ ...plan, setId: 1 })).toBeNull()
    expect(toRestorePreview({ ...plan, tables: null })).toBeNull()
  })
  it('RA-UI-02 the run: RESTORE phases, the set and the rows written; phases before WRITE wrote nothing', () => {
    expect(progressSteps('RESTORE', true)).toEqual(['QUEUED', 'CHECK', 'SIGNOUT', 'BACKUP', 'WRITE', 'DONE'])
    const r = toLifecycleRun({ runId: 'r1', kind: 'RESTORE', setId: '20261203', status: 'DONE', phase: 'DONE', counts: { put: 130, deleted: 2 }, backupUri: 'drive:20261204T1207' })
    expect([r.kind, r.setId, r.put, r.deleted]).toEqual(['RESTORE', '20261203', 130, 2])
    expect(RESTORE_UNTOUCHED).toContain('BACKUP'); expect(RESTORE_UNTOUCHED).not.toContain('WRITE')
  })
  it('RA-UI-03 a T set (pre-restore or back up now, VC-ADR-082) reads as a date + time', () => {
    expect(backupDateText('20261204T1207')).toMatch(/^4 ธ\.ค\. 2569 12:07 น\.$/)
    expect(backupDateText('20261204')).not.toContain('ก่อนกู้')
  })
  it('BN-UI-01 VC-ADR-082: a back-up-now run — 3 phases, the set and the rows; the repository sends confirm:true', async () => {
    expect(progressSteps('BACKUP', false)).toEqual(['QUEUED', 'BACKUP', 'DONE'])
    const r = toLifecycleRun({ runId: 'b1', kind: 'BACKUP', setId: '20261204T1530', status: 'DONE', phase: 'DONE', counts: { setId: '20261204T1530', rows: 1790 }, backupUri: 'drive:20261204T1530' })
    expect([r.kind, r.setId, r.rows]).toEqual(['BACKUP', '20261204T1530', 1790])
    const callOperation = vi.fn(async () => ({ data: { runId: 'b1' } }))
    expect(await createCoreSystemLifecycleRepository({ callOperation }).backupNow()).toEqual({ runId: 'b1' })
    expect(callOperation.mock.calls[0].slice(0, 2)).toEqual(['system.backup.now', { confirm: true }])
  })
  it('RA-UI-04 repository: kind RESTORE + setId on preview, requestCode and start; DEMO payloads unchanged', async () => {
    const callOperation = vi.fn(async (op) => ({ data: op === 'system.lifecycle.preview' ? plan : op === 'system.lifecycle.start' ? { runId: 'r1' } : { expiresAt: 'x' } }))
    const repo = createCoreSystemLifecycleRepository({ callOperation })
    expect((await repo.restoreAllPreview({ setId: '20261203' })).setId).toBe('20261203')
    expect(callOperation.mock.calls[0][2].timeoutMs).toBe(58_000) // the plan reads every file of the set (live TIMEOUT at 20 s)
    await repo.requestCode({ kind: 'RESTORE', setId: '20261203', planDigest: 'd', password: 'p' })
    await repo.start({ kind: 'RESTORE', setId: '20261203', planDigest: 'd', confirmation: 'c', code: '123456' })
    await repo.requestCode({ kind: 'DEMO', setId: 'ignored', planDigest: 'd', password: 'p' })
    expect(callOperation.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['system.lifecycle.preview', { kind: 'RESTORE', setId: '20261203' }],
      ['system.lifecycle.requestCode', { kind: 'RESTORE', planDigest: 'd', password: 'p', setId: '20261203' }],
      ['system.lifecycle.start', { kind: 'RESTORE', planDigest: 'd', confirmation: 'c', code: '123456', setId: '20261203' }],
      ['system.lifecycle.requestCode', { kind: 'DEMO', planDigest: 'd', password: 'p' }]])
  })
})
