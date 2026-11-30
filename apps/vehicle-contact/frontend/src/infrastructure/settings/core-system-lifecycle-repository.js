// VC-ADR-068 B5: the 7 data-owner operations of the core (system.lifecycle.* + system.ownerEmail.*). Passwords and codes
// go straight into the call and are never kept here; the answers are checked against the contract.
import { toLifecyclePreview, toLifecycleRun } from '../../domain/settings/system-mode.js'

export class SystemLifecycleContractError extends Error {
  constructor() {
    super('System lifecycle response does not match the contract')
    this.name = 'SystemLifecycleContractError'
    this.code = 'INVALID_SYSTEM_LIFECYCLE_RESPONSE'
  }
}
const need = (value) => { if (!value) throw new SystemLifecycleContractError(); return value }
const str = (v) => (typeof v === 'string' ? v : '')

export function createCoreSystemLifecycleRepository({ callOperation }) {
  if (typeof callOperation !== 'function') throw new TypeError('callOperation is required')
  const data = async (operation, payload, options) => (await callOperation(operation, payload, options)).data
  return Object.freeze({
    async preview({ kind, signal } = {}) {
      return need(toLifecyclePreview(await data('system.lifecycle.preview', { kind }, { signal })))
    },
    async requestCode({ kind, planDigest, password }) {
      const d = need(await data('system.lifecycle.requestCode', { kind, planDigest, password }))
      return { expiresAt: need(str(d.expiresAt)), maskedEmail: str(d.maskedEmail) }
    },
    async start({ kind, planDigest, confirmation, code, demoPassword }) {
      const payload = { kind, planDigest, confirmation, code, ...(kind === 'DEMO' ? { demoPassword } : {}) }
      const d = need(await data('system.lifecycle.start', payload))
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
  })
}
