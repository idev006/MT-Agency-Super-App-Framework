import { toMaintenance } from '../../domain/settings/maintenance.js'
import { assertSystemMaintenanceRepository } from '../../application/settings/system-maintenance-port.js'

// VC-ADR-083 (UC-ADMIN-12): status is public (the maintenance screen has no session); set / clear go with the session.
export class SystemMaintenanceContractError extends Error {
  constructor() {
    super('Maintenance response does not match the contract')
    this.name = 'SystemMaintenanceContractError'
    this.code = 'INVALID_MAINTENANCE_RESPONSE'
    this.requestId = ''
  }
}
const read = (result) => { const m = toMaintenance(result?.data); if (!m) throw new SystemMaintenanceContractError(); return m }

export function createCoreSystemMaintenanceRepository({ callPublicOperation, callOperation }) {
  return assertSystemMaintenanceRepository({
    async status() { return read(await callPublicOperation('system.maintenance.status', {})) },
    async set({ startsAt, endsAt, message }) { return read(await callOperation('system.maintenance.set', { startsAt, endsAt, message })) },
    async clear() { return read(await callOperation('system.maintenance.clear', {})) },
  })
}
