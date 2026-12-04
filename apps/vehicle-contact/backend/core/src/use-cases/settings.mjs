// system.config.get / system.config.update on the core (VC-ADR-051 N1a PR 2). The settings registry and its four entries
// (numeric settings, person types / sticker colours, log policy, photo policy) are the legacy engine's own code
// (application/settings/SettingsRegistry.js) — not copied. They run against an in-memory snapshot of the vc_settings rows,
// read in ONE parallel round together with the log-row COUNTs:
//   get     round 1: vc_settings + the COUNT per log kind → the registry's view
//   update  round 1 → the registry checks every key (any bad key → nothing saved) and plans the rows + one audit row per
//           entry; the planned writes go out in ONE batch (all or nothing); this instance's log-policy memo is refreshed;
//           the answer is a fresh get (round 2)
// Unlike the legacy view, log_policy is read from the row itself, not from the one-minute memo (never older).
import {createSettingsOperations, lifecycleLimitsSettings, numericSettings, photoPolicySettings, rejectedRetentionSettings, stickerPrintSettings, publicRegistrationSettings, dataLifecycleSettings, vehicleSearchSettings} from '../lib/application/settings/SettingsRegistry.js';
import {LIMITS_KEY} from '../lib/domain/policies/LifecyclePolicy.js';
import {stickerSettings} from '../lib/application/use-cases/StickerCategoryOperations.js';
import {logPolicySettings} from '../lib/application/use-cases/LogPolicyOperations.js';
import {LOG_SETTING_KEY, readLogPolicy} from '../lib/domain/policies/LogPolicy.js';
import {systemLifecycleView} from './system-init.mjs';
import {NIGHTLY_RUN_KEY, nightlyRunView} from '../lib/domain/policies/NightlyRunPolicy.js';
import {REJECTED_DAYS_KEY, REJECTED_STATUS, REJECTED_TTL_TABLES, readRejectedDays, rejectedExpireAt}
  from '../lib/domain/policies/RejectedRetentionPolicy.js';

// VC-ADR-065: after the days for rejected requests change, every row already rejected gets its expiry recomputed
// (reviewed_at + the new days; one already past expires at Firestore's next TTL sweep). Batches of 400 writes.
export async function recomputeRejectedExpiry(store, days) {
  let updated = 0;
  for (const [table, {key, at}] of Object.entries(REJECTED_TTL_TABLES)) {
    const ops = (await store.list(table, {status: REJECTED_STATUS}))
      .map(r => ({r, expiry: rejectedExpireAt(r[at], days)})).filter(x => x.expiry)
      .map(({r, expiry}) => ({op: 'update', table, key: {[key]: r[key]}, fields: {expire_at: expiry}}));
    for (let i = 0; i < ops.length; i += 400) await store.writeMany(ops.slice(i, i + 400));
    updated += ops.length;
  }
  return updated;
}

const SETTINGS = 'vc_settings';
const WRITABLE = new Set([SETTINGS, 'vc_change_audit']);

// a synchronous store over the rows read: reads see the planned writes; every write is recorded for one batch
export function settingsSnapshot(rows) {
  const data = rows.map(r => ({...r}));
  const ops = [];
  const check = t => { if (!WRITABLE.has(t)) throw new Error('SETTINGS_SNAPSHOT_TABLE:' + t); };
  const find = key => data.find(r => r.key === key) || null;
  const self = {
    one(t, f) { if (t !== SETTINGS) throw new Error('SETTINGS_SNAPSHOT_TABLE:' + t); const r = find(f && f.key); return r ? {...r} : null; },
    list(t) { if (t !== SETTINGS) throw new Error('SETTINGS_SNAPSHOT_TABLE:' + t); return data.map(r => ({...r})); },
    insert(t, row) { check(t); if (t === SETTINGS) data.push({...row}); ops.push({op: 'insert', table: t, data: {...row}}); return {...row}; },
    update(t, key, fields) {
      check(t);
      const r = t === SETTINGS ? find(key && key.key) : null;
      if (t === SETTINGS && !r) throw new Error('NOT_FOUND');
      if (r) Object.assign(r, fields);
      ops.push({op: 'update', table: t, key: {...key}, fields: {...fields}}); return 1;
    },
    sequence: fn => fn(self),
    ops: () => ops.slice()
  };
  return self;
}

