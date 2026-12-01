// R10: one-shot reference catalog job. The journal lives in Firestore, so a new process
// sees an interrupted apply and cannot blindly repeat its 645 writes.
import {createHash} from 'node:crypto';
import {REFERENCE_SEED_V1} from '../lib/domain/reference/ReferenceSeedV1.js';
import {REFERENCE_ADDITIONS} from '../lib/domain/reference/ReferenceAdditions.js';

const TABLE = 'vc_reference_values';
const JOURNAL_KEY = 'reference_seed_v1_job_state';
const OWNER = 'REFERENCE_SEED_V1';
const CHUNK = 400;
const FIELDS = ['reference_id', 'catalog', 'code', 'label_th', 'parent_code', 'sort_order', 'status', 'updated_by', 'updated_at'];
const COUNTS = {PROVINCE: 77, VEHICLE_TYPE: 17, PLATE_TYPE: 5, RELATIONSHIP: 6, COLOR: 16, BRAND: 524};
const fail = code => { throw new Error(code); };
const canon = row => JSON.stringify(FIELDS.map(field => String(row[field] ?? '')));
const journalRow = (state, at) => ({key: JOURNAL_KEY, value: JSON.stringify(state), updated_by: OWNER, updated_at: at});

function manifest() {
  const rows = REFERENCE_SEED_V1.rows;
  const checksum = createHash('sha256').update(JSON.stringify({
    seedVersion: REFERENCE_SEED_V1.seedVersion, schemaVersion: REFERENCE_SEED_V1.schemaVersion, rows
  })).digest('hex');
  const ids = new Set(), codes = new Set(), counts = {};
  if (rows.length !== 645) fail('REFERENCE_SEED_MANIFEST_INVALID');
  for (const row of rows) {
    const key = `${row.catalog}|${row.code}`;
    if (!row.reference_id || !row.catalog || !row.code || !row.label_th || row.parent_code !== '' ||
      !Number.isSafeInteger(row.sort_order) || row.sort_order < 1 || row.status !== 'ACTIVE' ||
      row.updated_by !== OWNER || row.updated_at !== '2026-11-20T00:00:00.000Z' ||
      ids.has(row.reference_id) || codes.has(key)) fail('REFERENCE_SEED_MANIFEST_INVALID');
    ids.add(row.reference_id); codes.add(key); counts[row.catalog] = (counts[row.catalog] || 0) + 1;
  }
  if (Object.keys(counts).length !== 6 || Object.entries(COUNTS).some(([key, n]) => counts[key] !== n))
    fail('REFERENCE_SEED_MANIFEST_INVALID');
  return {rows, checksum};
}

// rows added after V1 (ReferenceAdditions.js): inserted only by ADD_MISSING; the V1 check below looks past them
const ADDITION_IDS = new Set(REFERENCE_ADDITIONS.rows.map(row => row.reference_id));
function additionsManifest() {
  const rows = REFERENCE_ADDITIONS.rows;
  const checksum = createHash('sha256').update(JSON.stringify({version: REFERENCE_ADDITIONS.version, rows})).digest('hex');
  const v1 = new Set(REFERENCE_SEED_V1.rows.map(row => row.reference_id));
  if (rows.some(row => v1.has(row.reference_id) || !row.code || !row.label_th || row.status !== 'ACTIVE')) fail('REFERENCE_ADDITIONS_INVALID');
  return {rows, checksum};
}
async function missingAdditions(store, rows) {
  const found = await Promise.all(rows.map(row => store.one(TABLE, {reference_id: row.reference_id})));
  return rows.filter((_, i) => !found[i]);
}

async function inspect(store, rows) {
  const count = await store.count(TABLE);
  if (count === 0) return {status: 'READY', existingCount: 0, addCount: rows.length};
  const all = await store.list(TABLE, {}, rows.length + ADDITION_IDS.size + 1);
  const existing = all.filter(row => !ADDITION_IDS.has(String(row.reference_id)));
  if (count !== all.length || existing.length !== rows.length)
    return {status: 'BLOCKED', existingCount: count, addCount: 0};
  const want = new Set(rows.map(canon));
  return existing.every(row => want.has(canon(row)))
    ? {status: 'ALREADY_APPLIED', existingCount: count, addCount: 0}
    : {status: 'BLOCKED', existingCount: count, addCount: 0};
}

