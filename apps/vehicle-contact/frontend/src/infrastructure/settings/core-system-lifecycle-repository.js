// VC-ADR-068 B5: the 7 data-owner operations of the core (system.lifecycle.* + system.ownerEmail.*). Passwords and codes
// go straight into the call and are never kept here; the answers are checked against the contract.
import { toLifecyclePreview, toLifecycleRun } from '../../domain/settings/system-mode.js'
import { toRestorePreview } from '../../domain/settings/restore-all.js'

export class SystemLifecycleContractError extends Error {
  constructor() {
    super('System lifecycle response does not match the contract')
    this.name = 'SystemLifecycleContractError'
    this.code = 'INVALID_SYSTEM_LIFECYCLE_RESPONSE'
  }
}
export const RESTORE_PLAN_TIMEOUT_MS = 58_000
const need = (value) => { if (!value) throw new SystemLifecycleContractError(); return value }
const str = (v) => (typeof v === 'string' ? v : '')
const ids = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : [])

export function createCoreSystemLifecycleRepository({ callOperation }) {
  if (typeof callOperation !== 'function') throw new TypeError('callOperation is required')
  const data = async (operation, payload, options) => (await callOperation(operation, payload, options)).data
  return Object.freeze({
    async preview({ kind, signal } = {}) {
      return need(toLifecyclePreview(await data('system.lifecycle.preview', { kind }, { signal })))
    },
    // VC-ADR-078 PR 5 (UC-ADMIN-10): the whole-system restore uses the same 4 steps with kind RESTORE + the set
    async restoreAllPreview({ setId, signal } = {}) {
      // live 2026-12-03: the plan reads every file of the set through the Drive bridge — wait up to the core's 60 s
      return need(toRestorePreview(await data('system.lifecycle.preview', { kind: 'RESTORE', setId }, { signal, timeoutMs: RESTORE_PLAN_TIMEOUT_MS })))
    },
    async requestCode({ kind, planDigest, password, setId }) {
      const d = need(await data('system.lifecycle.requestCode', { kind, planDigest, password, ...(kind === 'RESTORE' ? { setId } : {}) }))
      return { expiresAt: need(str(d.expiresAt)), maskedEmail: str(d.maskedEmail) }
    },
    async start({ kind, planDigest, confirmation, code, demoPassword, setId }) {
      const payload = { kind, planDigest, confirmation, code, ...(kind === 'DEMO' ? { demoPassword } : {}), ...(kind === 'RESTORE' ? { setId } : {}) }
      const d = need(await data('system.lifecycle.start', payload))
      return { runId: need(str(d.runId)) }
    },
    // VC-ADR-082 (UC-ADMIN-11): back up now — the run is followed with status like the others
    async backupNow() {
      const d = need(await data('system.backup.now', { confirm: true }))
      return { runId: need(str(d.runId)) }
    },
    async status({ runId, signal }) {
      return need(toLifecycleRun(await data('system.lifecycle.status', { runId }, { signal })))
    },
    async ownerEmail({ signal } = {}) {
      const d = need(await data('system.ownerEmail.get', {}, { signal }))
      return { isSet: d.isSet === true, maskedEmail: str(d.maskedEmail) }
    },
    async requestEmailChange({ password, newEmail }) {
      const d = need(await data('system.ownerEmail.requestChange', { password, newEmail }))
      return { expiresAt: need(str(d.expiresAt)), maskedOld: str(d.maskedOld), maskedNew: str(d.maskedNew) }
    },
    async confirmEmailChange({ oldCode, newCode }) {
      const d = need(await data('system.ownerEmail.confirmChange', { oldCode, newCode }))
      return { maskedEmail: str(d.maskedEmail) }
    },
    // VC-ADR-078 PR 3 (UC-ADMIN-08): the nightly backup sets, read only (data owner)
    async backupList({ signal } = {}) {
      const d = need(await data('system.backup.list', {}, { signal }))
      if (!Array.isArray(d.sets) || !Array.isArray(d.tables)) throw new SystemLifecycleContractError()
      return { sets: d.sets.map((x) => ({ date: need(str(x.date)), complete: x.complete === true, files: Number(x.files) || 0, bytes: Number(x.bytes) || 0 })),
        tables: d.tables.map(str).filter(Boolean), keep: Number(d.keep) || 0, restorable: Array.isArray(d.restorable) ? d.restorable.map(str).filter(Boolean) : [] }
    },
    async backupCompare({ date, table, signal }) {
      const d = need(await data('system.backup.compare', { date, table }, { signal }))
      const n = (k) => { if (!Number.isInteger(d[k])) throw new SystemLifecycleContractError(); return d[k] }
      return { table: need(str(d.table)), verified: d.verified === true,
        problems: Array.isArray(d.problems) ? d.problems.map((x) => ({ file: str(x.file), code: str(x.code) })) : [],
        backupRows: n('backupRows'), currentRows: n('currentRows'), same: n('same'), changed: n('changed'), missingNow: n('missingNow'), newSince: n('newSince'),
        samples: { changed: ids(d.samples?.changed), missingNow: ids(d.samples?.missingNow) } }
    },
    // VC-ADR-078 PR 4 (UC-ADMIN-09): put chosen rows back — a read-only plan first, then the write with the password
    async restorePreview({ date, table, ids: list }) {
      const d = need(await data('system.backup.restorePreview', { date, table, ids: list }))
      if (!Array.isArray(d.rows) || !Number.isInteger(d.writes)) throw new SystemLifecycleContractError()
      return { planDigest: need(str(d.planDigest)), writes: d.writes, conflicts: Number(d.conflicts) || 0,
        rows: d.rows.map((r) => ({ table: str(r.table), id: str(r.id), action: str(r.action), conflict: r.conflict === true })) }
    },
    async restoreRows({ date, table, ids: list, planDigest, password }) {
      const d = need(await data('system.backup.restoreRows', { date, table, ids: list, planDigest, password }))
      if (!Number.isInteger(d.restored)) throw new SystemLifecycleContractError()
      return { restored: d.restored, created: Number(d.created) || 0, replaced: Number(d.replaced) || 0, auditId: str(d.auditId) }
    },
  })
}
