// VC-ADR-039 system reset on the core (DEV / first set-up only; the host switch P6VC_SYSTEM_RESET stays off in production).
// Paged since 2026-11-29 (VC-ADR-060): a DEV database grows past any single read (a load test leaves thousands of log
// rows), so the reset no longer reads every row:
//   preview  — ONE round of COUNTs (+ the few small tables whose rows decide what is kept: users, organizations, the
//              admin's own session). The plan digest covers those counts and the options.
//   execute  — phrase + password every call; the first call needs the digest of an unchanged plan. It then deletes in
//              chunks of 400 for at most ~35 s; if rows are left it saves its progress in vc_settings (a master table,
//              never reset) and answers more:true — the web app calls again with the same values and the reset
//              continues where it stopped. The last call moves the Drive photos to the trash and writes ONE audit row.
// Kept, as before: master tables, the admin who runs it (+ its organization and its session); by default every user
// account + organization (keepUsers); campaigns when keepCampaigns.
import {RESET_PHRASE, RESET_MASTER_TABLES, RESET_TABLES, resetOptions, resetAuditRow} from '../lib/application/use-cases/SystemResetOperations.js';
import {DATABASE_SCHEMA} from '../lib/domain/ports/SchemaRepository.js';
import {assertNotInitialized} from './system-init.mjs';

const CHUNK = 400; // Firestore accepts at most 500 writes per commit
const SMALL_TABLE_LIMIT = 4000; // users / organizations are read row by row; a bigger one is refused, never cut
const TIME_BUDGET_MS = 35000; // one call stays well inside the 60 s request timeout
export const RESET_PROGRESS_KEY = 'system_reset_progress';
const PROGRESS_TTL_MS = 30 * 60000; // an abandoned reset must be previewed again
const USER_TABLES = ['vc_user_roles', 'vc_user_permissions', 'vc_user_identities'];
const pk = t => DATABASE_SCHEMA.tables[t].columns.find(c => c.key === 'primary').name;

// what the reset does with each table: skip (keep every row), all (delete every row) or filter (keep the rows keep() accepts)
function ruleFor(t, actor, {keepUsers, keepCampaigns}) {
  const me = String(actor.userId), myOrg = String(actor.user?.org_id || actor.user?.organization_id || ''), mySession = String(actor.sessionId || '');
  if (RESET_MASTER_TABLES.includes(t)) return {mode: 'skip'};
  if (t === 'vc_users') return keepUsers ? {mode: 'skip'} : {mode: 'filter', keep: r => String(r.user_id) === me};
  if (USER_TABLES.includes(t)) return keepUsers ? {mode: 'skip'} : {mode: 'filter', keep: r => String(r.user_id) === me};
  if (t === 'vc_organizations') return keepUsers ? {mode: 'skip'} : {mode: 'filter', keep: r => String(r.organization_id) === myOrg};
  if (t === 'vc_sessions') return {mode: 'session', keep: r => String(r.session_id) === mySession, mySession}; // everyone else signs in again
  if (t === 'vc_campaigns') return keepCampaigns ? {mode: 'skip'} : {mode: 'all'};
  return {mode: 'all'};
}

async function plan(p, actor, {store, sha256, resetEnabled}) {
  if (!resetEnabled) throw new Error('OPERATION_DISABLED');
  await assertNotInitialized(store); // VC-ADR-062: never after the go-live init, nor while it runs
  const opts = resetOptions(p);
  const rules = RESET_TABLES.map(t => [t, ruleFor(t, actor, opts)]);
  const reqs = rules.flatMap(([t, r]) => r.mode === 'filter' ? [{kind: 'list', name: t, limit: SMALL_TABLE_LIMIT}]
    : r.mode === 'session' ? [{kind: 'count', name: t}, {kind: 'one', name: t, filter: {session_id: r.mySession}}]
      : [{kind: 'count', name: t}]);
  const got = await store.readMany(reqs);
  if (got.length !== reqs.length) throw new Error('RESET_PLAN_TOO_LARGE');
  const del = {}, kept = {};
  let i = 0;
  for (const [t, r] of rules) {
    if (r.mode === 'filter') {
      const rows = got[i++];
      if (!Array.isArray(rows) || rows.length >= SMALL_TABLE_LIMIT) throw new Error('RESET_PLAN_TOO_LARGE');
      kept[t] = rows.filter(r.keep).length; del[t] = rows.length - kept[t];
    } else if (r.mode === 'session') {
      const total = Number(got[i++]) || 0, mine = got[i++] ? 1 : 0;
      kept[t] = Math.min(mine, total); del[t] = total - kept[t];
    } else {
      const n = Number(got[i++]) || 0;
      if (r.mode === 'skip') { kept[t] = n; del[t] = 0; } else { del[t] = n; kept[t] = 0; }
    }
  }
  const digest = sha256(JSON.stringify({del, kept, ...opts}));
  return {opts, del, kept, digest, driveFiles: (del.vc_vehicle_photos || 0) + (del.vc_photo_staging || 0)};
}
const nonZero = o => Object.fromEntries(Object.entries(o).filter(([, n]) => n));

