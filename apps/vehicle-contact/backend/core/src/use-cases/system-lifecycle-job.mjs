// VC-ADR-068 B4: the Cloud Run Job `system-lifecycle` — acts ONLY on the single-use work order system.lifecycle.start wrote
// (after the password + the e-mail code). Order, each step written to the run row so the screen can follow it:
//   1. the work order: this run id, not used, not expired → marked used (a second start of the job does nothing)
//   2. the plan again: its digest must still equal the one the owner confirmed (else nothing is deleted)
//   3. in real use (mode PRODUCTION) a whole-database export first — deleted only when it is SUCCESSFUL
//   4. delete by the one keep rule (audit / logs kept in real use), Drive photos to the trash
//   5. DEMO: the demo set through the real operations; then mode, history (kept for good), audit, the "done" e-mail
// The report and the run row hold counts, phases and usernames of the demo accounts — never passwords or tokens.
import {KEYS, readJson} from '../lib/domain/policies/LifecyclePolicy.js';
import {countToDelete, deleteByPlan, trashAllPhotos} from './system-init.mjs';
import {dropSetting, lifecyclePlan, mail, putSetting} from './system-lifecycle.mjs';
import {seedDemoSet} from './demo-set.mjs';
import {runRestoreAll} from './restore-all-job.mjs';
import {runBackupNow} from './backup-now.mjs';
import {checkPhotoSize, photoPolicyRead, readPhotoPolicy} from '../lib/domain/policies/PhotoPolicy.js';

export async function runLifecycleJob(deps) {
  const {store, media, exporter, runId, now, id} = deps;
  const ticket = readJson(await store.one('vc_settings', {key: KEYS.ticket}), null);
  if (!ticket || String(ticket.runId) !== String(runId || '') || ticket.used) return {status: 'FAILED', code: 'NO_WORK_ORDER'};
  if (Date.parse(now()) > Date.parse(ticket.expiresAt)) return {status: 'FAILED', code: 'WORK_ORDER_EXPIRED'};
  const me = ticket.adminUserId, kind = ticket.kind, by = 'system-lifecycle';
  await putSetting(store, KEYS.ticket, {...ticket, used: true, usedAt: now()}, now(), by);
  const run = {runId, kind, status: 'RUNNING', phase: 'CHECK', startedAt: now(), counts: {}, backupUri: ''};
  const step = async (phase, extra = {}) => { Object.assign(run, {phase, ...extra}); await putSetting(store, KEYS.run, run, now(), by); };
  const ctx = {...deps, dataOwnerUserId: me};
  if (kind === 'RESTORE') return runRestoreAll({deps, ctx, ticket, run, step, tell, me}); // VC-ADR-078 PR 5
  if (kind === 'BACKUP') return runBackupNow({deps, run, step, tell: (s, b) => tell(ctx, s, b), me}); // VC-ADR-082
  try {
    await step('CHECK');
    const {plan, mode, digest} = await lifecyclePlan(kind, me, ctx);
    if (digest !== ticket.planDigest) throw new Error('PLAN_STALE');
    // the demo photos must pass the photo rules in force (size, orientation) BEFORE anything is deleted — the first live
    // run (2026-11-30) found an orientation rule only at the first upload, after the delete
    if (kind === 'DEMO') {
      const policy = readPhotoPolicy(await store.one('vc_settings', {key: photoPolicyRead.filter.key}));
      for (const [slot, base64] of Object.entries(deps.photos || {})) {
        try { checkPhotoSize(base64, policy); } catch (e) { throw new Error('DEMO_PHOTO_' + slot + ':' + e.message); }
      }
    }
    if (mode === 'PRODUCTION') {
      await step('BACKUP');
      if (!exporter) throw new Error('BACKUP_NOT_CONFIGURED');
      const backup = await exporter.export(`${kind.toLowerCase()}-${now().slice(0, 19).replace(/[^0-9]/g, '')}-${String(runId).slice(0, 6).toLowerCase()}`);
      if (backup.state !== 'SUCCESSFUL') throw new Error('BACKUP_' + backup.state);
      run.backupUri = backup.uri;
    }
    await step('DELETE');
    const toDelete = await countToDelete(store, plan);
    const {deleted, byTable} = await deleteByPlan(store, plan, toDelete);
    const drive = await trashAllPhotos(media);
    run.counts = {deleted, deletedByTable: byTable, driveTrashed: drive.trashed, drive: drive.status};
    let demo = null;
    if (kind === 'DEMO') {
      await step('SEED');
      demo = await seedDemoSet({...deps, ownerUserId: me, demoPasswordHash: ticket.demoPasswordHash});
      run.counts = {...run.counts, seeded: demo.counts};
    }
    const at = now();
    await putSetting(store, KEYS.mode, {mode: kind === 'DEMO' ? 'DEMO' : 'PRODUCTION', at, runId}, at, by);
    const history = readJson(await store.one('vc_settings', {key: KEYS.history}), []);
    await putSetting(store, KEYS.history, [...history, {runId, kind, at, actorId: me, result: 'DONE', deleted}].slice(-200), at, by);
    await store.insert('vc_change_audit', {audit_id: id(), actor_id: me, entity_type: 'administration', entity_id: 'GLOBAL', action: 'LIFECYCLE_DONE',
      redacted_summary: `LIFECYCLE_DONE kind=${kind} deleted=${deleted} drive=${drive.status}${run.backupUri ? ' backup=yes' : ''}`, correlation_id: id().slice(0, 16), created_at: at});
    await step('DONE', {status: 'DONE', finishedAt: at, demoAccounts: demo ? demo.demoAccounts : []});
    await dropSetting(store, KEYS.ticket);
    await tell(ctx, `P6VC เสร็จ: ${kind === 'DEMO' ? 'Init สำหรับนำเสนอ' : 'Init สำหรับใช้งานจริง'}`,
      `เสร็จแล้ว ลบ ${deleted} รายการ${demo ? ` ใส่ข้อมูลสาธิต: รถ ${demo.counts.vehicles} คัน บัญชี ${demo.counts.accounts} บัญชี` : ''}${run.backupUri ? '\nสำรองข้อมูลก่อนลบแล้ว (เก็บ 90 วัน)' : ''}`);
    return {status: drive.status === 'PARTIAL' ? 'PARTIAL' : 'PASS', kind, deleted, counts: run.counts, backup: Boolean(run.backupUri)};
  } catch (e) {
    const code = String(e && e.message || 'FAILED').slice(0, 64);
    await step(run.phase, {status: 'FAILED', error: code, finishedAt: now()});
    await tell(ctx, 'P6VC ล้มเหลว', `งาน ${kind} ล้มเหลวที่ขั้น ${run.phase} (${code})${run.phase === 'BACKUP' || run.phase === 'CHECK' ? '\nยังไม่มีการลบข้อมูล' : ''}`);
    return {status: 'FAILED', kind, code, phase: run.phase};
  }
}
async function tell(ctx, subject, body) {
  try { const to = readJson(await ctx.store.one('vc_settings', {key: KEYS.ownerEmail}), ''); await mail(ctx, to, subject, body); }
  catch { /* the result is in the run row; the mail is a notice */ }
}
