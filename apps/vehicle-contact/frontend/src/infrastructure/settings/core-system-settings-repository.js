import { DEFAULT_STICKER_CATEGORIES, toSticker, toStickerList } from '../../domain/reference/sticker-categories.js'
import { toLogCounts, toLogPolicy } from '../../domain/settings/log-policy.js'
import { toPhotoPolicy } from '../../domain/media/photo-policy.js'
import { toSystemLifecycle } from '../../domain/settings/system-lifecycle.js'
import { toNightlyRun } from '../../domain/settings/nightly-run.js'
import { toRejectedDays } from '../../domain/settings/rejected-retention.js'
import { DATA_LIFECYCLE_KEY, toDataLifecycle } from '../../domain/settings/data-lifecycle.js'
import { LIFECYCLE_LIMITS_KEY, toLifecycleLimits } from '../../domain/settings/lifecycle-limits.js'
import { STICKER_PRINT_KEY, stickerPrintPayload, toStickerPrint } from '../../domain/qr/sticker-print.js'
import { PUBLIC_REGISTRATION_KEY, toPublicRegistration } from '../../domain/settings/public-registration.js'

const MAX_RESET_CALLS = 60 // 60 x ~35 s of deleting: far beyond any DEV data set
export class SystemSettingsContractError extends Error {
  constructor() {
    super('System settings response does not match the contract')
    this.name = 'SystemSettingsContractError'
    this.code = 'INVALID_SYSTEM_SETTINGS_RESPONSE'
    this.requestId = ''
  }
}

function mapSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SystemSettingsContractError()
  const parse = (input, max, { optional = false } = {}) => {
    if (optional && input === null) return null
    const result = Number(input)
    if (!Number.isSafeInteger(result) || result < 1 || result > max) throw new SystemSettingsContractError()
    return result
  }
  return Object.freeze({
    idleTimeoutMinutes: parse(value.idle_timeout_minutes, 480),
    retentionDays: parse(value.retention_days, 3650, { optional: true }),
    // VC-ADR-038: person types + sticker colours (backend ≥0.9.33; the defaults before that)
    stickerCategories: Array.isArray(value.sticker_categories) ? toStickerList(value.sticker_categories) : DEFAULT_STICKER_CATEGORIES.map(toSticker),
    // VC-ADR-040: which logs are kept and for how long (backend ≥0.9.35; null before that → the card is hidden)
    logPolicy: toLogPolicy(value.log_policy),
    logCounts: toLogCounts(value.log_counts),
    // VC-ADR-049/055: the photo rules (backend ≥0.9.54; null before that → the card is hidden)
    photoPolicy: toPhotoPolicy(value.photo_policy),
    // VC-ADR-063: init (UC-ADMIN-05) / test-data reset (UC-ADMIN-04) state (backend ≥0.9.78; null before that)
    systemLifecycle: toSystemLifecycle(value.systemLifecycle),
    // VC-ADR-065: days a rejected request is kept (backend ≥0.9.81; null before that → the card is hidden)
    rejectedRequestDays: toRejectedDays(value.rejected_request_days),
    // VC-ADR-073: pending requests expire (backend ≥0.9.104; null before that → the card is hidden)
    dataLifecycle: toDataLifecycle(value[DATA_LIFECYCLE_KEY]),
    // VC-ADR-068: the Init press limits (backend ≥0.9.89; null before that → the card is hidden)
    lifecycleLimits: toLifecycleLimits(value[LIFECYCLE_LIMITS_KEY]),
    // VC-ADR-070: sticker sizes + print-shop profiles (backend ≥0.9.91; null before that → the card is hidden)
    stickerPrint: value[STICKER_PRINT_KEY] ? toStickerPrint(value[STICKER_PRINT_KEY]) : null,
    // VC-ADR-071: the public registration path (backend >= 0.9.95; null before that → the card is hidden)
    publicRegistration: toPublicRegistration(value[PUBLIC_REGISTRATION_KEY]),
    // VC-ADR-089 M2: when the nightly job last ran (backend >= 0.9.129; null before that → nothing shown)
    nightlyRun: toNightlyRun(value.nightlyRun),
  })
}

