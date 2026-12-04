// Partial vehicle search (BRIEF_SMART_VEHICLE_SEARCH_20261204): every vc_vehicles row carries the parts of its plate
// (plate_series / plate_letters / plate_number, PlateQuery.js) so a search can filter on "กท" or "1234" with an index.
//   withPlateParts(store)  a store rule like withPrintState: a vehicle insert / an update that sets plate_normalized gets the
//                          parts on whatever write path the use case takes (insert / writeMany / readMany inserts / sequence)
//   backfillPlateParts     the housekeeping job's step: once (marker setting), rows written before this rule get their parts
import {platePartsOf} from '../lib/domain/policies/PlateQuery.js';

const VEHICLES = 'vc_vehicles';
export const PLATE_PARTS_MARKER = 'plate_parts_backfill'; // vc_settings row: present = the backfill ran
const withParts = obj => (obj && typeof obj.plate_normalized === 'string' ? {...obj, ...platePartsOf(obj.plate_normalized)} : obj);
export function platePartsOps(ops) {
  return ops.map(o => {
    if (o.table !== VEHICLES) return o;
    if (o.data) return {...o, data: withParts(o.data)};
    if (o.fields) return {...o, fields: withParts(o.fields)};
    return o;
  });
}

export function withPlateParts(store) {
  const wrap = s => {
    const out = {...s};
    out.insert = (table, data) => s.insert(table, table === VEHICLES ? withParts(data) : data);
    if (typeof s.update === 'function') out.update = (table, key, fields) => s.update(table, key, table === VEHICLES ? withParts(fields) : fields);
    if (typeof s.writeMany === 'function') out.writeMany = ops => s.writeMany(platePartsOps(ops));
    if (typeof s.readMany === 'function') out.readMany = (reqs, opts = {}) => (Array.isArray(opts.inserts) && opts.inserts.length
      ? s.readMany(reqs, {...opts, inserts: opts.inserts.map(([t, d]) => [t, t === VEHICLES ? withParts(d) : d])}) : s.readMany(reqs, opts));
    if (typeof s.sequence === 'function') out.sequence = fn => s.sequence(tx => fn(tx && typeof tx === 'object' ? wrap(tx) : tx));
    return Object.freeze(out);
  };
  return wrap(store);
}

// the rows whose stored parts differ from their plate → update ops (pure)
export function platePartsBackfillOps(rows) {
  return rows.filter(r => r && typeof r.plate_normalized === 'string').flatMap(r => {
    const want = platePartsOf(r.plate_normalized);
    return Object.keys(want).every(k => (r[k] || '') === want[k]) ? []
      : [{op: 'update', table: VEHICLES, key: {vehicle_id: r.vehicle_id}, fields: want}];
  });
}

// readMany + writeMany only (the job's store); a failure is a fixed code in the report (the job says PARTIAL), never a throw
export async function backfillPlateParts({store, apply = false, nowIso = new Date().toISOString()}) {
  try {
    const [marker, rows] = await store.readMany([{kind: 'one', name: 'vc_settings', filter: {key: PLATE_PARTS_MARKER}},
      {kind: 'list', name: VEHICLES, filter: {}}]);
    if (marker) return {status: 'PASS', skipped: true};
    const ops = platePartsBackfillOps(rows || []);
    if (!apply) return {status: 'PASS', dryRun: true, wouldUpdate: ops.length};
    for (let i = 0; i < ops.length; i += 400) await store.writeMany(ops.slice(i, i + 400));
    await store.writeMany([{op: 'insert', table: 'vc_settings', data: {key: PLATE_PARTS_MARKER, value: '1', updated_at: nowIso}}]);
    return {status: 'PASS', updated: ops.length};
  } catch { return {status: 'FAILED', code: 'PLATE_PARTS_FAILED'}; }
}
