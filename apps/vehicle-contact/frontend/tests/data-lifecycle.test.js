import { describe, expect, it } from 'vitest'
import { toDataLifecycle, validPendingDays, PENDING_DAYS_MIN, PENDING_DAYS_MAX } from '../src/domain/settings/data-lifecycle.js'

describe('data lifecycle setting (VC-ADR-073 PR 1)', () => {
  it('DL-01 a valid server value maps; anything else (older backend, bad data) → null so the card hides', () => {
    expect(toDataLifecycle({ pendingExpireEnabled: false, pendingExpireDays: 30 })).toEqual({ pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: false })
    expect(toDataLifecycle({ pendingExpireEnabled: true, pendingExpireDays: 45, approvedTrimEnabled: true, approvedTrimDays: 60, cancelledDeleteEnabled: false })).toEqual({ pendingExpireEnabled: true, pendingExpireDays: 45, approvedTrimEnabled: true, approvedTrimDays: 60, cancelledDeleteEnabled: false })
    for (const bad of [undefined, null, {}, { pendingExpireEnabled: 'no', pendingExpireDays: 30 }, { pendingExpireEnabled: true, pendingExpireDays: 6 }, { pendingExpireEnabled: true, pendingExpireDays: 366 }])
      expect(toDataLifecycle(bad)).toBeNull()
  })
  it('DL-02 the day range matches the server (7–365, whole days)', () => {
    expect([PENDING_DAYS_MIN, PENDING_DAYS_MAX]).toEqual([7, 365])
    expect(validPendingDays(7) && validPendingDays(365)).toBe(true)
    expect(validPendingDays(6) || validPendingDays(366) || validPendingDays(30.5)).toBe(false)
  })
})
