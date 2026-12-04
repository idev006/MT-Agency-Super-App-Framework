// One stored form for phone numbers (PhonePolicy.js, owner 2026-12-04: store 0991546895, show 09-9154-6895, so a search
// finds a number however it was typed):
//   withPhoneNumbers(store)  a store rule like withPlateParts: a contact row written with phone_e164 (the old form, still
//                            written while rows move) also gets `phone` = '0991546895'; a registration request written with
//                            its application gets `contact_phone` (searchable — the application itself is one JSON text)
//   backfillPhoneNumbers     the housekeeping job's step: once (marker setting), rows written before this rule get them
import {thaiPhone} from '../lib/domain/policies/PhonePolicy.js';

const CONTACTS = 'vc_vehicle_contacts', REQUESTS = 'vc_registration_requests';
export const PHONE_MARKER = 'phone_number_backfill'; // vc_settings row: present = the backfill ran

function applicationPhone(json) {
  try { return thaiPhone(JSON.parse(String(json || '{}')).contactPhone); } catch { return ''; }
}
// the fields to add to a write of `table` (never erases: a trimmed application without its phone leaves contact_phone as is)
export function phoneFields(table, obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (table === CONTACTS && obj.phone_e164 !== undefined) { const phone = thaiPhone(obj.phone_e164); return phone ? {...obj, phone} : obj; }
  if (table === REQUESTS && obj.application_json !== undefined) { const p = applicationPhone(obj.application_json); return p ? {...obj, contact_phone: p} : obj; }
  return obj;
}
export function phoneOps(ops) {
  return ops.map(o => (o.data ? {...o, data: phoneFields(o.table, o.data)} : o.fields ? {...o, fields: phoneFields(o.table, o.fields)} : o));
}

export function withPhoneNumbers(store) {
  const wrap = s => {
    const out = {...s};
    out.insert = (table, data) => s.insert(table, phoneFields(table, data));
    if (typeof s.update === 'function') out.update = (table, key, fields) => s.update(table, key, phoneFields(table, fields));
    if (typeof s.patch === 'function') out.patch = (table, key, fields) => s.patch(table, key, phoneFields(table, fields));
    if (typeof s.writeMany === 'function') out.writeMany = ops => s.writeMany(phoneOps(ops));
    if (typeof s.readMany === 'function') out.readMany = (reqs, opts = {}) => (Array.isArray(opts.inserts) && opts.inserts.length
      ? s.readMany(reqs, {...opts, inserts: opts.inserts.map(([t, d]) => [t, phoneFields(t, d)])}) : s.readMany(reqs, opts));
    if (typeof s.sequence === 'function') out.sequence = fn => s.sequence(tx => fn(tx && typeof tx === 'object' ? wrap(tx) : tx));
    return Object.freeze(out);
  };
  return wrap(store);
}

// the rows whose stored phone differs from the rule → update ops (pure)
export function phoneBackfillOps(contacts, requests) {
  const ops = [];
  for (const c of contacts || []) {
    const want = c && thaiPhone(c.phone_e164);
    if (want && c.phone !== want) ops.push({op: 'update', table: CONTACTS, key: {contact_id: c.contact_id}, fields: {phone: want}});
  }
  for (const r of requests || []) {
    const want = r && applicationPhone(r.application_json);
    if (want && r.contact_phone !== want) ops.push({op: 'update', table: REQUESTS, key: {request_id: r.request_id}, fields: {contact_phone: want}});
  }
  return ops;
}

// readMany + writeMany only (the job's store); a failure is a fixed code in the report (the job says PARTIAL), never a throw
export async function backfillPhoneNumbers({store, apply = false, nowIso = new Date().toISOString()}) {
  try {
    const [marker, contacts, requests] = await store.readMany([{kind: 'one', name: 'vc_settings', filter: {key: PHONE_MARKER}},
      {kind: 'list', name: CONTACTS, filter: {}}, {kind: 'list', name: REQUESTS, filter: {}}]);
    if (marker) return {status: 'PASS', skipped: true};
    const ops = phoneBackfillOps(contacts, requests);
    const counts = {contacts: ops.filter(o => o.table === CONTACTS).length, requests: ops.filter(o => o.table === REQUESTS).length};
    if (!apply) return {status: 'PASS', dryRun: true, wouldUpdate: ops.length, ...counts};
    for (let i = 0; i < ops.length; i += 400) await store.writeMany(ops.slice(i, i + 400));
    await store.writeMany([{op: 'insert', table: 'vc_settings', data: {key: PHONE_MARKER, value: '1', updated_at: nowIso}}]);
    return {status: 'PASS', updated: ops.length, ...counts};
  } catch { return {status: 'FAILED', code: 'PHONE_BACKFILL_FAILED'}; }
}
