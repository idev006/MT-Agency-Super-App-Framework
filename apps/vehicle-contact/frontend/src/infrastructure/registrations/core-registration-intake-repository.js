import { toPhotoPolicy } from '../../domain/media/photo-policy.js'

export class RegistrationIntakeContractError extends Error {
  constructor() {
    super('Registration intake response does not match the contract')
    this.name = 'RegistrationIntakeContractError'
    this.code = 'INVALID_ENVELOPE'
    this.requestId = ''
  }
}

function text(value) {
  if (typeof value !== 'string' || !value) throw new RegistrationIntakeContractError()
  return value
}

export function createCoreRegistrationIntakeRepository({ callPublicOperation }) {
  if (typeof callPublicOperation !== 'function') throw new TypeError('callPublicOperation is required')
  return Object.freeze({
    async validateCampaign(campaignToken) {
      const response = await callPublicOperation('campaigns.validate', { campaignToken })
      if (response.data?.valid !== true) throw new RegistrationIntakeContractError()
      // VC-ADR-038: the person types the registrant can choose from (ACTIVE only; [] from an older backend)
      const stickerCategories = (Array.isArray(response.data.stickerCategories) ? response.data.stickerCategories : [])
        .filter((c) => typeof c?.code === 'string' && typeof c?.label === 'string').map((c) => Object.freeze({ code: c.code, label: c.label }))
      // VC-ADR-055: the photo rules the device applies (null from an older backend → the defaults)
      // VC-ADR-071: the public path also gets the campaign name, the end, the notice and the reference lists (no session)
      const d = response.data, refs = d.references && typeof d.references === 'object' ? d.references : null
      const publicPart = d.publicIntake === true && refs ? {
        campaignName: typeof d.campaignName === 'string' ? d.campaignName : '', endsAt: typeof d.endsAt === 'string' ? d.endsAt : '',
        noticeText: typeof d.noticeText === 'string' ? d.noticeText : '',
        references: { mode: String(refs.mode || 'LEGACY'), version: typeof refs.version === 'string' ? refs.version : '', lists: refs.lists && typeof refs.lists === 'object' ? refs.lists : {},
          organizations: Array.isArray(refs.organizations) ? refs.organizations : [] },
      } : {}
      return { campaignId: text(response.data.campaignId), valid: true, publicIntake: d.publicIntake === true, stickerCategories, photoPolicy: toPhotoPolicy(response.data.photoPolicy), requestId: response.requestId, ...publicPart }
    },
    async uploadPhoto({ campaignToken, slot, base64Image, mimeType }) {
      const response = await callPublicOperation('photos.upload', { campaignToken, slot, base64Image, mimeType })
      if (response.data?.slot !== slot) throw new RegistrationIntakeContractError()
      return { photoId: text(response.data.photoId), slot, requestId: response.requestId }
    },
    // VC-ADR-071 PR 3 (UC-REG-04): the status only (public; receipt + the last 4 phone digits)
    async checkStatus({ receiptCode, phoneLast4 }) {
      const response = await callPublicOperation('registrations.status', { receiptCode, phoneLast4 })
      const d = response.data
      if (!d || !['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED'].includes(d.status)) throw new RegistrationIntakeContractError()
      return { receiptCode: text(d.receiptCode), status: d.status, submittedAt: typeof d.submittedAt === 'string' ? d.submittedAt : '',
        reviewedAt: typeof d.reviewedAt === 'string' ? d.reviewedAt : '', reason: typeof d.reason === 'string' ? d.reason : '' }
    },
    // VC-ADR-086 PR 2 (UC-OWNER-02): the owner opens his own account / sets a new password (public; receipt + contact phone)
    async activateOwner({ receiptCode, phone, newPassword }) {
      const response = await callPublicOperation('owners.activate', { receiptCode, phone, newPassword })
      const d = response.data
      if (!d || typeof d.created !== 'boolean' || typeof d.linked !== 'boolean') throw new RegistrationIntakeContractError()
      return { username: text(d.username), created: d.created, linked: d.linked }
    },
    async submit(payload) {
      const response = await callPublicOperation('registrations.submit', payload)
      if (!response.data || response.data.status !== 'PENDING_APPROVAL') throw new RegistrationIntakeContractError()
      return {
        requestId: text(response.data.requestId),
        vehicleId: text(response.data.vehicleId),
        status: response.data.status,
        receiptCode: typeof response.data.receiptCode === 'string' ? response.data.receiptCode : '', // VC-ADR-071
        responseRequestId: response.requestId,
      }
    },
  })
}
