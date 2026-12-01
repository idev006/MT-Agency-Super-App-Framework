// Reference rows added AFTER the frozen V1 seed. V1 (ReferenceSeedV1.js) stays exactly as built: its checksum proves the 645
// rows already in Firestore. Each row here is inserted by the reference-seed job in mode ADD_MISSING, only when its
// reference_id is absent (never an update, never a delete), after a DRY_RUN shows it and with this list's checksum as approval.
// Owner 2026-12-01 (the 78 plate names: 76 provinces + กรุงเทพมหานคร + อำเภอเบตง): เบตง was the one name missing.
export const PROVINCE_ADDITIONS = Object.freeze([
  Object.freeze(['9502', 'เบตง']) // อำเภอเบตง จ.ยะลา — the only district name on Thai plates; code = its DOPA district code
]);

const UPDATED_AT = '2026-12-01T00:00:00.000Z';
const V1_PROVINCES = 77; // sort after the V1 provinces
export const REFERENCE_ADDITIONS = Object.freeze({
  version: 'P6VC_REFERENCE_ADDITIONS_1',
  rows: Object.freeze(PROVINCE_ADDITIONS.map(([code, label], i) => Object.freeze({
    reference_id: 'REF-PROVINCE-' + code, catalog: 'PROVINCE', code, label_th: label, parent_code: '',
    sort_order: V1_PROVINCES + i + 1, status: 'ACTIVE', updated_by: 'REFERENCE_ADDITIONS', updated_at: UPDATED_AT
  })))
});
