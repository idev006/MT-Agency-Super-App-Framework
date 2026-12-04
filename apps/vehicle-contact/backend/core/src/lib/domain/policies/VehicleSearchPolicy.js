// Partial vehicle search limits (owner 2026-12-04 "Approve as proposed", BRIEF_SMART_VEHICLE_SEARCH_20261204), a system-admin
// setting (VC-ADR-058 rule: what an admin could tune is a setting, not code):
//   maxResults      the most vehicles a partial search lists (more → the count + "type more")   default 20, 5–50
//   partialPerHour  partial searches one user may run per clock hour (a full plate + province is not counted)  default 60, 10–1000
export const VEHICLE_SEARCH_KEY = 'vehicle_search';
export const VEHICLE_SEARCH_DEFAULTS = Object.freeze({maxResults: 20, partialPerHour: 60});
export const VEHICLE_SEARCH_RANGES = Object.freeze({maxResults: [5, 50], partialPerHour: [10, 1000]});

export function parseVehicleSearch(value) {
  const v = typeof value === 'string' ? (() => { try { return JSON.parse(value); } catch { return null; } })() : value;
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => !(k in VEHICLE_SEARCH_DEFAULTS))) throw new Error('INVALID_SETTING_VALUE');
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(VEHICLE_SEARCH_RANGES)) {
    const n = k in v ? v[k] : VEHICLE_SEARCH_DEFAULTS[k];
    if (!Number.isSafeInteger(n) || n < lo || n > hi) throw new Error('INVALID_SETTING_VALUE');
    out[k] = n;
  }
  return out;
}
// a stored row (or none / a bad one) → the limits in force; never throws
export function readVehicleSearch(row) {
  try { return row && row.value ? parseVehicleSearch(row.value) : {...VEHICLE_SEARCH_DEFAULTS}; } catch { return {...VEHICLE_SEARCH_DEFAULTS}; }
}
export const vehicleSearchSummary = s => `max=${s.maxResults} perHour=${s.partialPerHour}`;
