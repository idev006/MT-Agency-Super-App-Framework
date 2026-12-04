// Operations that change no business data (a read may still append an access-audit row, which the log policy governs):
// the only ones the API client may send twice after a network or gateway failure (core-api-client.js). Every name is
// checked against the core's DTO gate in tests/operation-payload-contract.test.js.
export const READ_ONLY_OPERATIONS = Object.freeze(new Set([
  'system.health', 'system.config.get', 'auth.session',
  'users.list', 'organizations.list', 'campaigns.list', 'campaigns.validate', 'references.registration',
  'registrations.listPending', 'registrations.detail', 'registrations.photo',
  'vehicles.lookup', 'vehicles.detail', 'vehicles.history', 'vehicles.listMine', 'vehicles.list', 'vehicles.photo',
  'contacts.read', 'changes.listPending', 'changes.listMine',
  'qr.resolve', 'qr.history', 'photos.list',
  'retention.listDue', 'retention.jobStatus', 'retention.listExecutable', 'audit.query',
  'audit.userActivity', 'audit.verifyActivityReport', // UC-ADMIN-13; the report itself is not retried (heavy, writes its hash)
]))
