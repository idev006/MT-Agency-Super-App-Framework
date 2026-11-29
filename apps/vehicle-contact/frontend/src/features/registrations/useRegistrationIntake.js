import { computed, ref, unref } from 'vue'
import { assertRegistrationIntakeRepository } from '../../application/registrations/registration-intake-port.js'
import { sourceImageProblem } from '../../domain/media/photo-source.js'
import { photoPolicyOrDefault } from '../../domain/media/photo-policy.js'

export const REGISTRATION_PHOTO_SLOTS = Object.freeze([
  { id: 'FRONT', label: 'ด้านหน้า' }, { id: 'REAR', label: 'ด้านหลัง' },
  { id: 'LEFT', label: 'ด้านซ้าย' }, { id: 'RIGHT', label: 'ด้านขวา' },
  { id: 'FRONT_ANGLE', label: 'มุมเฉียงด้านหน้า' },
])
const UNCERTAIN = new Set(['TIMEOUT', 'NETWORK_ERROR'])

// R4: checked when the photo is picked, so the user learns at once (same rules as upload).
// Photos are compressed on the device before upload (see image-compress.js), so any phone photo
// up to 25 MB is accepted here.
export function imageFileProblem(file) {
  return sourceImageProblem(file)
}

const missingCompress = () => Promise.reject(new TypeError('useRegistrationIntake needs compress (photo processor)'))
// compress: the photo processor's compress (application/media/photo-processor-port.js; the page injects it, tests pass a fake)
export function useRegistrationIntake({ repository, permissions, compress = missingCompress }) {
  const source = assertRegistrationIntakeRepository(repository)
  const phase = ref('idle')
  const failure = ref(null)
  const campaign = ref(null)
  const uploaded = ref({})
  const result = ref(null)
  const idempotencyKey = ref('')
  // R4: the exact submission behind the current idempotency key. After an uncertain outcome the
  // only safe action is to resend THIS payload with THIS key: the backend replays the committed
  // winner, while a changed payload under the same key is refused (IDEMPOTENCY_CONFLICT).
  const lastSubmission = ref(null)
  const locked = computed(() => phase.value === 'uncertain')
  // VC-ADR-055: the photo rules of the campaign's system (from campaigns.validate); the defaults until validated
  const photoPolicy = computed(() => photoPolicyOrDefault(campaign.value?.photoPolicy))
  const canReceive = computed(() => {
    const values = Array.isArray(unref(permissions)) ? unref(permissions) : []
    return values.includes('vehicle.registration.approve')
  })

  function capture(error, write = false) {
    failure.value = { code: error?.code || 'UNEXPECTED_ERROR', requestId: error?.requestId || '' }
    phase.value = error?.code === 'FORBIDDEN' ? 'forbidden'
      : error?.code === 'UNAUTHENTICATED' ? 'unauthenticated'
        : write && UNCERTAIN.has(error?.code) ? 'uncertain' : 'error'
  }

  async function validateCampaign(campaignToken) {
    phase.value = 'validating'; failure.value = null; campaign.value = null
    try { campaign.value = { ...(await source.validateCampaign(campaignToken)), token: campaignToken }; phase.value = 'ready'; return true }
    catch (error) { capture(error); return false }
  }

  async function submit({ campaignToken, fields, files }) {
    if (!canReceive.value) { phase.value = 'forbidden'; return false }
    result.value = null; failure.value = null
    lastSubmission.value = { campaignToken, fields: { ...fields }, files: { ...files } }
    try {
      if (!campaign.value?.valid || campaign.value.token !== campaignToken) {
        campaign.value = { ...(await source.validateCampaign(campaignToken)), token: campaignToken }
      }
      phase.value = 'uploading'
      // P2 (E2E 2026-11-24): uploads ran one after another (≈7–9 s each, ≈46 s total live). They
      // are independent, so they now run in parallel. Each success is kept, so a retry only resends
      // the slots that failed.
      const pending = REGISTRATION_PHOTO_SLOTS.filter((slot) => uploaded.value[slot.id]?.file !== files[slot.id])
      const outcomes = await Promise.allSettled(pending.map(async (slot) => {
        const { base64Image, mimeType } = await compress(files[slot.id], photoPolicy.value)
        const photo = await source.uploadPhoto({ campaignToken, slot: slot.id, base64Image, mimeType })
        uploaded.value = { ...uploaded.value, [slot.id]: { file: files[slot.id], photoId: photo.photoId } }
      }))
      const failed = outcomes.find((outcome) => outcome.status === 'rejected')
      if (failed) throw failed.reason
      phase.value = 'submitting'
      if (!idempotencyKey.value) idempotencyKey.value = globalThis.crypto?.randomUUID?.() || `web-${Date.now()}`
      result.value = await source.submit({
        campaignToken, ...fields,
        photos: REGISTRATION_PHOTO_SLOTS.map((slot) => ({ slot: slot.id, photoId: uploaded.value[slot.id].photoId })),
        idempotencyKey: idempotencyKey.value,
      })
      phase.value = 'success'; uploaded.value = {}; idempotencyKey.value = ''; lastSubmission.value = null
      return true
    } catch (error) { capture(error, ['uploading', 'submitting'].includes(phase.value)); return false }
  }

  async function retrySame() {
    if (!lastSubmission.value || !idempotencyKey.value) return false
    const { campaignToken, fields, files } = lastSubmission.value
    return submit({ campaignToken, fields, files })
  }

  return { phase, failure, campaign, uploaded, result, canReceive, locked, photoPolicy, validateCampaign, submit, retrySame,
    // keepCampaign: "next vehicle, same campaign" skips a second validation round trip.
    reset: ({ keepCampaign = false } = {}) => { phase.value = keepCampaign && campaign.value?.valid ? 'ready' : 'idle'; failure.value = null; if (!keepCampaign) campaign.value = null; uploaded.value = {}; result.value = null; idempotencyKey.value = ''; lastSubmission.value = null } }
}
