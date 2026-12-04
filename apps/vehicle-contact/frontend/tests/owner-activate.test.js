import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createCoreRegistrationIntakeRepository } from '../src/infrastructure/registrations/core-registration-intake-repository.js'

const src = (p) => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8')

describe('VC-ADR-086 PR 2 owner self-activation (web side)', () => {
  it('OWN-ACT-W-01 activateOwner sends the three fields to owners.activate and checks the answer', async () => {
    const callPublicOperation = vi.fn()
      .mockResolvedValueOnce({ data: { username: '0812345678', created: true, linked: true } })
      .mockResolvedValueOnce({ data: { username: '0812345678' } })
    const repo = createCoreRegistrationIntakeRepository({ callPublicOperation })
    expect(await repo.activateOwner({ receiptCode: 'P6-7K3Q-AP', phone: '0812345678', newPassword: 'x'.repeat(12) })).toEqual({ username: '0812345678', created: true, linked: true })
    expect(callPublicOperation).toHaveBeenCalledWith('owners.activate', { receiptCode: 'P6-7K3Q-AP', phone: '0812345678', newPassword: 'x'.repeat(12) })
    await expect(repo.activateOwner({ receiptCode: 'P6-7K3Q-AP', phone: '0812345678', newPassword: 'x'.repeat(12) })).rejects.toMatchObject({ code: 'INVALID_ENVELOPE' })
  })
  it('OWN-ACT-W-02 the page is public, linked from the sign-in page, the approved status and the receipt; the sign-in form takes the username', () => {
    expect(src('router/index.js')).toMatch(/path: '\/owner\/activate', name: 'owner-activate'.*public: true/)
    expect(src('views/SignInView.vue')).toContain("name: 'owner-activate'")
    expect(src('views/RegistrationStatusView.vue')).toMatch(/result\.status === 'APPROVED'[\s\S]*owner-activate/)
    expect(src('pages/RegistrationIntakePage.vue')).toContain('data-receipt-activate-hint')
    expect(src('components/auth/SignInForm.vue')).toContain('route.query.u')
  })
  it('OWN-ACT-W-03 the page checks what the server checks: receipt shape, Thai phone, 12–128 characters', async () => {
    const be = await import('../../backend/core/src/use-cases/owner-activate.mjs')
    const page = src('views/OwnerActivateView.vue')
    expect(page).toContain('password.value.length >= 12 && password.value.length <= 128')
    expect(page).toContain(String(be.MISS))
    for (const phone of ['0812345678', '+66812345678', '021234567']) expect(be.thaiPhone(phone)).not.toBeNull()
    expect(page).toContain('storedPhone(phone.value)') // the shared Thai phone rule (PhonePolicy, one with the core)
  })
})
