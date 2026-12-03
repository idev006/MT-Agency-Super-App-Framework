// VC-ADR-068 B3: UC-ADMIN-06 (Init for presentation) and UC-ADMIN-07 (Init for real use) on the core.
//   system.mode                          public: PREPARED | DEMO | PRODUCTION (labels on every page; one settings row)
//   system.lifecycle.preview             data owner: the plan (delete / keep / demo set), digest, phrase, users online, limits
//   system.lifecycle.requestCode         data owner + password → a 6-digit code by e-mail (HMAC stored, 10 minutes)
//   system.lifecycle.start               data owner + phrase + code + unchanged plan → a single-use work order + the job
//   system.lifecycle.status              data owner: the run's phase and counts (the job writes them, B4)
//   system.ownerEmail.get / requestChange / confirmChange   the address the codes go to (password + a code to the old AND
//                                        the new address; both notified; audited) — owner 2026-11-30 "อนุมัติ"
// Only the data owner (P6VC_DATA_OWNER_USER_ID, not a role) passes; nothing is deleted here — the job does that (B4) and
// acts only on the work order written by start. The keep rule is system-init's keepPlanFrom / goes (one rule).
import {KIND_LABELS, DEMO_PASSWORD_MIN, CODE_DIGITS, CODE_TRIES, CODE_TTL_MS, DEMO_SET, HISTORY_MAX, KEYS, KINDS, LOCK_TTL_MS, RUN_DROPS_KEYS,
  TICKET_TTL_MS, TRANSIENT_KEYS, LIMITS_KEY, limitsFrom, readLimits, modeOf, normalizeEmail, phraseFor, pressAllowed, readJson, sendsLeft, validEmail}
  from '../lib/domain/policies/LifecyclePolicy.js';
import {maskEmail} from '../lib/infrastructure/media/OwnerMail.js';
import {INIT_MARKER_KEY, SMALL_LIMIT, countToDelete, keepPlanFrom} from './system-init.mjs';
import {isSetId} from '../lib/domain/policies/BackupPolicy.js';
import {planView, restoreAllPlan} from './restore-all.mjs';

export const settingRow = (key, value, now, by) => ({key, value: JSON.stringify(value), updated_by: by, updated_at: now});
export async function putSetting(store, key, value, now, by) {
  const row = settingRow(key, value, now, by);
  if (await store.one('vc_settings', {key})) await store.update('vc_settings', {key}, {value: row.value, updated_by: by, updated_at: now});
  else await store.insert('vc_settings', row);
}
export async function dropSetting(store, key) { if (await store.one('vc_settings', {key})) await store.remove('vc_settings', {key}); }
const audit = (ctx, actor, action, summary) => ctx.store.insert('vc_change_audit', {audit_id: ctx.id(), actor_id: actor, entity_type: 'administration',
  entity_id: 'GLOBAL', action, redacted_summary: summary, correlation_id: ctx.id().slice(0, 16), created_at: ctx.now()});

