// UAT 2026-12-01 F4 (owner "ทำ F2-F9"): a rejection carries a REASON CODE from this list — never free text, so no name or
// number lands in the journal or the audit. registrations.review / changes.review take it as an optional `reason`
// (older clients keep working); the web app asks for one before a reject. The ONE owner of the list.
export const REJECT_REASONS = Object.freeze(['PHOTO_UNCLEAR', 'PLATE_MISMATCH', 'INCOMPLETE', 'DUPLICATE', 'NOT_ELIGIBLE', 'OTHER']);

// payload value → '' (not given) or a known code; anything else is refused
export function parseRejectReason(value) {
  if (value === undefined || value === null || value === '') return '';
  if (!REJECT_REASONS.includes(value)) throw new Error('INVALID_REJECT_REASON');
  return value;
}
