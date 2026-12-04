// the system.maintenance.* answers of the e2e mock API (VC-ADR-083, UC-ADMIN-12), split out of mock-api.js (file size).
// maint.window: {startsAt, endsAt, message} or null; maint.nonAdmin: the signed-in / signing-in user is NOT a SYSTEM_ADMIN,
// so inside the window every operation but the open ones answers MAINTENANCE_MODE (the server's gate, mocked).
import { MAINTENANCE_OPEN_OPS, maintenanceState, validateWindow } from '../../backend/core/src/lib/domain/policies/MaintenancePolicy.js'

export const createMaintenance = () => ({ window: null, nonAdmin: false })
const view = (maint) => ({ ...maintenanceState(maint.window, Date.now()), serverTime: new Date().toISOString() })

export function maintenanceHandlers({ maint, admin }) {
  return {
    'system.maintenance.status': () => view(maint),
    'system.maintenance.set': admin((p) => { try { maint.window = validateWindow(p, Date.now()) } catch (e) { return { error: e.message } } return view(maint) }),
    'system.maintenance.clear': admin(() => { maint.window = null; return view(maint) }),
  }
}

// a non-admin login is refused too (the server issues no session), so only the truly open operations answer
const OPEN = MAINTENANCE_OPEN_OPS.filter((o) => !['auth.login', 'auth.googleLogin'].includes(o))
export const maintenanceBlocks = (maint, op) => maint.nonAdmin && !OPEN.includes(op) && maintenanceState(maint.window, Date.now()).state === 'ACTIVE'
