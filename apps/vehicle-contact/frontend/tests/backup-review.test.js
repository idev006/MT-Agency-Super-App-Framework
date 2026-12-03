// VC-ADR-078 PR 3 (UC-ADMIN-08): the backup review card — words, the drill summary and the repository contract.
import { describe, expect, it, vi } from 'vitest'
import { BACKUP_PROBLEMS, RESTORE_ACTIONS, backupDateText, backupSizeText, backupErrorText, drillSummary, failedResult } from '../src/domain/settings/backup-review.js'
import { createCoreSystemLifecycleRepository } from '../src/infrastructure/settings/core-system-lifecycle-repository.js'

describe('backup review (UC-ADMIN-08)', () => {
  it('BRV-UI-01 words: Thai date of a set, sizes, error codes', () => {
    expect(backupDateText('20261203')).toMatch(/3 ธ\.ค\. 2569/)
    expect(backupSizeText(2255650)).toBe('2.2 MB')
    expect(backupSizeText(10)).toBe('1 KB')
    expect(backupErrorText('BACKUP_SET_INCOMPLETE')).toContain('ห้ามใช้กู้')
    expect(backupErrorText('X')).toContain('X')
  })

  it('BRV-UI-02 the drill passes only when every table was checked and every file matched', () => {
    const ok = { verified: true, changed: 1, missingNow: 2 }
    expect(drillSummary([ok, ok], 2)).toEqual({ passed: true, differences: 6 })
    expect(drillSummary([ok], 2).passed).toBe(false)
    expect(drillSummary([ok, { verified: false }], 2).passed).toBe(false)
    expect(drillSummary([], 0).passed).toBe(false)
  })

  it('BRV-UI-03 repository: the two read-only operations, answers checked against the contract', async () => {
    const callOperation = vi.fn(async (op) => ({ data: op === 'system.backup.list'
      ? { sets: [{ date: '20261203', complete: true, files: 17, bytes: 5 }], tables: ['vc_users'], keep: 14 }
      : { table: 'vc_users', verified: true, problems: [], backupRows: 9, currentRows: 9, same: 9, changed: 0, missingNow: 0, newSince: 0 } }))
    const repo = createCoreSystemLifecycleRepository({ callOperation })
    expect(await repo.backupList()).toEqual({ sets: [{ date: '20261203', complete: true, files: 17, bytes: 5 }], tables: ['vc_users'], keep: 14, restorable: [] })
    expect((await repo.backupCompare({ date: '20261203', table: 'vc_users' })).same).toBe(9)
    expect(callOperation.mock.calls.map((c) => [c[0], c[1]])).toEqual([['system.backup.list', {}], ['system.backup.compare', { date: '20261203', table: 'vc_users' }]])
    const bad = createCoreSystemLifecycleRepository({ callOperation: async () => ({ data: { table: 'vc_users', same: 'x' } }) })
    await expect(bad.backupCompare({ date: '20261203', table: 'vc_users' })).rejects.toThrow('contract')
  })
  it('BRV-UI-04 test report G1: a table the set never had is skipped, not a failure; any other error still fails the drill', () => {
    const ok = { verified: true }, later = failedResult('vc_new', 'BACKUP_TABLE_NOT_IN_SET')
    expect(later).toMatchObject({ table: 'vc_new', verified: false, notInSet: true })
    expect(later.failed).toContain('ไม่มีในชุดนี้')
    expect(drillSummary([ok, later], 2).passed).toBe(true)
    expect(drillSummary([later, later], 2).passed).toBe(false)
    const broken = failedResult('vc_users', 'BACKUP_MANIFEST_INVALID')
    expect(broken.notInSet).toBe(false)
    expect(drillSummary([ok, broken], 2).passed).toBe(false)
    expect(BACKUP_PROBLEMS.DUPLICATE_ID).toContain('ซ้ำ')
  })
  it('BRV-UI-05 restore: the plan and the write go to the two operations; answers checked; every restore code has Thai words', async () => {
    const callOperation = vi.fn(async (op) => ({ data: op === 'system.backup.restorePreview'
      ? { planDigest: 'd', writes: 1, conflicts: 0, rows: [{ table: 'vc_vehicles', id: 'v1', action: 'CREATE', conflict: false }] }
      : { restored: 1, created: 1, replaced: 0, auditId: 'a' } }))
    const repo = createCoreSystemLifecycleRepository({ callOperation })
    expect((await repo.restorePreview({ date: '20261203', table: 'vc_vehicles', ids: ['v1'] })).rows[0].action).toBe('CREATE')
    expect(await repo.restoreRows({ date: '20261203', table: 'vc_vehicles', ids: ['v1'], planDigest: 'd', password: 'p' })).toEqual({ restored: 1, created: 1, replaced: 0, auditId: 'a' })
    expect(callOperation.mock.calls[1][1]).toEqual({ date: '20261203', table: 'vc_vehicles', ids: ['v1'], planDigest: 'd', password: 'p' })
    const bad = createCoreSystemLifecycleRepository({ callOperation: async () => ({ data: { restored: 'x' } }) })
    await expect(bad.restoreRows({})).rejects.toThrow('contract')
    for (const code of ['BACKUP_SET_NOT_VERIFIED', 'ROW_NOT_IN_BACKUP', 'INVALID_CREDENTIALS', 'RESTORE_PLAN_STALE', 'RESTORE_CONFLICT', 'RESTORE_TOO_LARGE'])
      expect(backupErrorText(code)).not.toContain(code)
    expect(RESTORE_ACTIONS.CREATE).toContain('สร้างกลับ')
  })
  // the card itself: BRV-E2E-01 (e2e/backup-review.e2e.js)
})
