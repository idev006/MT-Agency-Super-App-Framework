// VC-ADR-082 (owner 2026-12-03 "ทำปุ่มสำรองข้อมุล จากนั้น restore"; UC-ADMIN-11): back up now.
//   system.backup.now   any SYSTEM_ADMIN + confirm:true → a single-use work order (kind BACKUP) + the system-lifecycle job
//   the job (runBackupNow): the data as it is → a set YYYYMMDDTHHMM in the backup folder, complete (manifest) or stop;
//                           sets of that form beyond the newest BACKUP_KEEP_PRE_SETS to the Drive trash
// A backup only ADDS files (nothing in the database changes), so there is no password, no e-mail code and no phrase — the
// gate is the role, a confirm, and the limits (6 a day, 10 minutes apart). Progress: system.lifecycle.status (same run row).
// The run row, the history, the audit and the mail hold the set id and counts only — never a row.
import {BACKUP_READ_CAP, preFilesToTrash, preSetId} from '../lib/domain/policies/BackupPolicy.js';
import {BACKUP_KIND, HISTORY_MAX, KEYS, LIMITS_KEY, LOCK_TTL_MS, TICKET_TTL_MS, limitsFrom, modeOf, pressAllowed, readJson, readLimits}
  from '../lib/domain/policies/LifecyclePolicy.js';
import {listBackupFiles, writeBackupSet} from './backup-writer.mjs';
import {dropSetting, putSetting, systemAdmin} from './system-lifecycle.mjs';

const BY = 'system-lifecycle';
const audit = (ctx, actor, action, summary, at) => ctx.store.insert('vc_change_audit', {audit_id: ctx.id(), actor_id: actor, entity_type: 'administration',
  entity_id: 'GLOBAL', action, redacted_summary: summary, correlation_id: ctx.id().slice(0, 16), created_at: at});

// ---- system.backup.now
export async function backupNow(p, actor, ctx) {
  const me = systemAdmin(actor);
  if (p.confirm !== true) throw new Error('BACKUP_NOW_NOT_CONFIRMED');
  if (!ctx.lifecycleRunner || typeof ctx.lifecycleRunner.run !== 'function') throw new Error('LIFECYCLE_RUNNER_NOT_CONFIGURED');
  const keys = [KEYS.run, KEYS.history, KEYS.mode, LIMITS_KEY];
  const [runRow, historyRow, modeRow, limitsRow] = await Promise.all(keys.map(key => ctx.store.one('vc_settings', {key})));
  const history = readJson(historyRow, []), nowMs = Date.parse(ctx.now());
  if (!pressAllowed({history, kind: BACKUP_KIND, mode: modeOf(modeRow), nowMs, limits: limitsFrom(readLimits(limitsRow))}).allowed) throw new Error('LIFECYCLE_RATE_LIMIT');
  const run = readJson(runRow, null);
  if (run && ['QUEUED', 'RUNNING'].includes(run.status) && nowMs - Date.parse(run.startedAt) < LOCK_TTL_MS) throw new Error('LIFECYCLE_IN_PROGRESS');
  const runId = ctx.id(), at = ctx.now();
  await putSetting(ctx.store, KEYS.ticket, {runId, kind: BACKUP_KIND, adminUserId: me, createdAt: at,
    expiresAt: new Date(nowMs + TICKET_TTL_MS).toISOString(), used: false}, at, me);
  await putSetting(ctx.store, KEYS.run, {runId, kind: BACKUP_KIND, status: 'QUEUED', phase: 'QUEUED', startedAt: at, counts: {}, backupUri: ''}, at, me);
  await putSetting(ctx.store, KEYS.history, [...history, {runId, kind: BACKUP_KIND, at, actorId: me, result: 'STARTED'}].slice(-HISTORY_MAX), at, me);
  await audit(ctx, me, 'BACKUP_NOW_STARTED', `BACKUP_NOW_STARTED run=${runId.slice(0, 12)}`, at);
  try { await ctx.lifecycleRunner.run(runId); }
  catch {
    await putSetting(ctx.store, KEYS.run, {runId, kind: BACKUP_KIND, status: 'FAILED', phase: 'NOT_STARTED', startedAt: at, counts: {}, backupUri: '', error: 'RUNNER_FAILED'}, ctx.now(), me);
    throw new Error('LIFECYCLE_RUNNER_FAILED');
  }
  return {runId};
}

// ---- the BACKUP run of the lifecycle job (called once the work order is marked used)
export async function runBackupNow({deps, run, step, tell, me}) {
  const {store, media, now, id, codec, backendVersion = ''} = deps;
  try {
    await step('BACKUP');
    if (!codec || !media) throw new Error('BACKUP_NOT_CONFIGURED');
    const setId = preSetId(Date.parse(now()));
    run.setId = setId;
    const listed = await listBackupFiles(media);
    if (listed.some(f => f.name.startsWith(`p6vc-${setId}-`))) throw new Error('BACKUP_SET_EXISTS'); // a restore in the same minute
    const tally = {files: 0, bytes: 0};
    const written = await writeBackupSet({store, media, codec, setId, readCap: BACKUP_READ_CAP, now, backendVersion, tally});
    run.backupUri = 'drive:' + setId;
    let trashed = 0;
    for (const f of preFilesToTrash([...listed, {id: null, name: `p6vc-${setId}-manifest.json`}])) {
      if (!f.id) continue;
      try { await media.backupTrash(f.id); trashed++; } catch { /* kept; the next backup tries again */ }
    }
    run.counts = {setId, rows: written.rows, tables: Object.keys((written.manifest && written.manifest.tables) || {}).length,
      files: tally.files || 0, bytes: tally.bytes || 0, trashed};
    const at = now();
    const history = readJson(await store.one('vc_settings', {key: KEYS.history}), []);
    await putSetting(store, KEYS.history, [...history, {runId: run.runId, kind: BACKUP_KIND, setId, at, actorId: me, result: 'DONE', rows: written.rows}].slice(-HISTORY_MAX), at, BY);
    await store.insert('vc_change_audit', {audit_id: id(), actor_id: me, entity_type: 'administration', entity_id: 'GLOBAL', action: 'BACKUP_NOW_DONE',
      redacted_summary: `BACKUP_NOW_DONE set=${setId} rows=${written.rows}`, correlation_id: id().slice(0, 16), created_at: at});
    await step('DONE', {status: 'DONE', finishedAt: at, setId});
    await dropSetting(store, KEYS.ticket);
    await tell('P6VC เสร็จ: สำรองข้อมูล', `สำรองข้อมูลเป็นชุด ${setId} แล้ว: ${written.rows} แถว\nใช้ชุดนี้กู้ข้อมูลทั้งระบบได้`);
    return {status: 'PASS', kind: BACKUP_KIND, setId, rows: written.rows, counts: run.counts};
  } catch (e) {
    const code = String(e && e.message || 'FAILED').slice(0, 64);
    await step(run.phase, {status: 'FAILED', error: code, finishedAt: now()});
    await tell('P6VC ล้มเหลว: สำรองข้อมูล', `สำรองข้อมูลล้มเหลว (${code})\nข้อมูลในระบบไม่ได้เปลี่ยน`);
    return {status: 'FAILED', kind: BACKUP_KIND, code, phase: run.phase};
  }
}