export async function runReferenceSeedJob({store, mode = 'DRY_RUN', approval = '', now = () => new Date().toISOString()}) {
  if (!store) fail('REFERENCE_SEED_NOT_CONFIGURED');
  const {rows, checksum} = manifest();
  const base = {seedVersion: REFERENCE_SEED_V1.seedVersion, schemaVersion: REFERENCE_SEED_V1.schemaVersion,
    checksum, rowCount: rows.length};
  const adds = additionsManifest();
  const additions = async () => {
    const missing = await missingAdditions(store, adds.rows);
    return {version: REFERENCE_ADDITIONS.version, checksum: adds.checksum, total: adds.rows.length, missing: missing.map(row => row.catalog + ':' + row.code + ':' + row.label_th)};
  };
  if (mode === 'DRY_RUN') {
    const plan = await inspect(store, rows);
    return {...base, ...plan, additions: plan.status === 'READY' ? null : await additions(), dataModified: false};
  }
  // ADD_MISSING (owner 2026-12-01, เบตง): inserts only the addition rows whose reference_id is absent — never an update or
  // a delete; V1 must already be in place; approval = the additions checksum from a fresh DRY_RUN
  if (mode === 'ADD_MISSING') {
    if (approval !== adds.checksum) fail('REFERENCE_ADDITIONS_APPROVAL_REQUIRED');
    const plan = await inspect(store, rows);
    if (plan.status !== 'ALREADY_APPLIED') fail('REFERENCE_SEED_V1_NOT_IN_PLACE');
    const missing = await missingAdditions(store, adds.rows);
    if (missing.length) await store.writeMany(missing.map(row => ({op: 'insert', table: TABLE,
      data: Object.fromEntries(FIELDS.map(field => [field, String(row[field])]))})));
    const left = await missingAdditions(store, adds.rows);
    if (left.length) fail('REFERENCE_ADDITIONS_VERIFICATION_FAILED');
    return {...base, ...plan, status: missing.length ? 'ADDED' : 'ALREADY_APPLIED',
      additions: {version: REFERENCE_ADDITIONS.version, checksum: adds.checksum, added: missing.map(row => row.catalog + ':' + row.code + ':' + row.label_th)},
      dataModified: missing.length > 0};
  }
  if (mode === 'APPLY') {
    if (approval !== checksum) fail('REFERENCE_SEED_EXPLICIT_APPROVAL_REQUIRED');
    const plan = await inspect(store, rows);
    if (plan.status === 'ALREADY_APPLIED') return {...base, ...plan, dataModified: false};
    if (plan.status !== 'READY') fail('REFERENCE_SEED_CONFLICT');
    await store.sequence(async tx => {
      if (await tx.count(TABLE)) fail('REFERENCE_SEED_CONFLICT');
      if (await tx.one('vc_settings', {key: JOURNAL_KEY})) fail('REFERENCE_SEED_RECOVERY_REQUIRED');
      await tx.insert('vc_settings', journalRow({status: 'APPLYING', checksum, startedAt: now()}, now()));
    });
    try {
      for (let i = 0; i < rows.length; i += CHUNK)
        await store.writeMany(rows.slice(i, i + CHUNK).map(row => ({op: 'insert', table: TABLE,
          data: Object.fromEntries(FIELDS.map(field => [field, String(row[field])]))})));
      const verified = await inspect(store, rows);
      if (verified.status !== 'ALREADY_APPLIED') fail('REFERENCE_SEED_VERIFICATION_FAILED');
      await store.update('vc_settings', {key: JOURNAL_KEY}, {value: JSON.stringify({status: 'APPLIED', checksum, completedAt: now()}), updated_at: now()});
      return {...base, status: 'APPLIED', existingCount: rows.length, addCount: rows.length, dataModified: true};
    } catch (error) {
      try { await store.update('vc_settings', {key: JOURNAL_KEY},
        {value: JSON.stringify({status: 'RECOVERY_REQUIRED', checksum, failedAt: now()}), updated_at: now()}); } catch { /* keep original error */ }
      throw error;
    }
  }
  if (mode === 'RECOVER') {
    if (approval !== `RECOVER_REFERENCE_SEED:${checksum}`) fail('REFERENCE_SEED_RECOVERY_APPROVAL_REQUIRED');
    const stateRow = await store.one('vc_settings', {key: JOURNAL_KEY});
    const state = stateRow ? JSON.parse(stateRow.value) : null;
    if (state?.checksum !== checksum || !['APPLYING', 'RECOVERY_REQUIRED'].includes(state.status))
      fail('REFERENCE_SEED_RECOVERY_NOT_REQUIRED');
    const existing = await store.list(TABLE, {}, rows.length + 1);
    if (existing.length > rows.length || existing.some(row => !/^REF-(PROVINCE|VEHICLE_TYPE|PLATE_TYPE|RELATIONSHIP|COLOR|BRAND)-/.test(String(row.reference_id)) ||
      row.updated_by !== OWNER)) fail('REFERENCE_SEED_RECOVERY_CONFLICT');
    for (let i = 0; i < existing.length; i += CHUNK)
      await store.writeMany(existing.slice(i, i + CHUNK).map(row => ({op: 'remove', table: TABLE, key: {reference_id: row.reference_id}})));
    await store.update('vc_settings', {key: JOURNAL_KEY}, {value: JSON.stringify({status: 'RECOVERED', checksum, recoveredAt: now()}), updated_at: now()});
    return {...base, status: 'RECOVERED', clearedCount: existing.length, dataModified: existing.length > 0};
  }
  fail('REFERENCE_SEED_MODE_INVALID');
}