export async function resetPreview(p, actor, ctx) {
  const {opts, del, kept, digest, driveFiles} = await plan(p, actor, ctx);
  const deleteByTable = nonZero(del);
  return {phrase: RESET_PHRASE, planDigest: digest, options: opts, deleteByTable,
    deleteTotal: Object.values(deleteByTable).reduce((s, n) => s + n, 0), keptByTable: nonZero(kept), driveFiles,
    masterTables: RESET_MASTER_TABLES};
}

async function trashDrive(media) {
  if (!media || typeof media.trashAll !== 'function') return {status: 'NOT_AVAILABLE', trashed: 0, more: false};
  try {
    const r = await media.trashAll();
    return {status: r.more ? 'PARTIAL' : 'DONE', trashed: Number(r.trashed) || 0, more: r.more === true};
  } catch { return {status: 'FAILED', trashed: 0, more: true}; }
}

const readProgress = row => { try { return row ? JSON.parse(row.value) : null; } catch { return null; } };

export async function resetExecute(p, actor, ctx) {
  const {store, now, id} = ctx, clock = ctx.clockMs || Date.now, started = clock();
  if (!ctx.resetEnabled) throw new Error('OPERATION_DISABLED');
  await assertNotInitialized(ctx.store); // also a resumed execute (it skips the plan)
  if (p.confirmation !== RESET_PHRASE) throw new Error('RESET_CONFIRMATION_INVALID');
  if (!actor.user || !ctx.passwords || !await ctx.passwords.verify(p.password, actor.user.password_hash))
    throw new Error('INVALID_CREDENTIALS');
  const opts = resetOptions(p);
  const savedRow = await store.one('vc_settings', {key: RESET_PROGRESS_KEY});
  const saved = readProgress(savedRow);
  // a continuation: the same admin, the same plan and options, not abandoned
  const resuming = saved && saved.actorId === String(actor.userId) && saved.planDigest === p.planDigest
    && saved.keepUsers === opts.keepUsers && saved.keepCampaigns === opts.keepCampaigns && started - Date.parse(saved.startedAt) < PROGRESS_TTL_MS;
  let progress = resuming ? saved : null;
  if (!progress) {
    const fresh = await plan(p, actor, ctx);
    if (p.planDigest !== fresh.digest) throw new Error('RESET_PLAN_STALE'); // data changed since the preview: preview again
    progress = {actorId: String(actor.userId), planDigest: p.planDigest, ...opts, startedAt: now(), deleted: 0, deleteByTable: nonZero(fresh.del)};
  }
  let more = false;
  // only the tables the previewed plan deletes from (an empty table is never listed again)
  tables: for (const t of RESET_TABLES.filter(name => progress.deleteByTable[name])) {
    const rule = ruleFor(t, actor, opts);
    if (rule.mode === 'skip') continue;
    for (;;) {
      if (clock() - started > TIME_BUDGET_MS) { more = true; break tables; }
      const rows = await store.list(t, {}, CHUNK);
      const gone = rule.keep ? rows.filter(r => !rule.keep(r)) : rows;
      if (gone.length) {
        await store.writeMany(gone.map(r => ({op: 'remove', table: t, key: {[pk(t)]: r[pk(t)]}})));
        progress.deleted += gone.length;
      }
      if (rows.length < CHUNK || !gone.length) break; // the table holds only kept rows now
    }
  }
  if (more) {
    const row = {value: JSON.stringify(progress), updated_by: String(actor.userId), updated_at: now()};
    if (savedRow) await store.update('vc_settings', {key: RESET_PROGRESS_KEY}, row);
    else await store.insert('vc_settings', {key: RESET_PROGRESS_KEY, ...row});
    return {deleted: progress.deleted, deleteByTable: progress.deleteByTable, more: true, drive: {status: 'PENDING', trashed: 0, more: true}};
  }
  if (savedRow) await store.remove('vc_settings', {key: RESET_PROGRESS_KEY});
  const drive = await trashDrive(ctx.media);
  await store.insert('vc_change_audit', resetAuditRow({actorId: actor.userId, deleted: progress.deleted, drive, id, now}));
  return {deleted: progress.deleted, deleteByTable: progress.deleteByTable, more: false, drive};
}
