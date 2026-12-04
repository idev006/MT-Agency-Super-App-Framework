// UC-ADMIN-13 (VC-ADR-090): one user's activity — the list, the PDF reports (one user, one vehicle) and the file check;
// hashFile(file) → SHA-256 hex computed in the browser, savePdf(base64, name) → a download
export const userActivityRepositoryKey = Symbol('userActivityRepository')
export function assertUserActivityRepository(repository) {
  if (!repository || ['list', 'report', 'vehicleReport', 'verify', 'hashFile', 'savePdf'].some((method) => typeof repository[method] !== 'function')) throw new TypeError('invalid user activity repository')
  return repository
}
