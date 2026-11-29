// VC-ADR-039: system reset — the repository contract and the page wiring.
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createCoreSystemSettingsRepository } from '../src/infrastructure/settings/core-system-settings-repository.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
describe('system reset', () => {
  it('preview maps the counts; execute sends phrase + password + digest + options only', async () => {
    const callOperation = vi.fn()
      .mockResolvedValueOnce({ data: { phrase: 'RESET P6VC', planDigest: 'a'.repeat(64), deleteByTable: { vc_vehicles: 3, bad: 'x' }, keptByTable: { vc_settings: 2 }, deleteTotal: 3, driveFiles: 15 } })
      .mockResolvedValueOnce({ data: { deleted: 3, drive: { status: 'PARTIAL', trashed: 10, more: true } } })
    const repo = createCoreSystemSettingsRepository({ callOperation })
    const plan = await repo.resetPreview({ keepUsers: false })
    expect(callOperation).toHaveBeenNthCalledWith(1, 'system.reset.preview', { keepUsers: false, keepCampaigns: false }, { signal: undefined })
    expect(plan).toEqual({ phrase: 'RESET P6VC', planDigest: 'a'.repeat(64), deleteByTable: { vc_vehicles: 3 }, keptByTable: { vc_settings: 2 }, deleteTotal: 3, driveFiles: 15 })
    const out = await repo.resetExecute({ confirmation: 'RESET P6VC', password: 'pw', planDigest: plan.planDigest, keepUsers: false })
    expect(callOperation).toHaveBeenNthCalledWith(2, 'system.reset.execute', { confirmation: 'RESET P6VC', password: 'pw', planDigest: 'a'.repeat(64), keepUsers: false, keepCampaigns: false })
    expect(out).toEqual({ deleted: 3, drive: { status: 'PARTIAL', trashed: 10, more: true } })
  })
  it('the panel is shown only with system.reset; the password is cleared on leave', () => {
    expect(read('../src/pages/SystemSettingsPage.vue')).toContain("includes('system.reset')")
    const panel = read('../src/features/settings/components/SystemResetPanel.vue')
    expect(panel).toContain('onBeforeUnmount(clearSecret)')
    expect(panel).toContain('phrase.value === plan.value.phrase && password.value.length > 0')
  })
  it('paged reset (VC-ADR-060): calls again with the same values while the core answers more:true, reporting progress', async () => {
    const page = (deleted, more) => ({ data: { deleted, more, drive: more ? { status: 'PENDING', trashed: 0, more: true } : { status: 'DONE', trashed: 5, more: false } } })
    const callOperation = vi.fn().mockResolvedValueOnce(page(800, true)).mockResolvedValueOnce(page(1600, true)).mockResolvedValueOnce(page(1950, false))
    const seen = []
    const out = await createCoreSystemSettingsRepository({ callOperation }).resetExecute({ confirmation: 'RESET P6VC', password: 'pw', planDigest: 'd', onProgress: (n) => seen.push(n) })
    expect(callOperation).toHaveBeenCalledTimes(3)
    expect(new Set(callOperation.mock.calls.map((c) => JSON.stringify(c[1]))).size).toBe(1)
    expect(seen).toEqual([800, 1600, 1950])
    expect(out).toEqual({ deleted: 1950, drive: { status: 'DONE', trashed: 5, more: false } })
    const endless = vi.fn().mockResolvedValue(page(1, true))
    await expect(createCoreSystemSettingsRepository({ callOperation: endless }).resetExecute({ confirmation: 'RESET P6VC', password: 'pw', planDigest: 'd' })).rejects.toMatchObject({ code: 'RESET_NOT_FINISHED' })
    expect(endless).toHaveBeenCalledTimes(60)
  })
})
