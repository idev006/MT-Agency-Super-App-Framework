// VC-ADR-083 (UC-ADMIN-12): the maintenance window on the screens — Bangkok time in and out, the form's problems, the answer.
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_MESSAGE, fromBangkokInput, thaiDateTime, toBangkokInput, toMaintenance, windowProblems } from '../src/domain/settings/maintenance.js'
import { createCoreSystemMaintenanceRepository } from '../src/infrastructure/settings/core-system-maintenance-repository.js'
import * as server from '../../backend/core/src/lib/domain/policies/MaintenancePolicy.js'
import * as screen from '../src/domain/settings/maintenance.js'

const NOW = Date.parse('2026-12-04T03:00:00.000Z') // 10:00 Bangkok

describe('MNT-FE maintenance window', () => {
  it('MNT-FE-01 the owner\'s example 10 ธ.ค. 69 23:00 – 11 ธ.ค. 69 10:00 is Bangkok time, stored as UTC', () => {
    expect(fromBangkokInput('2026-12-10T23:00')).toBe('2026-12-10T16:00:00.000Z')
    expect(fromBangkokInput('2026-12-11T10:00')).toBe('2026-12-11T03:00:00.000Z')
    expect(toBangkokInput('2026-12-10T16:00:00.000Z')).toBe('2026-12-10T23:00')
    expect(thaiDateTime('2026-12-10T16:00:00.000Z')).toMatch(/^10 ธ\.ค\. 2569 23:00 น\.$/)
    expect(fromBangkokInput('')).toBe('')
  })
  it('MNT-FE-02 the form explains what the server would refuse', () => {
    const ok = { start: '2026-12-10T23:00', end: '2026-12-11T10:00', message: 'ปิดปรับปรุง' }
    expect(windowProblems(ok, NOW)).toEqual([])
    expect(windowProblems({ ...ok, end: '2026-12-10T22:00' }, NOW)).toContain('order')
    expect(windowProblems({ ...ok, end: '2026-12-30T10:00' }, NOW)).toContain('length')
    expect(windowProblems({ ...ok, start: '2026-12-01T00:00', end: '2026-12-02T00:00' }, NOW)).toContain('past')
    expect(windowProblems({ ...ok, start: '2027-04-01T00:00', end: '2027-04-02T00:00' }, NOW)).toContain('ahead')
    expect(windowProblems({ ...ok, message: '  ' }, NOW)).toContain('message')
  })
  it('MNT-FE-03 the limits on screen are the server\'s', () => {
    expect(screen.MESSAGE_MAX).toBe(server.MESSAGE_MAX)
    expect(screen.WINDOW_MAX_DAYS * 86400000).toBe(server.WINDOW_MAX_MS)
    expect(screen.START_AHEAD_MAX_DAYS * 86400000).toBe(server.START_AHEAD_MAX_MS)
    expect(screen.DEFAULT_MESSAGE).toBe(server.DEFAULT_MESSAGE)
  })
  it('MNT-FE-04 the answer is read strictly; status goes without the session, set / clear with it', async () => {
    expect(toMaintenance({ state: 'OFF', serverTime: 'x' }).state).toBe('OFF')
    expect(toMaintenance({ state: 'ACTIVE', startsAt: 'bad', endsAt: 'bad' })).toBeNull()
    expect(toMaintenance({ state: 'SCHEDULED', startsAt: '2026-12-10T16:00:00.000Z', endsAt: '2026-12-11T03:00:00.000Z' }).message).toBe(DEFAULT_MESSAGE)
    const callPublicOperation = vi.fn(async () => ({ data: { state: 'OFF' } }))
    const callOperation = vi.fn(async () => ({ data: { state: 'SCHEDULED', startsAt: '2026-12-10T16:00:00.000Z', endsAt: '2026-12-11T03:00:00.000Z', message: 'm' } }))
    const repo = createCoreSystemMaintenanceRepository({ callPublicOperation, callOperation })
    expect((await repo.status()).state).toBe('OFF')
    expect(callPublicOperation).toHaveBeenCalledWith('system.maintenance.status', {})
    await repo.set({ startsAt: 'a', endsAt: 'b', message: 'm', extra: 1 })
    expect(callOperation).toHaveBeenCalledWith('system.maintenance.set', { startsAt: 'a', endsAt: 'b', message: 'm' })
    callOperation.mockResolvedValueOnce({ data: { state: 'NOPE' } })
    await expect(repo.clear()).rejects.toMatchObject({ code: 'INVALID_MAINTENANCE_RESPONSE' })
  })
})