// the gate of the two Init kinds and the owner e-mail: the data owner alone (VC-ADR-068)
export function owner(actor, ctx) {
  if (!ctx.dataOwnerUserId) throw new Error('LIFECYCLE_NOT_CONFIGURED');
  if (!actor || String(actor.userId) !== String(ctx.dataOwnerUserId)) throw new Error('FORBIDDEN');
  return String(actor.userId);
}
// the gate of backup + restore (VC-ADR-079, owner 2026-12-03 "ให้คนที่ backup and restore เป็นระดับ system admin เท่านั้น"):
// the role SYSTEM_ADMIN, held by the session — not a permission override, not the data owner setting
export function systemAdmin(actor) {
  if (!actor || !actor.userId || !Array.isArray(actor.roles) || !actor.roles.includes('SYSTEM_ADMIN')) throw new Error('FORBIDDEN');
  return String(actor.userId);
}
// RESTORE (VC-ADR-079) and BACKUP (back up now, VC-ADR-082): any SYSTEM_ADMIN; the Init kinds: the data owner
const gateFor = (kind, actor, ctx) => (['RESTORE', 'BACKUP'].includes(kind) ? systemAdmin(actor) : owner(actor, ctx));
const kindOf = p => { if (!KINDS.includes(p.kind)) throw new Error('INVALID_REQUEST'); return p.kind; };
const codeHash = (ctx, purpose, code) => {
  if (typeof ctx.deriveSecret !== 'function') throw new Error('LIFECYCLE_NOT_CONFIGURED');
  return ctx.deriveSecret('p6vc-lifecycle-code|' + purpose + '|' + code);
};
// a 6-digit code from the injected random id (64 random hex): the use case does not touch node:crypto (Dependency Rule)
const newCode = ctx => String(BigInt('0x0' + String(ctx.id()).replace(/[^0-9a-f]/gi, '')) % BigInt(10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0');
export async function mail(ctx, to, subject, body) {
  if (!ctx.media || typeof ctx.media.mailOwner !== 'function') throw new Error('MAIL_UNAVAILABLE');
  try { return await ctx.media.mailOwner(subject, body, to || ''); }
  catch { throw new Error('MAIL_UNAVAILABLE'); }
}
async function checkPassword(actor, password, ctx) {
  if (!actor.user || !ctx.passwords || !(await ctx.passwords.verify(String(password || ''), actor.user.password_hash))) throw new Error('INVALID_CREDENTIALS');
}
async function takeSend(ctx, sendsRow, nowMs, n = 1) {
  const {recent, left} = sendsLeft(readJson(sendsRow, []), nowMs);
  if (left < n) throw new Error('LIFECYCLE_RATE_LIMIT');
  await putSetting(ctx.store, KEYS.sends, [...recent, ...Array(n).fill(ctx.now())], ctx.now(), 'system-lifecycle');
}

// ---- system.mode (public)
export async function systemMode(_p, _a, {store}) {
  const [row, marker] = await store.readMany([{kind: 'one', name: 'vc_settings', filter: {key: KEYS.mode}},
    {kind: 'one', name: 'vc_settings', filter: {key: INIT_MARKER_KEY}}]);
  return {mode: row ? modeOf(row) : marker ? 'PREPARED' : 'DEVELOPMENT'};
}

// ---- the plan (preview + start re-check)
export async function lifecyclePlan(kind, me, ctx) {
  const {store, sha256} = ctx;
  const [users, roles, orgs, settings] = await store.readMany([{kind: 'list', name: 'vc_users', limit: SMALL_LIMIT},
    {kind: 'list', name: 'vc_user_roles', limit: SMALL_LIMIT}, {kind: 'list', name: 'vc_organizations', limit: SMALL_LIMIT},
    {kind: 'list', name: 'vc_settings', limit: SMALL_LIMIT}]);
  if ([users, roles, orgs, settings].some(rows => rows.length >= SMALL_LIMIT)) throw new Error('INIT_PLAN_TOO_LARGE');
  const get = key => settings.find(s => s.key === key) || null;
  const mode = modeOf(get(KEYS.mode)), history = readJson(get(KEYS.history), []), limits = readLimits(get(LIMITS_KEY));
  // UC-ADMIN-07: an organization created after the latest demo run counts as demo data (owner review F3)
  const lastDemo = history.filter(h => h && h.kind === 'DEMO' && h.result === 'STARTED').reduce((m, h) => Math.max(m, Date.parse(h.at) || 0), 0);
  const isDemoOrg = kind === 'PRODUCTION' && lastDemo ? o => (Date.parse(o.created_at) || 0) > lastDemo : () => false;
  let keep;
  try { keep = keepPlanFrom({users, roles, orgs, settings, adminUserId: me, sha256, isDemoOrg, transientSettings: TRANSIENT_KEYS}); }
  catch (e) { throw new Error(e.message === 'INIT_ADMIN_INVALID' ? 'FORBIDDEN' : e.message); }
  const plan = {...keep, keepAudit: mode === 'PRODUCTION', dropSettings: RUN_DROPS_KEYS};
  return {plan, mode, history, get, limits, digest: sha256(JSON.stringify({kind, mode, keep: keep.digest}))};
}

// RESTORE (VC-ADR-078 PR 5): the settings rows the dialog needs, without the Init plan; the plan itself only when asked —
// requestCode and start bind the code and the work order to the digest the owner saw, and the job plans again and refuses
// anything that differs (PLAN_STALE) before a row is written
async function restoreState(p, me, ctx, fresh) {
  const setId = String(p.setId || '');
  if (!isSetId(setId)) throw new Error('INVALID_REQUEST');
  const settings = await ctx.store.list('vc_settings', {}, SMALL_LIMIT);
  const get = key => settings.find(s => s.key === key) || null;
  const base = {setId, mode: modeOf(get(KEYS.mode)), history: readJson(get(KEYS.history), []), get, limits: readLimits(get(LIMITS_KEY))};
  if (!fresh) return {...base, digest: /^[0-9a-f]{64}$/.test(String(p.planDigest || '')) ? String(p.planDigest) : ''};
  const plan = await restoreAllPlan(ctx, setId, me);
  return {...base, restore: plan, digest: plan.digest};
}
const planOf = (kind, p, me, ctx) => (kind === 'RESTORE' ? restoreState(p, me, ctx, false) : lifecyclePlan(kind, me, ctx));
const purposeOf = (kind, setId, digest) => kind + '|' + (kind === 'RESTORE' ? setId + '|' : '') + digest;

async function pressView(kind, me, ctx, {mode, history, get, limits}) {
  const nowMs = Date.parse(ctx.now()), press = pressAllowed({history, kind, mode, nowMs, limits: limitsFrom(limits)});
  const ownSessions = (await ctx.store.list('vc_sessions', {user_id: me}, SMALL_LIMIT)).filter(s => s.status === 'ACTIVE').length;
  const usersOnline = Math.max(0, (await ctx.store.count('vc_sessions', {status: 'ACTIVE'})) - ownSessions);
  const run = readJson(get(KEYS.run), null);
  return {kind, mode, phrase: phraseFor(kind, mode), usersOnline, allowed: press.allowed, nextAllowedAt: press.nextAllowedAt, limits,
    maskedEmail: maskOrOwner(readJson(get(KEYS.ownerEmail), '')),
    running: Boolean(run && ['QUEUED', 'RUNNING'].includes(run.status) && Date.parse(ctx.now()) - Date.parse(run.startedAt) < LOCK_TTL_MS)};
}

export async function lifecyclePreview(p, actor, ctx) {
  const kind = kindOf(p), me = gateFor(kind, actor, ctx);
  if (kind === 'RESTORE') {
    const state = await restoreState(p, me, ctx, true);
    return {...await pressView(kind, me, ctx, state), ...planView(state.restore), backup: true};
  }
  const {plan, mode, history, get, digest, limits} = await lifecyclePlan(kind, me, ctx);
  const toDelete = await countToDelete(ctx.store, plan);
  return {...await pressView(kind, me, ctx, {mode, history, get, limits}), planDigest: digest, toDelete,
    deleteTotal: Object.values(toDelete).reduce((s, n) => s + n, 0),
    keptOrganizations: plan.report.keptOrganizations, deletedOrganizations: plan.report.deletedOrganizations, warnings: plan.report.warnings,
    demoSet: kind === 'DEMO' ? DEMO_SET : null, backup: mode === 'PRODUCTION', keepAudit: plan.keepAudit};
}
const maskOrOwner = address => address ? maskEmail(address) : 'Gmail ของเจ้าของ Apps Script';

export async function lifecycleRequestCode(p, actor, ctx) {
  const kind = kindOf(p), me = gateFor(kind, actor, ctx);
  await checkPassword(actor, p.password, ctx);
  const {mode, history, get, digest, limits, setId} = await planOf(kind, p, me, ctx);
  if (!digest || String(p.planDigest || '') !== digest) throw new Error('LIFECYCLE_PLAN_STALE');
  const nowMs = Date.parse(ctx.now());
  if (!pressAllowed({history, kind, mode, nowMs, limits: limitsFrom(limits)}).allowed) throw new Error('LIFECYCLE_RATE_LIMIT');
  await takeSend(ctx, get(KEYS.sends), nowMs);
  const code = newCode(ctx), expiresAt = new Date(nowMs + CODE_TTL_MS).toISOString(), to = readJson(get(KEYS.ownerEmail), '');
  await putSetting(ctx.store, KEYS.code, {hash: codeHash(ctx, purposeOf(kind, setId, digest), code), kind, ...(setId ? {setId} : {}), planDigest: digest, expiresAt, tries: 0}, ctx.now(), me);
  const sent = await mail(ctx, to, 'P6VC รหัสยืนยัน ' + KIND_LABELS[kind],
    `รหัสยืนยัน: ${code}\nใช้ได้ 10 นาที ครั้งเดียว\nงาน: ${KIND_LABELS[kind]}${setId ? ' ชุด ' + setId : ''} (สถานะระบบตอนนี้: ${mode})\n` +
    'ถ้าคุณไม่ได้ขอรหัสนี้ ให้เปลี่ยนรหัสผ่านทันที และอย่าบอกรหัสนี้กับใคร');
  return {expiresAt, maskedEmail: sent && sent.to ? sent.to : maskOrOwner(to)};
}

// one pending code: wrong → tries+1 (5 → the code is gone); right → consumed
async function consumeCode(ctx, me, row, purpose, code) {
  const c = readJson(row, null), nowMs = Date.parse(ctx.now());
  if (!c || !c.hash) throw new Error('LIFECYCLE_CODE_INVALID');
  if (nowMs > Date.parse(c.expiresAt) || c.tries >= CODE_TRIES) { await dropSetting(ctx.store, row.key); throw new Error('LIFECYCLE_CODE_EXPIRED'); }
  if (!/^\d{6}$/.test(String(code || '')) || codeHash(ctx, purpose, String(code)) !== c.hash) {
    const tries = (c.tries || 0) + 1;
    if (tries >= CODE_TRIES) await dropSetting(ctx.store, row.key);
    else await putSetting(ctx.store, row.key, {...c, tries}, ctx.now(), me);
    throw new Error('LIFECYCLE_CODE_INVALID');
  }
  return c;
}

export async function lifecycleStart(p, actor, ctx) {
  const kind = kindOf(p), me = gateFor(kind, actor, ctx);
  if (!ctx.lifecycleRunner || typeof ctx.lifecycleRunner.run !== 'function') throw new Error('LIFECYCLE_RUNNER_NOT_CONFIGURED'); // before the code is used
  const {mode, history, get, digest, limits, setId} = await planOf(kind, p, me, ctx);
  const nowMs = Date.parse(ctx.now());
  if (String(p.confirmation || '') !== phraseFor(kind, mode)) throw new Error('LIFECYCLE_CONFIRMATION_INVALID');
  if (!pressAllowed({history, kind, mode, nowMs, limits: limitsFrom(limits)}).allowed) throw new Error('LIFECYCLE_RATE_LIMIT');
  if (!digest || String(p.planDigest || '') !== digest) throw new Error('LIFECYCLE_PLAN_STALE');
  const run = readJson(get(KEYS.run), null);
  if (run && ['QUEUED', 'RUNNING'].includes(run.status) && nowMs - Date.parse(run.startedAt) < LOCK_TTL_MS) throw new Error('LIFECYCLE_IN_PROGRESS');
  if (kind === 'DEMO' && String(p.demoPassword || '').length < DEMO_PASSWORD_MIN) throw new Error('DEMO_PASSWORD_INVALID');
  const codeRow = get(KEYS.code);
  const c = await consumeCode(ctx, me, codeRow || {key: KEYS.code}, purposeOf(kind, setId, digest), p.code);
  if (c.kind !== kind || c.planDigest !== digest || (setId && c.setId !== setId)) throw new Error('LIFECYCLE_CODE_INVALID');
  const runId = ctx.id(), at = ctx.now();
  const demoPasswordHash = kind === 'DEMO' ? await ctx.passwords.hash(String(p.demoPassword)) : '';
  await putSetting(ctx.store, KEYS.ticket, {runId, kind, ...(setId ? {setId} : {}), mode, planDigest: digest, keepDigest: digest, adminUserId: me, demoPasswordHash,
    createdAt: at, expiresAt: new Date(nowMs + TICKET_TTL_MS).toISOString(), used: false}, at, me);
  await dropSetting(ctx.store, KEYS.code);
  await putSetting(ctx.store, KEYS.run, {runId, kind, ...(setId ? {setId} : {}), status: 'QUEUED', phase: 'QUEUED', startedAt: at, counts: {}, backupUri: ''}, at, me);
  await putSetting(ctx.store, KEYS.history, [...history, {runId, kind, ...(setId ? {setId} : {}), at, actorId: me, mode, result: 'STARTED'}].slice(-HISTORY_MAX), at, me);
  await audit(ctx, me, 'LIFECYCLE_STARTED', `LIFECYCLE_STARTED kind=${kind}${setId ? ' set=' + setId : ''} mode=${mode} run=${runId.slice(0, 12)}`);
  try { await ctx.lifecycleRunner.run(runId); }
  catch {
    await putSetting(ctx.store, KEYS.run, {runId, kind, status: 'FAILED', phase: 'NOT_STARTED', startedAt: at, counts: {}, backupUri: '', error: 'RUNNER_FAILED'}, ctx.now(), me);
    throw new Error('LIFECYCLE_RUNNER_FAILED');
  }
  try { await mail(ctx, readJson(get(KEYS.ownerEmail), ''), 'P6VC เริ่มงาน ' + kind, `เริ่มงาน ${KIND_LABELS[kind]}${setId ? ' ชุด ' + setId : ''} แล้ว\nจะแจ้งอีกครั้งเมื่อเสร็จ`); }
  catch { /* the run started; the "done" mail still follows */ }
  return {runId};
}

export async function lifecycleStatus(p, actor, ctx) {
  const run = readJson(await ctx.store.one('vc_settings', {key: KEYS.run}), null);
  const found = Boolean(run) && String(run.runId) === String(p.runId || '');
  gateFor(found ? run.kind : '', actor, ctx); // a restore run: any system admin; an Init run or none: the data owner
  if (!found) throw new Error('NOT_FOUND');
  const {runId, kind, status, phase, counts = {}, backupUri = '', startedAt = '', finishedAt = '', demoAccounts = [], setId = '', error = ''} = run;
  return {runId, kind, status, phase, counts, backupUri, startedAt, finishedAt, demoAccounts, setId, error};
}

// ---- the address the codes go to
export async function ownerEmailGet(_p, actor, ctx) {
  owner(actor, ctx);
  const address = readJson(await ctx.store.one('vc_settings', {key: KEYS.ownerEmail}), '');
  return {isSet: Boolean(address), maskedEmail: maskOrOwner(address)};
}

export async function ownerEmailRequestChange(p, actor, ctx) {
  const me = owner(actor, ctx);
  if (!validEmail(p.newEmail)) throw new Error('INVALID_EMAIL');
  await checkPassword(actor, p.password, ctx);
  const [current, sends] = await ctx.store.readMany([{kind: 'one', name: 'vc_settings', filter: {key: KEYS.ownerEmail}},
    {kind: 'one', name: 'vc_settings', filter: {key: KEYS.sends}}]);
  const oldAddress = readJson(current, ''), newAddress = normalizeEmail(p.newEmail), nowMs = Date.parse(ctx.now());
  if (newAddress === oldAddress) throw new Error('NO_CHANGES');
  await takeSend(ctx, sends, nowMs, 2);
  const oldCode = newCode(ctx), newCodeValue = newCode(ctx), expiresAt = new Date(nowMs + CODE_TTL_MS).toISOString();
  await putSetting(ctx.store, KEYS.emailChange, {newEmail: newAddress, oldHash: codeHash(ctx, 'email-old|' + newAddress, oldCode),
    newHash: codeHash(ctx, 'email-new|' + newAddress, newCodeValue), expiresAt, tries: 0}, ctx.now(), me);
  const body = c => `รหัสยืนยันการเปลี่ยนอีเมลรับรหัส: ${c}\nใช้ได้ 10 นาที\nถ้าคุณไม่ได้ขอเปลี่ยน ให้เปลี่ยนรหัสผ่านทันที`;
  const a = await mail(ctx, oldAddress, 'P6VC ยืนยันการเปลี่ยนอีเมล (อีเมลเดิม)', body(oldCode));
  const b = await mail(ctx, newAddress, 'P6VC ยืนยันการเปลี่ยนอีเมล (อีเมลใหม่)', body(newCodeValue));
  return {expiresAt, maskedOld: a && a.to ? a.to : maskOrOwner(oldAddress), maskedNew: b && b.to ? b.to : maskEmail(newAddress)};
}

export async function ownerEmailConfirmChange(p, actor, ctx) {
  const me = owner(actor, ctx);
  const [row, current] = await ctx.store.readMany([{kind: 'one', name: 'vc_settings', filter: {key: KEYS.emailChange}},
    {kind: 'one', name: 'vc_settings', filter: {key: KEYS.ownerEmail}}]);
  const c = readJson(row, null), nowMs = Date.parse(ctx.now());
  if (!c || !c.newEmail) throw new Error('LIFECYCLE_CODE_INVALID');
  if (nowMs > Date.parse(c.expiresAt) || c.tries >= CODE_TRIES) { await dropSetting(ctx.store, KEYS.emailChange); throw new Error('LIFECYCLE_CODE_EXPIRED'); }
  const ok = /^\d{6}$/.test(String(p.oldCode || '')) && /^\d{6}$/.test(String(p.newCode || ''))
    && codeHash(ctx, 'email-old|' + c.newEmail, String(p.oldCode)) === c.oldHash && codeHash(ctx, 'email-new|' + c.newEmail, String(p.newCode)) === c.newHash;
  if (!ok) {
    const tries = (c.tries || 0) + 1;
    if (tries >= CODE_TRIES) await dropSetting(ctx.store, KEYS.emailChange);
    else await putSetting(ctx.store, KEYS.emailChange, {...c, tries}, ctx.now(), me);
    throw new Error('LIFECYCLE_CODE_INVALID');
  }
  const oldAddress = readJson(current, '');
  await putSetting(ctx.store, KEYS.ownerEmail, c.newEmail, ctx.now(), me);
  await dropSetting(ctx.store, KEYS.emailChange);
  await audit(ctx, me, 'DATA_OWNER_EMAIL_CHANGED', 'DATA_OWNER_EMAIL_CHANGED');
  const note = 'อีเมลรับรหัสยืนยันของระบบ P6VC ถูกเปลี่ยนแล้ว\nถ้าคุณไม่ได้เปลี่ยน ให้แจ้งผู้ดูแลระบบทันที';
  for (const to of [oldAddress, c.newEmail]) { try { await mail(ctx, to, 'P6VC เปลี่ยนอีเมลรับรหัสแล้ว', note); } catch { /* changed; notice best effort */ } }
  return {changed: true, maskedEmail: maskEmail(c.newEmail)};
}
