// VC-ADR-078 PR 4 (owner 2026-12-03 "start pr4"; brief v2 diagram ②): the data owner puts chosen rows back from a nightly
// backup set (UC-ADMIN-09).
//   system.backup.restorePreview  READ ONLY: the plan (per row CREATE / REPLACE / SAME, a vehicle with its contacts, QR and
//                                 photo rows from the same set) + a digest of it
//   system.backup.restoreRows     the same plan again (digest must match = nothing changed since the preview) + the owner's
//                                 password → ONE atomic Firestore commit: the rows + one vc_change_audit row per written row
// A restore never deletes a row; it only writes rows from a set whose files checked out (sha256 + rows = the manifest).
// The answers hold table names, ids and counts — never a row's content.
import {encodeLine, isSetId} from '../lib/domain/policies/BackupPolicy.js';
import {RESTORE_TABLES, RESTORE_LINKED, RESTORE_KEYS, RESTORE_MAX_IDS, RESTORE_MAX_WRITES, restoreAction, removedFields, planText}
  from '../lib/domain/policies/BackupRestorePolicy.js';
import {DATABASE_SCHEMA} from '../lib/domain/ports/SchemaRepository.js';
import {systemAdmin} from './system-lifecycle.mjs';
import {loadTableSet, listFiles} from './backup-review.mjs';
import {withStagedSet} from './backup-stage.mjs';

const fail = code => { throw new Error(code); };
const pkOf = table => DATABASE_SCHEMA.tables[table].columns.find(c => c.key === 'primary').name;

function input(p) {
  const date = String(p.date || ''), table = String(p.table || '');
  const ids = Array.isArray(p.ids) ? p.ids : [];
  if (!isSetId(date) || !RESTORE_TABLES.includes(table)) fail('INVALID_REQUEST');
  if (!ids.length || ids.length > RESTORE_MAX_IDS || ids.some(id => typeof id !== 'string' || !id || id.length > 256) || new Set(ids).size !== ids.length)
    fail('INVALID_REQUEST');
  return {date, table, ids};
}

// another row now holding the same natural key as a row about to come back → the plan is refused
async function conflictOf(ctx, row) {
  const rule = RESTORE_KEYS[row.table];
  if (!rule || row.action === 'SAME') return false;
  if (rule.active && row.fields.status !== 'ACTIVE') return false;
  const filter = Object.fromEntries(rule.fields.map(k => [k, row.fields[k]]));
  if (Object.values(filter).some(v => v === undefined || v === null || v === '')) return false;
  if (rule.active) filter.status = 'ACTIVE';
  const pk = pkOf(row.table);
  return (await ctx.store.list(row.table, filter, 5)).some(other => String(other[pk]) !== row.id);
}

// VC-ADR-081: the set (the table and its linked tables) is downloaded to the core first, then read from disk
const buildPlan = (ctx, req) => withStagedSet(ctx, req.date, staged => planOf(staged, req), {pick: name =>
  name === `p6vc-${req.date}-manifest.json` || [req.table, ...(RESTORE_LINKED[req.table] || [])].some(t => name.startsWith(`p6vc-${req.date}-${t}-`))});
async function planOf(ctx, {date, table, ids}) {
  const files = await listFiles(ctx.media);
  const main = await loadTableSet(ctx, date, table, files);
  if (!main.verified) fail('BACKUP_SET_NOT_VERIFIED');
  for (const id of ids) if (!main.rows.has(id)) fail('ROW_NOT_IN_BACKUP');
  const wanted = ids.map(id => ({table, id, ...main.rows.get(id)}));
  for (const linked of RESTORE_LINKED[table] || []) {
    let set;
    try { set = await loadTableSet(ctx, date, linked, files); } catch (e) { if (e.message === 'BACKUP_TABLE_NOT_IN_SET') continue; throw e; }
    if (!set.verified) fail('BACKUP_SET_NOT_VERIFIED');
    for (const [id, r] of set.rows) if (ids.includes(String(r.fields.vehicle_id))) wanted.push({table: linked, id, ...r});
  }
  const rows = [];
  for (const t of [...new Set(wanted.map(w => w.table))]) {
    const mine = wanted.filter(w => w.table === t);
    const now = new Map((await ctx.store.readRaw(t, mine.map(w => w.id))).map(d => [d.id, d]));
    for (const w of mine) {
      const cur = now.get(w.id);
      const nowLine = cur && cur.fields ? encodeLine({id: w.id, fields: cur.fields}) : null;
      rows.push({table: t, id: w.id, action: restoreAction(w.line, nowLine), version: cur && cur.updateTime || null,
        fields: w.fields, nowFields: cur && cur.fields || null});
    }
  }
  for (const r of rows) r.conflict = await conflictOf(ctx, r);
  const writes = rows.filter(r => r.action !== 'SAME').length;
  if (writes * 2 > RESTORE_MAX_WRITES) fail('RESTORE_TOO_LARGE');
  return {rows, writes, digest: ctx.sha256(planText(date, table, rows))};
}

const view = (date, table, plan) => ({date, table, planDigest: plan.digest, writes: plan.writes,
  conflicts: plan.rows.filter(r => r.conflict).length,
  rows: plan.rows.map(r => ({table: r.table, id: r.id, action: r.action, conflict: r.conflict}))});

export async function backupRestorePreview(p, actor, ctx) {
  systemAdmin(actor);
  const req = input(p);
  return view(req.date, req.table, await buildPlan(ctx, req));
}

export async function backupRestoreRows(p, actor, ctx) {
  const by = systemAdmin(actor);
  const req = input(p);
  if (!actor.user || !ctx.passwords || !(await ctx.passwords.verify(String(p.password || ''), actor.user.password_hash))) fail('INVALID_CREDENTIALS');
  const plan = await buildPlan(ctx, req);
  if (plan.digest !== String(p.planDigest || '')) fail('RESTORE_PLAN_STALE'); // a row changed since the preview: look again
  if (plan.rows.some(r => r.conflict)) fail('RESTORE_CONFLICT');
  const todo = plan.rows.filter(r => r.action !== 'SAME');
  if (!todo.length) return {date: req.date, table: req.table, restored: 0, created: 0, replaced: 0, auditId: ''};
  const at = ctx.now(), correlation = String(ctx.id()).slice(0, 16), auditIds = [];
  const audits = todo.map(r => {
    const auditId = ctx.id(); auditIds.push(auditId);
    return ['vc_change_audit', {audit_id: auditId, actor_id: by, entity_type: r.table, entity_id: r.id,
      action: r.action === 'CREATE' ? 'BACKUP_RESTORE_CREATE' : 'BACKUP_RESTORE_REPLACE',
      redacted_summary: `backup ${req.date}`, correlation_id: correlation, created_at: at}];
  });
  const writes = todo.map(r => (r.action === 'CREATE' ? {table: r.table, id: r.id, kind: 'create', fields: r.fields}
    : {table: r.table, id: r.id, kind: 'replace', fields: r.fields, remove: removedFields(r.fields, r.nowFields), ifUpdateTime: r.version}));
  try { await ctx.store.restoreRaw(writes, audits); }
  catch (e) { if (['DUPLICATE_KEY', 'WRITE_CONFLICT', 'NOT_FOUND'].includes(e.message)) fail('RESTORE_PLAN_STALE'); throw e; }
  return {date: req.date, table: req.table, restored: todo.length, created: todo.filter(r => r.action === 'CREATE').length,
    replaced: todo.filter(r => r.action === 'REPLACE').length, auditId: correlation};
}
