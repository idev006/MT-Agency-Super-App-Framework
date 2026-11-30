// VC-ADR-068 B5: the system mode words, the lifecycle answers, the repository payloads (= the core DTO) and the code boxes.
import { describe, expect, it, vi } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import CodeInput from '../src/features/settings/components/CodeInput.vue'
import {
  MODE_LABELS, countdown, formatAllowedAt, modeLabels, onlyDigits, progressSteps, lifecycleError, toLifecyclePreview, toLifecycleRun, toSystemMode,
} from '../src/domain/settings/system-mode.js'
import { createCoreSystemLifecycleRepository } from '../src/infrastructure/settings/core-system-lifecycle-repository.js'

const preview = { kind: 'DEMO', mode: 'PREPARED', phrase: 'เตรียมข้อมูลนำเสนอ', planDigest: 'a'.repeat(64), toDelete: { vc_vehicles: 3, bad: 'x' }, deleteTotal: 3,
  keptOrganizations: ['สภ.จริง'], deletedOrganizations: [], warnings: [], demoSet: { vehicles: 20 }, backup: false, keepAudit: false, usersOnline: 2,
  allowed: true, nextAllowedAt: '', maskedEmail: 'o***@x.org', running: false }

describe('LC-UI system mode and lifecycle (VC-ADR-068 B5)', () => {
  it('LC-UI-01 mode: only the four known modes; unknown → the old test-system words', () => {
    expect(toSystemMode({ mode: 'DEMO' })).toBe('DEMO')
    expect(toSystemMode({ mode: 'X' })).toBe('')
    expect(modeLabels('').footer).toBe(MODE_LABELS.DEVELOPMENT.footer)
    expect(modeLabels('DEMO').footer).toContain('ข้อมูลสาธิต')
    expect(modeLabels('PRODUCTION').badge).toBe('ใช้งานจริง')
  })
  it('LC-UI-02 preview and run answers are checked; counts keep integers only', () => {
    const p = toLifecyclePreview(preview)
    expect(p.toDelete).toEqual({ vc_vehicles: 3 })
    expect(p.usersOnline).toBe(2)
    expect(toLifecyclePreview({ ...preview, kind: 'X' })).toBeNull()
    expect(toLifecyclePreview({ ...preview, planDigest: 1 })).toBeNull()
    const r = toLifecycleRun({ runId: 'r1', kind: 'DEMO', status: 'DONE', phase: 'DONE', counts: { deleted: 9, seeded: { vehicles: 20 } }, demoAccounts: [{ username: 'demo_admin', role: 'ผู้ดูแลระบบ' }, { bad: 1 }] })
    expect(r.deleted).toBe(9)
    expect(r.demoAccounts).toEqual([{ username: 'demo_admin', role: 'ผู้ดูแลระบบ' }])
    expect(toLifecycleRun({ status: 'DONE' })).toBeNull()
  })
  it('LC-UI-03 progress steps: backup only with a backup, seeding only for DEMO', () => {
    expect(progressSteps('DEMO', false)).toEqual(['QUEUED', 'CHECK', 'DELETE', 'SEED', 'DONE'])
    expect(progressSteps('PRODUCTION', true)).toEqual(['QUEUED', 'CHECK', 'BACKUP', 'DELETE', 'DONE'])
  })
  it('LC-UI-04 the rate limit shows a time, never the code; codes are digits only', () => {
    expect(lifecycleError('LIFECYCLE_RATE_LIMIT')).not.toContain('LIFECYCLE_RATE_LIMIT')
    const now = Date.parse('2026-11-30T05:00:00.000Z')
    expect(formatAllowedAt('2026-11-30T07:30:00.000Z', now)).toBe('14:30 น.')
    expect(formatAllowedAt('2026-12-01T07:30:00.000Z', now)).toMatch(/1 ธ\.ค\. 14:30 น\./)
    expect(countdown('2026-11-30T05:09:05.000Z', now)).toBe('9:05')
    expect(countdown('2026-11-30T04:59:00.000Z', now)).toBe('')
    expect(onlyDigits('12 34-56 78')).toBe('123456')
  })
  it('LC-UI-05 the repository sends exactly the core payloads; demoPassword only for DEMO', async () => {
    const callOperation = vi.fn(async (op) => ({ data: op === 'system.lifecycle.preview' ? preview : op.endsWith('start') ? { runId: 'r1' } : { expiresAt: 'z', maskedEmail: 'm', isSet: true, maskedOld: 'a', maskedNew: 'b' } }))
    const repo = createCoreSystemLifecycleRepository({ callOperation })
    await repo.preview({ kind: 'DEMO' })
    await repo.requestCode({ kind: 'DEMO', planDigest: 'd', password: 'p' })
    await repo.start({ kind: 'PRODUCTION', planDigest: 'd', confirmation: 'c', code: '123456', demoPassword: 'ignored' })
    await repo.start({ kind: 'DEMO', planDigest: 'd', confirmation: 'c', code: '123456', demoPassword: 'Demo-Pass-1234' })
    await repo.requestEmailChange({ password: 'p', newEmail: 'n@x.org' })
    await repo.confirmEmailChange({ oldCode: '111111', newCode: '222222' })
    expect(callOperation.mock.calls.map(([op, payload]) => [op, payload])).toEqual([
      ['system.lifecycle.preview', { kind: 'DEMO' }],
      ['system.lifecycle.requestCode', { kind: 'DEMO', planDigest: 'd', password: 'p' }],
      ['system.lifecycle.start', { kind: 'PRODUCTION', planDigest: 'd', confirmation: 'c', code: '123456' }],
      ['system.lifecycle.start', { kind: 'DEMO', planDigest: 'd', confirmation: 'c', code: '123456', demoPassword: 'Demo-Pass-1234' }],
      ['system.ownerEmail.requestChange', { password: 'p', newEmail: 'n@x.org' }],
      ['system.ownerEmail.confirmChange', { oldCode: '111111', newCode: '222222' }],
    ])
  })
  it('LC-UI-06 a wrong answer is a contract error', async () => {
    const repo = createCoreSystemLifecycleRepository({ callOperation: async () => ({ data: { runId: '' } }) })
    await expect(repo.start({ kind: 'DEMO' })).rejects.toMatchObject({ code: 'INVALID_SYSTEM_LIFECYCLE_RESPONSE' })
  })
  it('LC-UI-07 the code is 6 labelled boxes', async () => {
    const html = await renderToString(createSSRApp({ render: () => h(CodeInput, { modelValue: '12', label: 'รหัส' }) }))
    expect(html.match(/<input/g)).toHaveLength(6)
    expect(html).toContain('รหัส หลักที่ 1 จาก 6')
    expect(html).toContain('autocomplete="one-time-code"')
  })
})
