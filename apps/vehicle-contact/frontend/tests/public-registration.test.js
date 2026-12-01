import { describe, expect, it, vi } from 'vitest'
import { NOTICE_MAX, PUBLIC_DEFAULTS, PUBLIC_RANGES, publicProblems, toPublicRegistration } from '../src/domain/settings/public-registration.js'
import { createCoreRegistrationIntakeRepository } from '../src/infrastructure/registrations/core-registration-intake-repository.js'

describe('VC-ADR-071 public registration (web side)', () => {
  it('PUB-W-01 ranges and defaults equal the backend rule; the form checks what the server checks', async () => {
    const be = await import('../../backend/core/src/lib/domain/policies/PublicRegistrationPolicy.js')
    expect(PUBLIC_DEFAULTS).toEqual(be.PUBLIC_DEFAULTS)
    expect(PUBLIC_RANGES).toEqual(be.PUBLIC_RANGES)
    expect(NOTICE_MAX).toBe(be.NOTICE_MAX)
    expect(publicProblems(PUBLIC_DEFAULTS)).toEqual([])
    expect(publicProblems({ ...PUBLIC_DEFAULTS, perIpPerHour: 5, perIpPerDay: 2, noticeText: '=x' })).toEqual(['perIpPerDay', 'noticeText'])
    expect(toPublicRegistration({ enabled: 'yes' })).toBeNull()
    expect(() => be.parsePublicRegistration({ ...PUBLIC_DEFAULTS, enabled: true })).not.toThrow()
  })
  it('PUB-W-02 the public validate carries the campaign name, notice and lists; submit returns the receipt; staff validate has no lists', async () => {
    const callPublicOperation = vi.fn()
      .mockResolvedValueOnce({ data: { valid: true, campaignId: 'c1', publicIntake: true, campaignName: 'แคมเปญ', endsAt: '2026-12-31T00:00:00Z', noticeText: 'แจ้ง',
        references: { mode: 'ADVISORY', version: 'v1', lists: { provinces: [{ code: '30', label: 'นครราชสีมา' }] }, organizations: [{ code: 'o', label: 'สภ.' }] } } })
      .mockResolvedValueOnce({ data: { requestId: 'r', vehicleId: 'v', status: 'PENDING_APPROVAL', receiptCode: 'P6-7K3Q-92' } })
      .mockResolvedValueOnce({ data: { valid: true, campaignId: 'c1', publicIntake: false } })
    const repo = createCoreRegistrationIntakeRepository({ callPublicOperation })
    const v = await repo.validateCampaign('a'.repeat(64))
    expect(v).toMatchObject({ publicIntake: true, campaignName: 'แคมเปญ', noticeText: 'แจ้ง', references: { version: 'v1', organizations: [{ code: 'o', label: 'สภ.' }] } })
    expect((await repo.submit({})).receiptCode).toBe('P6-7K3Q-92')
    const staff = await repo.validateCampaign('a'.repeat(64))
    expect(staff.publicIntake).toBe(false)
    expect(staff.references).toBeUndefined()
  })
})
