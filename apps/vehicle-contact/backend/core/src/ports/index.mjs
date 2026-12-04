// Ports (VC-ADR-046 / NODE_CORE_ARCHITECTURE §3): what the use cases need from the outside, as interfaces only.
// Adapters implement them; use cases import nothing else from outside the domain. All methods return promises.
export const PORTS = Object.freeze({
  // the legacy engine answers operations the core has not ported yet (phase 1–8)
  // photo files (owner's Drive through the GAS bridge, VC-ADR-034)
  MediaStore: ['upload', 'read', 'trash', 'trashAll', 'list', 'organize', 'stat'], // upload(base64, mime) -> {storageRef}; read(ref) -> {base64Image, mime_type}; trash(ref) -> boolean;
  //   list(pageToken|null) -> {files: [{id, createdMs, trashed}], nextPageToken|null} (housekeeping, phase 2c)
  //   organize({folderId, path, files}) -> {folderId}; stat(refs) -> {files: [{id, exists, trashed, mime, size}]} (VC-ADR-050)
  // printable reports (UC-ADMIN-13 PR 2, VC-ADR-090): activityReport(model) -> {base64, size, pages, sha256} (a PDF; sha256 = hex of the bytes)
  ReportRenderer: ['activityReport', 'vehicleAccessReport'],
});

// Fails fast when an adapter does not implement its port (used by the Integration Manager and the tests).
export function assertImplements(port, adapter) {
  const methods = PORTS[port];
  if (!methods) throw new Error('UNKNOWN_PORT:' + port);
  const missing = methods.filter(m => typeof adapter?.[m] !== 'function');
  if (missing.length) throw new Error(`PORT_NOT_IMPLEMENTED:${port}:${missing.join(',')}`);
  return adapter;
}