export function createCoreSystemSettingsRepository({ callOperation }) {
  if (typeof callOperation !== 'function') throw new TypeError('callOperation is required')
  return Object.freeze({
    async get({ signal } = {}) {
      const response = await callOperation('system.config.get', {}, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    async update({ idleTimeoutMinutes, retentionDays, signal }) {
      const values = { idle_timeout_minutes: idleTimeoutMinutes, retention_days: retentionDays }
      const response = await callOperation('system.config.update', { values }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    // VC-ADR-039 system reset (system.reset): preview counts, then execute with phrase + password + plan digest
    async resetPreview({ keepUsers = true, keepCampaigns = false, signal } = {}) {
      const response = await callOperation('system.reset.preview', { keepUsers, keepCampaigns }, { signal })
      const d = response.data
      if (!d || typeof d.planDigest !== 'string' || typeof d.phrase !== 'string') throw new SystemSettingsContractError()
      const counts = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([, n]) => Number.isSafeInteger(n)))
      return { phrase: d.phrase, planDigest: d.planDigest, deleteByTable: counts(d.deleteByTable), keptByTable: counts(d.keptByTable),
        deleteTotal: Number(d.deleteTotal) || 0, driveFiles: Number(d.driveFiles) || 0 }
    },
    // paged reset (VC-ADR-060): the core deletes for ~35 s per call and answers more:true until done — call again with the
    // same values (at most MAX_RESET_CALLS times); onProgress(deletedSoFar) lets the page show the count
    async resetExecute({ confirmation, password, planDigest, keepUsers = true, keepCampaigns = false, onProgress = () => {} }) {
      let d
      for (let call = 0; call < MAX_RESET_CALLS; call++) {
        const response = await callOperation('system.reset.execute', { confirmation, password, planDigest, keepUsers, keepCampaigns })
        d = response.data
        if (!d || !Number.isSafeInteger(d.deleted)) throw new SystemSettingsContractError()
        onProgress(d.deleted)
        if (d.more !== true) break
      }
      if (d.more === true) throw Object.assign(new Error('RESET_NOT_FINISHED'), { code: 'RESET_NOT_FINISHED' })
      return { deleted: d.deleted, drive: { status: String(d.drive?.status || ''), trashed: Number(d.drive?.trashed) || 0, more: d.drive?.more === true } }
    },
    async updateLogPolicy({ policy, signal }) {
      const list = policy.map(({ code, enabled, days }) => ({ code, enabled, days }))
      const response = await callOperation('system.config.update', { values: { log_policy: list } }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    async updatePhotoPolicy({ policy, signal }) {
      const { maxSide, quality, maxBytes, thumbSide, minSide, orientation } = policy
      const response = await callOperation('system.config.update', { values: { photo_policy: { maxSide, quality, maxBytes, thumbSide, minSide, orientation } } }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    async updateLifecycleLimits({ limits, signal }) {
      const { demoPerDay, demoGapMinutes, productionPerDay, realUseGapMinutes } = limits
      const response = await callOperation('system.config.update', { values: { [LIFECYCLE_LIMITS_KEY]: { demoPerDay, demoGapMinutes, productionPerDay, realUseGapMinutes } } }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    async updateStickerPrint({ value, signal }) {
      const response = await callOperation('system.config.update', { values: { [STICKER_PRINT_KEY]: stickerPrintPayload(value) } }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    async updatePublicRegistration({ value, signal }) {
      const { enabled, perIpPerHour, perIpPerDay, noticeText } = value
      const response = await callOperation('system.config.update', { values: { [PUBLIC_REGISTRATION_KEY]: { enabled, perIpPerHour, perIpPerDay, noticeText } } }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    async updateDataLifecycle({ value, signal }) {
      const { pendingExpireEnabled, pendingExpireDays, approvedTrimEnabled, approvedTrimDays, cancelledDeleteEnabled } = value
      const response = await callOperation('system.config.update', { values: { [DATA_LIFECYCLE_KEY]: { pendingExpireEnabled, pendingExpireDays, approvedTrimEnabled, approvedTrimDays, cancelledDeleteEnabled } } }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    async updateRejectedDays({ days, signal }) {
      const response = await callOperation('system.config.update', { values: { rejected_request_days: days } }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
    async updateStickerCategories({ categories, signal }) {
      const list = categories.map(({ code, label, colour, hex, size, active }) => ({ code, label, colour, hex, size, active }))
      const response = await callOperation('system.config.update', { values: { sticker_categories: list } }, { signal })
      return { settings: mapSettings(response.data), requestId: response.requestId }
    },
  })
}
