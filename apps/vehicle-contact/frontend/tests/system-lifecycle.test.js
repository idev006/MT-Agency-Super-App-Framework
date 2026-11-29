// VC-ADR-063: the init (UC-ADMIN-05) / test-data reset (UC-ADMIN-04) state on the settings screen.
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { formatThaiDateTime, toSystemLifecycle } from '../src/domain/settings/system-lifecycle.js'
import { createCoreSystemSettingsRepository } from '../src/infrastructure/settings/core-system-settings-repository.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const done = { init: { status: 'INITIALIZED', at: '2026-11-29T13:14:20.085Z', runLabel: 'init-20261129', backupUri: 'gs://b/init-20261129' },
  testDataReset: { available: false, reason: 'SYSTEM_INITIALIZED' } }

describe('system lifecycle', () => {
  it('maps the server view; anything off-contract or absent (older backend) → null', () => {
    expect(toSystemLifecycle(done)).toEqual(done)
    expect(toSystemLifecycle(undefined)).toBeNull()
    expect(toSystemLifecycle({ ...done, init: { ...done.init, status: 'MAYBE' } })).toBeNull()
    expect(toSystemLifecycle({ ...done, testDataReset: { available: 'no', reason: '' } })).toBeNull()
    expect(toSystemLifecycle({ ...done, testDataReset: { available: false, reason: 'OTHER' } })).toBeNull()
  })
  it('shows the init time in Thai time', () => {
    expect(formatThaiDateTime('2026-11-29T13:14:20.085Z')).toBe('29 พ.ย. 2569 20:14 น.')
    expect(formatThaiDateTime('')).toBe('')
    expect(formatThaiDateTime('not a date')).toBe('')
  })
  it('system.config.get carries it to the page; an older backend gives null', async () => {
    const base = { idle_timeout_minutes: '30', retention_days: '365' }
    const repo = (data) => createCoreSystemSettingsRepository({ callOperation: vi.fn().mockResolvedValue({ data, requestId: 'r' }) })
    expect((await repo({ ...base, systemLifecycle: done }).get()).settings.systemLifecycle).toEqual(done)
    expect((await repo(base).get()).settings.systemLifecycle).toBeNull()
  })
  it('the page shows the reset panel only while the reset is available; the init card has no button', () => {
    const page = read('../src/pages/SystemSettingsPage.vue')
    expect(page).toContain("v-if=\"canReset && (!lifecycle || lifecycle.testDataReset.available)\"")
    const cards = read('../src/features/settings/components/SystemLifecycleCards.vue')
    expect(cards).not.toMatch(/<button/)
  })
})
