// VC-ADR-078 PR 5 (owner 2026-12-03 "อนุมัติตามแนะนำ"; UC-ADMIN-10): the whole system back to one backup set.
// The plan (read only) and the table writer the lifecycle job uses after it has backed up the data as it is.
//   every restorable table (RESTORE_TABLES: never the 5 history / log tables, never the 4 transient ones) becomes exactly the
//   set: rows gone since come back, changed rows are overwritten, rows created after the set are DELETED
//   kept as they are NOW (both ways): the restoring admin's own account rows (user, roles, permissions, identities — the person
//   restoring keeps their sign-in) and the lifecycle / owner-e-mail / init settings rows (the run itself lives there)
//   a table the set does not have (added to the system later) is left as it is
// Every file of the set must check out (sha256 + rows = the manifest) before anything is planned. The answer holds table
// names and counts only — never a row.
import {BACKUP_PAGE, encodeLine, isSetId} from '../lib/domain/policies/BackupPolicy.js';
import {RESTORE_TABLES} from '../lib/domain/policies/BackupRestorePolicy.js';
import {KEYS, LIMITS_KEY} from '../lib/domain/policies/LifecyclePolicy.js';
import {MAINTENANCE_KEY} from '../lib/domain/policies/MaintenancePolicy.js'; // VC-ADR-083
import {listBackupFiles} from './backup-writer.mjs';
import {loadTableSet} from './backup-review.mjs';
import {withStagedSet} from './backup-stage.mjs';
import {INIT_MARKER_KEY} from './system-init.mjs';

export const RESTORE_ALL_MAX_WRITES = 15000; // puts + deletes of one restore (Firestore free: 20,000 writes + 20,000 deletes a day)
const PLAN_PARALLEL = 6; // tables read at once for the plan (Drive bridge calls in flight)
export const KEEP_SETTING_KEYS = Object.freeze([...Object.values(KEYS), LIMITS_KEY, INIT_MARKER_KEY, MAINTENANCE_KEY]);
const OWNER_TABLES = Object.freeze(['vc_users', 'vc_user_roles', 'vc_user_permissions', 'vc_user_identities']);
const fail = code => { throw new Error(code); };

// a row that stays as it is now (it is neither put back nor deleted)
export const keptRow = (table, fields, me) => (OWNER_TABLES.includes(table) && String(fields && fields.user_id) === String(me))
  || (table === 'vc_settings' && KEEP_SETTING_KEYS.includes(String(fields && fields.key)));

// the table now: id → {fields, line} (raw documents, the encoding of the set)
async function tableNow(store, table) {
  const now = new Map();
  for (let after = null; ;) {
    const page = await store.scanRaw(table, {after, limit: BACKUP_PAGE});
    for (const doc of page) now.set(doc.id, {fields: doc.fields, line: encodeLine(doc)});
    if (page.length < BACKUP_PAGE) break;
    after = page[page.length - 1].id;
  }
  return now;
}

// one table: what the set says vs now → the rows to put back (every row of the set that is not kept) and to delete
export function tableDiff(table, setRows, now, me) {
  const puts = [], create = [], replace = [], drops = [];
  let same = 0, kept = 0;
  for (const [id, b] of setRows) {
    const n = now.get(id);
    if (keptRow(table, b.fields, me) || (n && keptRow(table, n.fields, me))) continue;
    puts.push({id, fields: b.fields});
    if (!n) create.push(id); else if (n.line !== b.line) replace.push(id); else same++;
  }
  for (const [id, n] of now) {
    if (keptRow(table, n.fields, me)) kept++;
    else if (!setRows.has(id)) drops.push(id);
  }
  return {puts, create, replace, drops, same, kept, expected: puts.length + kept};
}

