// UAT 2026-12-01 findings in the web app: F2 actor name in audit rows, F3 the remembered-account note on sign-in,
// F4 reject reasons (codes mirror the backend), F5 plate + province in the review queues, F8 colour names.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { REJECT_REASONS, rejectReasonLabel, validRejectReason } from '../src/domain/review/reject-reasons.js'
import { createCoreChangeReviewRepository } from '../src/infrastructure/vehicles/core-change-review-repository.js'
import { createCoreRegistrationReviewRepository } from '../src/infrastructure/registrations/core-registration-review-repository.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('UAT findings (web)', () => {
  it('UATW-01 the reject reasons mirror the backend list (codes, same order) and have Thai labels', () => {
    const backend = read('../../backend/core/src/lib/domain/policies/RejectReasons.js').match(/REJECT_REASONS = Object\.freeze\((\[[^\]]*\])\)/)[1]
    expect(REJECT_REASONS.map((r) => r.code)).toEqual(JSON.parse(backend.replace(/'/g, '"')))
    for (const r of REJECT_REASONS) expect(r.label).toMatch(/[ก-๙]/)
    expect(rejectReasonLabel('OTHER')).toBe('อื่น ๆ'); expect(validRejectReason('free text')).toBe(false)
  })
  it('UATW-02 the registration review sends the reason only with a reject; the queue maps plate + province', async () => {
    const calls = []
    const repo = createCoreRegistrationReviewRepository({ callOperation: async (op, payload) => {
      calls.push({ op, payload })
      if (op === 'registrations.listPending') return { data: { items: [{ requestId: 'r1', vehicleId: 'v1', submittedAt: 't', status: 'PENDING_APPROVAL', plate: 'กข1', provinceCode: '10' }], total: 1, page: 1, pageSize: 10, totalPages: 1 }, requestId: 'q' }
      return { data: { requestId: payload.requestId, status: payload.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED' }, requestId: 'q' }
    } })
    const list = await repo.listPending({ page: 1, pageSize: 10 })
    expect(list.registrations[0]).toMatchObject({ plate: 'กข1', provinceCode: '10' })
    await repo.review({ requestId: 'r1', decision: 'REJECT', reason: 'PHOTO_UNCLEAR' })
    expect(calls.at(-1).payload).toEqual({ requestId: 'r1', decision: 'REJECT', reason: 'PHOTO_UNCLEAR' })
    await repo.review({ requestId: 'r1', decision: 'APPROVE', platePhotoVerified: true, stickerCategory: 'NCO', reason: 'OTHER' })
    expect(calls.at(-1).payload).not.toHaveProperty('reason')
  })
  it('UATW-03 the change review sends the reason with a reject; the queue maps plate + province', async () => {
    const calls = []
    const repo = createCoreChangeReviewRepository({ callOperation: async (op, payload) => {
      calls.push({ op, payload })
      if (op === 'changes.listPending') return { data: { items: [{ requestId: 'c1', vehicleId: 'v1', submittedAt: 't', proposedDelta: {}, plate: 'กข2', provinceCode: '21' }], total: 1, page: 1, pageSize: 10, totalPages: 1 }, requestId: 'q' }
      return { data: { requestId: payload.requestId, status: payload.decision }, requestId: 'q' }
    } })
    expect((await repo.listPending()).changes[0]).toMatchObject({ plate: 'กข2', provinceCode: '21' })
    await repo.review({ requestId: 'c1', decision: 'REJECT', reason: 'INCOMPLETE' })
    expect(calls.at(-1).payload).toEqual({ requestId: 'c1', decision: 'REJECT', reason: 'INCOMPLETE' })
  })
  it('UATW-04 the pages ask for a reason before a reject, show the actor name, the colour name and the remembered account', () => {
    for (const page of ['../src/pages/RegistrationReviewPage.vue', '../src/pages/ChangeReviewPage.vue']) {
      const src = read(page)
      expect(src).toContain('data-reject-reason')
      expect(src).toContain(':disabled="!rejectReason" @click="requestDecision(\'REJECT\')"')
      expect(src).toContain('data-queue-plate')
    }
    expect(read('../src/pages/AuditReviewPage.vue')).toContain('row.actorName || row.actorId')
    expect(read('../src/pages/MyVehiclesPage.vue')).toContain('vehicle.colorLabel || vehicle.color')
    expect(read('../src/components/auth/SignInForm.vue')).toContain('data-other-account')
    expect(read('../src/pages/VehicleMaintenancePage.vue')).toContain('data-photo-replaced')
  })
})
