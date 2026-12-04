// VC-ADR-083 (UC-ADMIN-12): the maintenance window — status (public), set / clear (SYSTEM_ADMIN). Each answers the window
// as toMaintenance() gives it.
export function assertSystemMaintenanceRepository(repository) {
  for (const method of ['status', 'set', 'clear']) {
    if (typeof repository?.[method] !== 'function') throw new TypeError(`system maintenance repository must implement ${method}`)
  }
  return repository
}
