import { safeDriveImageUrl } from '../media/drive-image-url.js'
import { toPhotoPolicy } from '../../domain/media/photo-policy.js'
import { stickerOf, toSticker, toStickerList } from '../../domain/reference/sticker-categories.js'
const READ_CONTACT = 'vehicle.contact.read'
const READ_PHOTOS = 'vehicle.photos.read'
const READ_HISTORY = 'vehicle.history.read'

export class VehicleSearchContractError extends Error {
  constructor(message = 'Vehicle search response does not match the contract') {
    super(message)
    this.name = 'VehicleSearchContractError'
    this.code = 'INVALID_VEHICLE_RESPONSE'
    this.requestId = ''
  }
}

function requiredText(value) {
  if (typeof value !== 'string' || !value.trim()) throw new VehicleSearchContractError()
  return value.trim()
}

function optionalText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

function mapContacts(value, allowed) {
  if (!allowed || !Array.isArray(value)) return []
  return value.map((item) => ({
    name: requiredText(item?.name),
    phone: optionalText(item?.phone),
    relationship: optionalText(item?.relationship),
    isPrimary: item?.isPrimary === true,
    verifiedAt: optionalText(item?.verifiedAt),
  }))
}

function mapPhotos(value, allowed) {
  if (!allowed || !Array.isArray(value)) return []
  return value.map((item) => ({
    photoId: requiredText(item?.photoId),
    slot: requiredText(item?.slot),
    mimeType: optionalText(item?.mimeType),
    createdAt: optionalText(item?.createdAt),
    thumbUrl: safeDriveImageUrl(item?.thumbUrl), // VC-ADR-050 PR B: loaded straight from Drive ('' → the audited API path)
    fullUrl: safeDriveImageUrl(item?.fullUrl),
  }))
}

export function mapVehicleResponse(value, permissions) {
  if (value === null) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new VehicleSearchContractError()
  return {
    vehicleId: requiredText(value.vehicleId),
    plate: requiredText(value.plate),
    province: requiredText(value.province),
    status: requiredText(value.status),
    vehicleType: optionalText(value.vehicleType),
    plateType: optionalText(value.plateType),
    brand: optionalText(value.brand),
    model: optionalText(value.model),
    color: optionalText(value.color),
    stickerCategory: optionalText(value.stickerCategory),
    // VC-ADR-038: resolved person type / sticker (backend ≥0.9.33) + the ACTIVE types to choose from
    sticker: toSticker(value.sticker) || stickerOf(optionalText(value.stickerCategory)),
    stickerCategories: toStickerList(value.stickerCategories),
    // Backend ≥0.9.14: Thai labels for reference codes ('' when unknown → the UI shows the code).
    labels: Object.freeze({
      vehicleType: optionalText(value.labels?.vehicleType),
      color: optionalText(value.labels?.color),
      plateType: optionalText(value.labels?.plateType),
    }),
    // R7: facts for the decision-support detail page (backend ≥0.9.16; empty when absent).
    organization: Object.freeze({ id: optionalText(value.organization?.id), name: optionalText(value.organization?.name) }),
    registeredAt: optionalText(value.registeredAt),
    updatedAt: optionalText(value.updatedAt),
    qr: Object.freeze({ known: typeof value.qr?.active === 'boolean', active: value.qr?.active === true, issuedAt: optionalText(value.qr?.issuedAt) }),
    contacts: mapContacts(value.contacts, permissions.has(READ_CONTACT)),
    photos: mapPhotos(value.photos, permissions.has(READ_PHOTOS)),
    // VC-ADR-055: the photo rules in force (backend ≥0.9.64, photo readers only; null otherwise)
    photoPolicy: permissions.has(READ_PHOTOS) ? toPhotoPolicy(value.photoPolicy) : null,
  }
}

export function mapVehicleHistory(value) {
  if (!Array.isArray(value)) throw new VehicleSearchContractError()
  return value.map((item) => ({
    id: requiredText(item?.audit_id),
    action: requiredText(item?.action),
    summary: optionalText(item?.redacted_summary),
    occurredAt: requiredText(item?.created_at),
  }))
}

// VC-ADR-087: several / no vehicles for a partial search → {candidates, total, truncated} (no contacts in it)
function isCandidateList(value) {
  return Boolean(value) && typeof value === 'object' && Array.isArray(value.candidates)
}

export function mapCandidates(value) {
  if (!Number.isInteger(value?.total) || value.total < 0) throw new VehicleSearchContractError()
  return {
    candidates: value.candidates.map((item) => Object.freeze({
      vehicleId: requiredText(item?.vehicleId),
      plate: requiredText(item?.plate),
      province: requiredText(item?.province),
      brand: optionalText(item?.brand),
      model: optionalText(item?.model),
      color: optionalText(item?.color),
      colorLabel: optionalText(item?.colorLabel),
      vehicleType: optionalText(item?.vehicleType),
      vehicleTypeLabel: optionalText(item?.vehicleTypeLabel),
    })),
    total: value.total,
    truncated: value.truncated === true,
  }
}

const text = (value) => String(value || '').trim()

// criteria: {plate, province} (the exact lookup, as before) · {query} (the partial search) · both: the exact lookup
// first and the partial search only when it finds nothing ("กท 1234" may be stored as "1กท1234")
async function lookupOnce(callOperation, criteria, signal) {
  const query = text(criteria?.query)
  if (query && !(text(criteria?.plate) && text(criteria?.province))) return callOperation('vehicles.lookup', { query }, { signal })
  const exact = await callOperation('vehicles.lookup', { plate: text(criteria?.plate), province: text(criteria?.province) }, { signal })
  return exact.data === null && query ? callOperation('vehicles.lookup', { query }, { signal }) : exact
}

export function createCoreVehicleSearchRepository({ callOperation }) {
  if (typeof callOperation !== 'function') throw new TypeError('callOperation is required')

  return Object.freeze({
    async lookup(criteria, { permissions = [], signal } = {}) {
      const permissionSet = new Set(permissions)
      const lookup = await lookupOnce(callOperation, criteria, signal)
      if (isCandidateList(lookup.data)) {
        return { vehicle: null, history: [], ...mapCandidates(lookup.data), requestIds: { lookup: lookup.requestId } }
      }
      const vehicle = mapVehicleResponse(lookup.data, permissionSet)
      if (!vehicle) {
        return { vehicle: null, history: [], requestIds: { lookup: lookup.requestId } }
      }

      let history = []
      let historyRequestId = ''
      // P2/P1.3: backend ≥0.9.14 embeds history in the lookup (one round trip instead of two,
      // and it includes the registration events). Older backends: fall back to vehicles.history.
      if (permissionSet.has(READ_HISTORY) && Array.isArray(lookup.data?.history)) {
        history = mapVehicleHistory(lookup.data.history)
        historyRequestId = lookup.requestId
      } else if (permissionSet.has(READ_HISTORY)) {
        const response = await callOperation('vehicles.history', { vehicleId: vehicle.vehicleId }, { signal })
        history = mapVehicleHistory(response.data)
        historyRequestId = response.requestId
      }

      return {
        vehicle,
        history,
        requestIds: { lookup: lookup.requestId, history: historyRequestId },
      }
    },
  })
}