async function readRound(store, logs) {
  const countReqs = logs.countRequests();
  const [rows, ...counted] = await store.readMany([{kind: 'list', name: SETTINGS, filter: {}}, ...countReqs]).catch(async () =>
    // a COUNT the store cannot answer → counts unknown (null), as the legacy view; the settings must still be read
    [await store.list(SETTINGS, {}), ...countReqs.map(() => NaN)]);
  const counts = counted.some(n => !Number.isFinite(Number(n))) ? null : logs.countsFrom(counted);
  return {rows: rows || [], counts};
}

function registryOver(snapshot, counts, {now, id, refreshLogPolicy}) {
  const policy = () => { const row = snapshot.one(SETTINGS, {key: LOG_SETTING_KEY}); return readLogPolicy(row && row.value); };
  return createSettingsOperations({store: snapshot, security: {now, secretToken: id}, entries: [numericSettings(), stickerSettings(),
    logPolicySettings({policy, manager: {counts: () => counts}, memo: {clear: () => refreshLogPolicy && refreshLogPolicy()}}), photoPolicySettings(), rejectedRetentionSettings(), lifecycleLimitsSettings(), stickerPrintSettings(), publicRegistrationSettings(), dataLifecycleSettings(), vehicleSearchSettings()]});
}

export async function configGet(_p, _principal, ctx) {
  const {rows, counts} = await readRound(ctx.store, ctx.logs);
  // VC-ADR-063: the init / test-data-reset state rides on the same read (the screen shows two use cases, UC-ADMIN-05 / -04)
  // VC-ADR-089 M2: when the nightly job last ran (late = the job has stopped; the screens warn)
  const nightlyRow = rows.find(r => r && r.key === NIGHTLY_RUN_KEY) || null;
  return {...registryOver(settingsSnapshot(rows), counts, ctx)['system.config.get'](), systemLifecycle: systemLifecycleView(rows, ctx.resetEnabled),
    nightlyRun: nightlyRunView(nightlyRow, Date.parse(ctx.now()))};
}

export async function configUpdate(p, principal, ctx) {
  // the Init press limits: the data owner (P6VC_DATA_OWNER_USER_ID) alone, not every system admin (VC-ADR-068)
  if (p && p.values && Object.prototype.hasOwnProperty.call(p.values, LIMITS_KEY)
    && (!ctx.dataOwnerUserId || String(principal && principal.userId) !== String(ctx.dataOwnerUserId))) throw new Error('FORBIDDEN');
  const {rows, counts} = await readRound(ctx.store, ctx.logs);
  const snapshot = settingsSnapshot(rows);
  // the registry validates, plans and "writes" into the snapshot; the memo is refreshed only after the real commit
  registryOver(snapshot, counts, {...ctx, refreshLogPolicy: null})['system.config.update'](p, principal);
  const ops = snapshot.ops();
  const daysBefore = readRejectedDays(rows.find(r => r.key === REJECTED_DAYS_KEY));
  if (ops.length) await ctx.store.writeMany(ops);
  const values = (p && p.values) || {};
  if (Object.prototype.hasOwnProperty.call(values, REJECTED_DAYS_KEY) && values[REJECTED_DAYS_KEY] !== daysBefore)
    await recomputeRejectedExpiry(ctx.store, values[REJECTED_DAYS_KEY]);
  if (ctx.refreshLogPolicy) ctx.refreshLogPolicy(); // this instance writes logs by the new policy from the next request
  return configGet(p, principal, ctx);
}
