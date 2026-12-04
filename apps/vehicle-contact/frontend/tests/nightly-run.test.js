// VC-ADR-089 M2: the nightly-run warning (settings page + the dashboard of whoever reads the system settings)
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { nightlyRunNotice, toNightlyRun } from '../src/domain/settings/nightly-run.js'
import { createCoreSystemSettingsRepository } from '../src/infrastructure/settings/core-system-settings-repository.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

const AT = '2026-12-04T20:30:00.000Z'

describe('nightly run', () => {
  it('NRW-01 maps only the server shape; an older backend (no field) shows nothing', () => {
    expect(toNightlyRun(undefined)).toBeNull()
    expect(toNightlyRun({ status: 'WHATEVER' })).toBeNull()
    expect(toNightlyRun({ lastAt: AT, status: 'PASS', backupComplete: true, backupCode: '', late: false }))
      .toEqual({ lastAt: AT, status: 'PASS', backupComplete: true, backupCode: '', late: false })
  })

  it('NRW-02 stopped = error, ran with a failure = warning, all good = ok', () => {
    expect(nightlyRunNotice(toNightlyRun({ lastAt: '', status: 'NEVER', late: true })).level).toBe('error')
    expect(nightlyRunNotice(toNightlyRun({ lastAt: AT, status: 'PASS', backupComplete: true, late: true })).title).toMatch(/หยุดทำงาน/)
    const partial = nightlyRunNotice(toNightlyRun({ lastAt: AT, status: 'PARTIAL', backupComplete: false, backupCode: 'BACKUP_READ_CAP', late: false }))
    expect(partial.level).toBe('warning')
    expect(partial.detail).toMatch(/BACKUP_READ_CAP/)
    expect(nightlyRunNotice(toNightlyRun({ lastAt: AT, status: 'PASS', backupComplete: true, late: false })).level).toBe('ok')
  })

  it('NRW-03 the settings read carries it; the settings page shows it, the dashboard only problems', async () => {
    const data = { idle_timeout_minutes: 30, retention_days: null, nightlyRun: { lastAt: AT, status: 'PASS', backupComplete: true, backupCode: '', late: false } }
    const repo = createCoreSystemSettingsRepository({ callOperation: async () => ({ data, requestId: 'r' }) })
    expect((await repo.get()).settings.nightlyRun.status).toBe('PASS')
    const notice = read('../src/features/settings/components/NightlyRunNotice.vue')
    expect(notice).toContain("!(problemsOnly && notice.level === 'ok')")
    expect(read('../src/pages/SystemSettingsPage.vue')).toContain('<NightlyRunNotice :run="systemSettings.settings.value?.nightlyRun || null" />')
    expect(read('../src/views/DashboardView.vue')).toContain('<NightlyRunNotice :run="nightly.run.value" problems-only />')
    expect(read('../src/features/dashboard/useNightlyRun.js')).toContain("includes('system.settings.read')")
  })
})
