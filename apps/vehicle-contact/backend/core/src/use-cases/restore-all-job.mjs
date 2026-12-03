// VC-ADR-078 PR 5 (owner 2026-12-03 "อนุมัติตามแนะนำ"; UC-ADMIN-10): the RESTORE run of the lifecycle job — called by
// runLifecycleJob once the single-use work order is marked used. Each phase is written to the run row:
//   CHECK    the set's files all check out and the plan's digest still equals the one the owner confirmed (else nothing)
//   SIGNOUT  every session except the data owner's ends (no one writes while the tables change)
//   BACKUP   the data as it is → a pre-restore set YYYYMMDDTHHMM in the same Drive folder, complete (manifest) or stop;
//            pre-restore sets beyond the newest 5 to the Drive trash
//   WRITE    table by table: every row of the set put back, rows created after the set deleted, then counted
//   DONE     history, one audit row, the e-mail (with the pre-restore set to undo with)
// A failure after BACKUP leaves the pre-restore set: restoring it is the undo. The run row and the mail hold counts only.
import {BACKUP_READ_CAP, preFilesToTrash, preSetId} from '../lib/domain/policies/BackupPolicy.js';
import {KEYS, readJson} from '../lib/domain/policies/LifecyclePolicy.js';
import {listBackupFiles, writeBackupSet} from './backup-writer.mjs';
import {restoreAllPlan, writeTables} from './restore-all.mjs';
import {dropSetting, putSetting} from './system-lifecycle.mjs';

// read in id order (no query index needed), every ACTIVE session but the data owner's
async function signOutOthers(store, me, now) {
  const active = [];
  for (let after = null; ;) {
    const page = await store.scanRaw('vc_sessions', {after, limit: 500});
    active.push(...page.map(d => d.fields).filter(s => s.status === 'ACTIVE' && String(s.user_id) !== String(me)));
    if (page.length < 500) break;
    after = page[page.length - 1].id;
  }
  const ops = active.map(s => ({op: 'update', table: 'vc_sessions', key: {session_id: s.session_id}, fields: {status: 'REVOKED', revoked_at: now}}));
  for (let i = 0; i < ops.length; i += 400) await store.writeMany(ops.slice(i, i + 400));
  return active.length;
}

export async function runRestoreAll({deps, ctx, ticket, run, step, tell, me}) {
  const {store, media, now, id, codec, backendVersion = ''} = deps, by = 'system-lifecycle', setId = String(ticket.setId || '');
  run.setId = setId;
  try {
    await step('CHECK');
    const plan = await restoreAllPlan(ctx, setId, me);
    if (plan.digest !== ticket.planDigest) throw new Error('PLAN_STALE');
    await step('SIGNOUT');
    const signedOut = await signOutOthers(store, me, now());
    await step('BACKUP');
    if (!codec) throw new Error('BACKUP_NOT_CONFIGURED');
    const pre = preSetId(Date.parse(now()));
    const listed = await listBackupFiles(media);
    if (listed.some(f => f.name.startsWith(`p6vc-${pre}-`))) throw new Error('BACKUP_SET_EXISTS'); // two restores in one minute
    await writeBackupSet({store, media, codec, setId: pre, readCap: BACKUP_READ_CAP, now, backendVersion});
    run.backupUri = 'drive:' + pre;
    let trashed = 0;
    for (const f of preFilesToTrash([...listed, {id: null, name: `p6vc-${pre}-manifest.json`}])) {
      if (!f.id) continue;
      try { await media.backupTrash(f.id); trashed++; } catch { /* kept; next restore tries again */ }
    }
    await step('WRITE', {counts: {signedOut, preSet: pre, preTrashed: trashed}});
    const byTable = await writeTables(ctx, plan, me);
    const put = Object.values(byTable).reduce((n, t) => n + t.put, 0), deleted = Object.values(byTable).reduce((n, t) => n + t.deleted, 0);
    run.counts = {...run.counts, put, deleted, byTable, notInSet: plan.notInSet};
    const at = now();
    const history = readJson(await store.one('vc_settings', {key: KEYS.history}), []);
    await putSetting(store, KEYS.history, [...history, {runId: run.runId, kind: 'RESTORE', setId, at, actorId: me, result: 'DONE', deleted}].slice(-200), at, by);
    await store.insert('vc_change_audit', {audit_id: id(), actor_id: me, entity_type: 'administration', entity_id: 'GLOBAL', action: 'BACKUP_RESTORE_ALL',
      redacted_summary: `BACKUP_RESTORE_ALL set=${setId} put=${put} deleted=${deleted} pre=${pre}`, correlation_id: id().slice(0, 16), created_at: at});
    await step('DONE', {status: 'DONE', finishedAt: at});
    await dropSetting(store, KEYS.ticket);
    await tell(ctx, 'P6VC เสร็จ: กู้ข้อมูลทั้งระบบ', `กู้จากชุด ${setId} เสร็จแล้ว: เขียน ${put} แถว ลบ ${deleted} แถว\n` +
      `ข้อมูลก่อนกู้เก็บไว้ในชุด ${pre} (กู้ชุดนั้นเพื่อย้อนกลับได้)\nทุกคนยกเว้นคุณถูกออกจากระบบ ${signedOut} session`);
    return {status: 'PASS', kind: 'RESTORE', setId, preSet: pre, put, deleted, counts: run.counts};
  } catch (e) {
    const code = String(e && e.message || 'FAILED').slice(0, 64);
    await step(run.phase, {status: 'FAILED', error: code, finishedAt: now()});
    const untouched = ['CHECK', 'SIGNOUT', 'BACKUP'].includes(run.phase);
    await tell(ctx, 'P6VC ล้มเหลว: กู้ข้อมูลทั้งระบบ', `กู้จากชุด ${setId} ล้มเหลวที่ขั้น ${run.phase} (${code})\n` +
      (untouched ? 'ยังไม่มีการเขียนข้อมูล' : `ข้อมูลเขียนไปบางตาราง — กู้ชุด ${run.backupUri.replace('drive:', '')} เพื่อย้อนกลับ`));
    return {status: 'FAILED', kind: 'RESTORE', code, phase: run.phase};
  }
}
