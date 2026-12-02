import { computed, ref, unref } from 'vue'
import { assertRegistrationReviewRepository } from '../../application/registrations/registration-review-port.js'
import { isSearching, parseQueueSearch } from '../../domain/review/queue-search.js'

const WRITE_UNCERTAIN = new Set(['TIMEOUT', 'NETWORK_ERROR'])

export function useRegistrationReview({ repository, permissions }) {
  const source = assertRegistrationReviewRepository(repository)
  const phase = ref('idle')
  const actionPhase = ref('idle')
  const registrations = ref([])
  const selected = ref(null)
  const failure = ref(null)
  const page = ref(1)
  const pageSize = ref(10)
  const pagination = ref({ total: 0, page: 1, pageSize: 10, totalPages: 0 })
  const oneTimeQr = ref(null)
  const photoStates = ref({})
  const activePhotoId = ref('')
  // Photo bytes live in memory only; changing selection invalidates in-flight loads.
  let photoLoadToken = 0
  const canReview = computed(() => {
    const values = Array.isArray(unref(permissions)) ? unref(permissions) : []
    return values.includes('vehicle.registration.approve')
  })

  function capture(error, target) {
    failure.value = { code: error?.code || 'UNEXPECTED_ERROR', requestId: error?.requestId || '' }
    target.value = error?.code === 'FORBIDDEN' ? 'forbidden'
      : error?.code === 'UNAUTHENTICATED' ? 'unauthenticated'
        : WRITE_UNCERTAIN.has(error?.code) ? 'uncertain' : 'error'
  }

  // MASTER_PLAN phase 1.2: one search box — a receipt number or part of a plate (domain/review/queue-search.js)
  const search = ref('')
  const query = computed(() => parseQueueSearch(search.value))
  const searching = computed(() => isSearching(query.value))
  const truncated = ref(false)

  async function load() {
    if (!canReview.value) { phase.value = 'forbidden'; return false }
    phase.value = 'loading'; failure.value = null
    try {
      const result = await source.listPending({ page: page.value, pageSize: pageSize.value, ...query.value })
      truncated.value = result.truncated === true
      if (result.pagination.totalPages > 0 && page.value > result.pagination.totalPages) {
        page.value = result.pagination.totalPages
        return load()
      }
      registrations.value = result.registrations
      pagination.value = result.pagination
      phase.value = result.registrations.length ? 'success' : 'empty'
      return true
    } catch (error) { capture(error, phase); return false }
  }

  function resetPhotos() {
    photoLoadToken += 1
    photoStates.value = {}
    activePhotoId.value = ''
  }

  // VC-ADR-050 PR B: a photo with Drive links shows at once; the audited API path is the fallback (photoFailed)
  const photoOf = (photoId) => (selected.value?.application?.photos || []).find((photo) => photo.photoId === photoId)
  async function loadPhoto(photoId, { viaApi = false } = {}) {
    const requestId = selected.value?.requestId
    if (!requestId || !canReview.value) return
    const current = photoStates.value[photoId]
    if (current && (current.status === 'ready' || current.status === 'loading')) return
    const linked = photoOf(photoId)
    if (!viaApi && linked?.thumbUrl && linked?.fullUrl) {
      photoStates.value = { ...photoStates.value, [photoId]: { status: 'ready', dataUrl: linked.fullUrl, thumbUrl: linked.thumbUrl, viaLink: true } }
      return
    }
    const token = photoLoadToken
    photoStates.value = { ...photoStates.value, [photoId]: { status: 'loading' } }
    try {
      const { photo } = await source.photo({ requestId, photoId })
      if (token !== photoLoadToken) return
      photoStates.value = { ...photoStates.value, [photoId]: { status: 'ready', dataUrl: `data:${photo.mimeType};base64,${photo.base64Image}` } }
    } catch (error) {
      if (token !== photoLoadToken) return
      photoStates.value = { ...photoStates.value, [photoId]: { status: 'error', code: error?.code || 'UNEXPECTED_ERROR' } }
    }
  }

  // P2: the 5 evidence photos loaded one by one (≈30 s live); load them in parallel instead.
  // loadPhoto already ignores results that arrive after the selection changed.
  async function loadPhotos(photos) {
    await Promise.all(photos.map((photo) => loadPhoto(photo.photoId)))
  }

  function selectPhoto(photoId) {
    activePhotoId.value = photoId
    return loadPhoto(photoId)
  }

  function photoFailed(photoId) {
    if (!photoStates.value[photoId]?.viaLink) return
    const next = { ...photoStates.value }
    delete next[photoId]
    photoStates.value = next
    return loadPhoto(photoId, { viaApi: true })
  }

  function retryPhoto(photoId) {
    const next = { ...photoStates.value }
    delete next[photoId]
    photoStates.value = next
    return loadPhoto(photoId)
  }

  async function inspect(requestId) {
    if (!canReview.value) { phase.value = 'forbidden'; return false }
    phase.value = 'loading-detail'; failure.value = null
    try {
      selected.value = (await source.detail(requestId)).registration
      resetPhotos()
      const photos = Array.isArray(selected.value?.application?.photos) ? selected.value.application.photos : []
      if (photos.length) {
        activePhotoId.value = (photos.find((photo) => photo.slot === 'FRONT') || photos[0]).photoId
        const ordered = [...photos].sort((a, b) => (a.photoId === activePhotoId.value ? -1 : b.photoId === activePhotoId.value ? 1 : 0))
        void loadPhotos(ordered)
      }
      phase.value = 'success'
      return true
    } catch (error) { capture(error, phase); return false }
  }

  // R5: registrations.review is idempotent per (request, decision) — the backend replays an
  // APPLIED decision and returns the same deterministic QR token — so after an uncertain outcome
  // the safe action is to resend exactly the same decision, never a different one.
  const lastDecision = ref(null)

  async function review({ requestId, decision, platePhotoVerified = false, stickerCategory = '', reason = '' }) {
    if (!canReview.value) { actionPhase.value = 'forbidden'; return false }
    lastDecision.value = Object.freeze({ requestId, decision, platePhotoVerified, stickerCategory, reason })
    actionPhase.value = 'submitting'; failure.value = null; oneTimeQr.value = null
    try {
      const result = await source.review({ requestId, decision, platePhotoVerified, stickerCategory, reason })
      if (result.qrToken) oneTimeQr.value = Object.freeze({ token: result.qrToken, qrId: result.qrId, vehicleId: result.vehicleId })
      selected.value = null
      resetPhotos()
      lastDecision.value = null
      actionPhase.value = 'success'
      await load()
      return true
    } catch (error) { capture(error, actionPhase); return false }
  }

  return {
    phase, actionPhase, registrations, selected, failure, page, pageSize, pagination, oneTimeQr, canReview,
    photoStates, activePhotoId, search, query, searching, truncated,
    applySearch: (text) => { search.value = String(text ?? ''); page.value = 1; selected.value = null; resetPhotos(); return load() },
    clearSearch: () => { search.value = ''; page.value = 1; return load() },
    lastDecision, load, inspect, review, selectPhoto, retryPhoto, photoFailed,
    resendDecision: () => (lastDecision.value ? review(lastDecision.value) : Promise.resolve(false)),
    clearOneTimeQr: () => { oneTimeQr.value = null },
    clearSelection: () => { selected.value = null; resetPhotos() },
    changePage: (value) => { page.value = value; return load() },
    changePageSize: (value) => { pageSize.value = value; page.value = 1; return load() },
  }
}
