// vehicles.lookup (BRIEF_SMART_VEHICLE_SEARCH_20261204, owner 2026-12-04 "Approve as proposed"):
//   {plate, province} both given (the old call)   → exactly as before: the shared lookup flow (one vehicle or null)
//   {query} / an incomplete plate / no province  → a partial search on the plate parts (PlateQuery.js):
//       one ACTIVE vehicle matches   → its full view (contacts by permission), audited FOUND like a plate lookup
//       several / none               → {candidates (plate · province · brand · colour, NO contacts), total, truncated, understood}
//   A partial search needs a plate series or a number of 3+ digits; it is counted per user per clock hour (setting
//   vehicle_search.partialPerHour) and every one leaves a lookup-audit row with what was searched and how many matched.
import {runFlowAsync} from '../lib/application/flows/FlowRunner.js';
import {vehicleLookupFlow, vehicleViewFlow} from '../lib/application/flows/VehicleReadFlows.js';
import {parsePlateQuery} from '../lib/domain/policies/PlateQuery.js';
import {VEHICLE_SEARCH_KEY, readVehicleSearch} from '../lib/domain/policies/VehicleSearchPolicy.js';
import {RATE_TABLE, RATE_RETRY_ATTEMPTS, isRateRace, rateCheck} from '../lib/domain/policies/PublicRegistrationPolicy.js';
import {vehicleListRow, pageLabelPlan} from '../lib/application/use-cases/VehicleListOperations.js';
import {REFERENCE_SEED_V1} from '../lib/domain/reference/ReferenceSeedV1.js';
import {PROVINCE_ADDITIONS} from '../lib/domain/reference/ReferenceAdditions.js';

export const PROVINCE_LIST = Object.freeze([...REFERENCE_SEED_V1.rows.filter(r => r.catalog === 'PROVINCE').map(r => [r.code, r.label_th]),
  ...PROVINCE_ADDITIONS.map(([code, label]) => [code, label])]);
const str = v => (typeof v === 'string' ? v.trim() : '');

export async function vehiclesLookup(p, actor, deps) {
  const {store} = deps;
  if (p.query === undefined && str(p.plate) && str(p.province)) return runFlowAsync(vehicleLookupFlow(p, actor, deps), {store});
  const text = p.query !== undefined ? str(p.query) : [str(p.plate), str(p.province)].join(' ');
  if (text.length > 80) throw new Error('INVALID_QUERY');
  const q = parsePlateQuery(text, PROVINCE_LIST);
  if (!q.valid) throw new Error(q.reason);
  const setting = await countSearch(actor, deps);
  // keys in index order (alphabetical, contracts/firestore-indexes.v1.json; IX-04 checks it against a strict fake)
  const filter = {...(q.letters ? {plate_letters: q.letters} : {}), ...(q.number ? {plate_number: q.number} : {}),
    ...(q.province ? {province_code: q.province} : {}), status: 'ACTIVE'};
  const [found, counted] = await store.readMany([{kind: 'list', name: 'vc_vehicles', filter, limit: setting.maxResults + 1},
    {kind: 'count', name: 'vc_vehicles', filter}]);
  const rows = (found || []).filter(v => !q.series || v.plate_series === q.series);
  const total = q.series ? (rows.length <= setting.maxResults ? rows.length : Number(counted)) : Number(counted);
  const understood = {series: q.series, letters: q.letters, number: q.number, province: q.province};
  if (total === 1 && rows.length === 1) return runFlowAsync(vehicleViewFlow(rows[0], actor, 'SEARCH', deps), {store});
  await store.writeMany([{op: 'insert', table: 'vc_lookup_audit', data: {audit_id: deps.id(), actor_id: actor.userId, vehicle_id: 'SEARCH',
    lookup_source: 'SEARCH', result: total ? 'MATCHES_' + total : 'NOT_FOUND', query_text: [q.series || q.letters, q.number, q.province].join('|'),
    correlation_id: deps.id().slice(0, 16), created_at: deps.now()}}]);
  const candidates = rows.slice(0, setting.maxResults).map(vehicleListRow);
  const plan = pageLabelPlan(candidates);
  if (plan.reqs.length) plan.apply(await store.readMany(plan.reqs));
  return {candidates: candidates.map(c => ({vehicleId: c.vehicleId, plate: c.plate, province: c.province, brand: c.brand, model: c.model,
    color: c.color, colorLabel: c.colorLabel, vehicleType: c.vehicleType, vehicleTypeLabel: c.vehicleTypeLabel})),
  total, truncated: total > candidates.length, understood};
}

// one partial search counted for this user this hour (versioned; a race re-reads) → the setting in force
async function countSearch(actor, {store, now, sha256}) {
  const at = now(), key = `vs:h:${at.slice(0, 13).replace(/[-T:]/g, '')}:${sha256('user:' + actor.userId).slice(0, 24)}`;
  for (let attempt = 1; ; attempt++) {
    const [settingRow, counter] = await store.readMany([{kind: 'one', name: 'vc_settings', filter: {key: VEHICLE_SEARCH_KEY}},
      {kind: 'versioned', name: RATE_TABLE, filter: {key}}]);
    const setting = readVehicleSearch(settingRow);
    try { await store.writeMany(rateCheck([{key, limit: setting.partialPerHour}], [counter], at)); return setting; }
    catch (e) { if (!isRateRace(e) || attempt >= RATE_RETRY_ATTEMPTS) throw e; }
  }
}