// the whole plan; digest = the set + per table the rows that come back and the rows that go (a row that only CHANGED since
// is overwritten either way, so it does not make the plan stale)
// VC-ADR-081: the set is downloaded to the core first (withStagedSet), the plan reads it from disk, the folder is deleted
export async function restoreAllPlan(ctx, setId, me) {
  if (!isSetId(setId)) fail('INVALID_REQUEST');
  // only the manifest + the tables a restore writes (live 0.9.120: the history tables made the download the slow part)
  const used = name => name === `p6vc-${setId}-manifest.json` || RESTORE_TABLES.some(t => name.startsWith(`p6vc-${setId}-${t}-`));
  return withStagedSet(ctx, setId, staged => planFrom(staged, setId, me), {pick: used});
}
async function planFrom(ctx, setId, me) {
  const files = await listBackupFiles(ctx.media);
  const notInSet = [], sets = new Map(), manifests = new Map();
  // one table: its files checked against the manifest, then compared with the table now (null = not in this set)
  const one = async table => {
    let set;
    try { set = await loadTableSet(ctx, setId, table, files, manifests); }
    catch (e) { if (e.message === 'BACKUP_TABLE_NOT_IN_SET') { notInSet.push(table); return null; } throw e; }
    if (!set.verified) fail('BACKUP_SET_NOT_VERIFIED');
    sets.set(table, set.rows);
    const d = tableDiff(table, set.rows, await tableNow(ctx.store, table), me);
    return {table, backupRows: set.rows.size, create: d.create.length, replace: d.replace.length, delete: d.drops.length,
      same: d.same, kept: d.kept, expected: d.expected, createIds: d.create, dropIds: d.drops};
  };
  // live 2026-12-03: one table after another took ~10 s each through the Drive bridge (19 tables > the 60 s request);
  // the first table reads the manifest once, the rest run PLAN_PARALLEL at a time. Order of the answer = RESTORE_TABLES.
  const results = [await one(RESTORE_TABLES[0])];
  for (let i = 1; i < RESTORE_TABLES.length; i += PLAN_PARALLEL) results.push(...await Promise.all(RESTORE_TABLES.slice(i, i + PLAN_PARALLEL).map(one)));
  const tables = results.filter(Boolean);
  notInSet.sort((x, y) => RESTORE_TABLES.indexOf(x) - RESTORE_TABLES.indexOf(y));
  const writes = tables.reduce((n, t) => n + (t.expected - t.kept) + t.delete, 0);
  if (writes > RESTORE_ALL_MAX_WRITES) fail('RESTORE_TOO_LARGE');
  const digest = ctx.sha256(JSON.stringify([setId, tables.map(t => [t.table, t.createIds, t.dropIds])]));
  return {setId, digest, tables, notInSet, writes, sets};
}

// the answer of the preview: counts per table only
export const planView = plan => ({setId: plan.setId, planDigest: plan.digest, writes: plan.writes, notInSet: plan.notInSet,
  deleteTotal: plan.tables.reduce((n, t) => n + t.delete, 0), createTotal: plan.tables.reduce((n, t) => n + t.create, 0),
  replaceTotal: plan.tables.reduce((n, t) => n + t.replace, 0),
  tables: plan.tables.map(({table, backupRows, create, replace, delete: del, same, kept, expected}) => ({table, backupRows, create, replace, delete: del, same, kept, expected}))});

// the job, after the backup of now: each table again (rows written since the plan count too), put + delete, then counted
export async function writeTables(ctx, plan, me) {
  const byTable = {};
  for (const t of plan.tables) {
    const d = tableDiff(t.table, plan.sets.get(t.table), await tableNow(ctx.store, t.table), me);
    await ctx.store.restoreTable(t.table, d.puts, d.drops);
    const count = await ctx.store.count(t.table);
    byTable[t.table] = {put: d.puts.length, deleted: d.drops.length, expected: d.expected, count};
    if (count !== d.expected) fail('COUNT_MISMATCH_' + t.table.toUpperCase());
  }
  return byTable;
}
