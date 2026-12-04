// System settings registry (owner 2026-11-26, brief item 3 accepted "อนุมัติ เริ่ม PR 1").
// system.config.get / system.config.update are built from a list of setting entries instead of wrappers stacked
// around each other. Each entry owns some keys of vc_settings:
//   keys                 the request keys it accepts in system.config.update {values}
//   view(store)          the fields it adds to the system.config.get response
//   prepare(values, store)  checks ITS keys (throws the error code on a bad value) → {rows: [[key, string]], audit: {action, summary}}
//   afterSave()          optional, e.g. clear a memo
// An update is checked in full first (any bad key → nothing is saved), then every row and one audit row per entry
// that changed are written in one store.sequence (all or nothing).
import {PHOTO_POLICY_KEY, parsePhotoPolicy, readPhotoPolicy} from '../../domain/policies/PhotoPolicy.js';
import {REJECTED_DAYS_KEY, parseRejectedDays, readRejectedDays} from '../../domain/policies/RejectedRetentionPolicy.js';
import {DATA_LIFECYCLE_KEY, parseDataLifecycle, readDataLifecycle, dataLifecycleSummary} from '../../domain/policies/DataLifecyclePolicy.js';
import {LIMITS_KEY, parseLimits, readLimits} from '../../domain/policies/LifecyclePolicy.js';
import {STICKER_PRINT_KEY, parseStickerPrint, readStickerPrint, stickerPrintSummary, changedProfileIds} from '../../domain/policies/StickerPrintPolicy.js';
import {loadStickerCategories} from '../../domain/policies/StickerCategoryPolicy.js';
import {PUBLIC_REGISTRATION_KEY, parsePublicRegistration, readPublicRegistration, publicRegistrationSummary} from '../../domain/policies/PublicRegistrationPolicy.js';
import {VEHICLE_SEARCH_KEY, parseVehicleSearch, readVehicleSearch, vehicleSearchSummary} from '../../domain/policies/VehicleSearchPolicy.js';
export function createSettingsOperations({store, security, entries}) {
  const owner = new Map();
  for (const e of entries) for (const k of e.keys) {
    if (owner.has(k)) throw new Error('DUPLICATE_SETTING_KEY');
    owner.set(k, e);
  }
  const get = () => Object.assign({}, ...entries.map(e => e.view(store)));
  function update(p, a) {
    const values = p && p.values;
    if (!values || typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length
      || Object.keys(values).some(k => !owner.has(k))) throw new Error('INVALID_SETTINGS');
    const plans = entries.filter(e => e.keys.some(k => Object.prototype.hasOwnProperty.call(values, k)))
      .map(e => ({e, plan: e.prepare(Object.fromEntries(e.keys.filter(k => Object.prototype.hasOwnProperty.call(values, k))
        .map(k => [k, values[k]])), store)}));
    const at = security.now();
    store.sequence(() => {
      for (const {plan} of plans) {
        for (const [key, value] of plan.rows) {
          const row = {value, updated_by: a.userId, updated_at: at};
          if (store.one('vc_settings', {key})) store.update('vc_settings', {key}, row);
          else store.insert('vc_settings', {key, ...row});
        }
        store.insert('vc_change_audit', {audit_id: security.secretToken(), actor_id: a.userId, entity_type: 'administration',
          entity_id: 'GLOBAL', action: plan.audit.action, redacted_summary: String(plan.audit.summary || plan.audit.action).slice(0, 400),
          correlation_id: security.secretToken().slice(0, 16), created_at: at});
      }
    });
    for (const {e} of plans) if (typeof e.afterSave === 'function') e.afterSave();
    return get();
  }
  return {'system.config.get': () => get(), 'system.config.update': update};
}

// The two numeric settings (session idle timeout, retention days), stored as strings.
export const NUMERIC_SETTING_LIMITS = Object.freeze({idle_timeout_minutes: 480, retention_days: 3650});
export const numericSettings = () => ({
  keys: Object.keys(NUMERIC_SETTING_LIMITS),
  view(store) {
    const byKey = new Map(store.list('vc_settings').map(r => [r.key, r.value]));
    return Object.fromEntries(Object.keys(NUMERIC_SETTING_LIMITS).map(k => [k, byKey.get(k) ?? null]));
  },
  prepare(values) {
    const rows = Object.entries(values).map(([key, value]) => {
      if (!Number.isSafeInteger(value) || value < 1 || value > NUMERIC_SETTING_LIMITS[key]) throw new Error('INVALID_SETTING_VALUE');
      return [key, String(value)];
    });
    return {rows, audit: {action: 'SETTINGS_UPDATED'}};
  }
});

// VC-ADR-065: how long a rejected registration / change request is kept (30–3,650 days, default 90); audited before→after.
// The view always has a number (the default when nothing is stored); the expiry of rows already rejected is recomputed
// by the core after the commit (use-cases/settings.mjs).
export const rejectedRetentionSettings = () => ({
  keys: [REJECTED_DAYS_KEY],
  view: store => ({[REJECTED_DAYS_KEY]: readRejectedDays(store.one('vc_settings', {key: REJECTED_DAYS_KEY}))}),
  prepare(values, store) {
    const next = parseRejectedDays(values[REJECTED_DAYS_KEY]), before = readRejectedDays(store.one('vc_settings', {key: REJECTED_DAYS_KEY}));
    return {rows: [[REJECTED_DAYS_KEY, String(next)]], audit: {action: 'REJECTED_RETENTION_UPDATED', summary: `REJECTED_RETENTION_UPDATED ${before}->${next}d`}};
  }
});

// VC-ADR-049: the photo size policy (max longest side, JPEG quality, max bytes, thumbnail side) — the device resizes to it,
// the server checks uploads against it. Stored as JSON; an unreadable stored value reads as the defaults.
export const photoPolicySettings = () => ({
  keys: [PHOTO_POLICY_KEY],
  view: store => ({[PHOTO_POLICY_KEY]: readPhotoPolicy(store.one('vc_settings', {key: PHOTO_POLICY_KEY}))}),
  prepare(values) {
    const p = parsePhotoPolicy(values[PHOTO_POLICY_KEY]);
    return {rows: [[PHOTO_POLICY_KEY, JSON.stringify(p)]],
      audit: {action: 'PHOTO_POLICY_UPDATED', summary: `photo_policy:maxSide=${p.maxSide},quality=${p.quality},maxBytes=${p.maxBytes},thumbSide=${p.thumbSide},minSide=${p.minSide},orientation=${p.orientation}`}};
  }
});

// VC-ADR-068 (owner 2026-12-01 "อะไรที่ system admin ควรตั้งค่าได้ก็ให้เขาเป็นคนทำ"): the Init press limits. Every value has a
// safe range (LifecyclePolicy.LIMIT_RANGES); only the DATA OWNER may change them — the core's system.config.update checks
// that before the registry runs. Audited before→after.
export const lifecycleLimitsSettings = () => ({
  keys: [LIMITS_KEY],
  view: store => ({[LIMITS_KEY]: readLimits(store.one('vc_settings', {key: LIMITS_KEY}))}),
  prepare(values, store) {
    const next = parseLimits(values[LIMITS_KEY]), before = readLimits(store.one('vc_settings', {key: LIMITS_KEY}));
    const text = l => Object.keys(l).map(k => k + '=' + l[k]).join(',');
    return {rows: [[LIMITS_KEY, JSON.stringify(next)]], audit: {action: 'LIFECYCLE_LIMITS_UPDATED', summary: `LIFECYCLE_LIMITS_UPDATED ${text(before)} -> ${text(next)}`}};
  }
});

// VC-ADR-070 (owner 2026-12-01 "เรื่องเหล่านี้ ... ให้ systemadmin ตั้งค่าได้"): the print-shop profiles + the sticker sizes offered.
// A system admin sets it; a size an active person type uses cannot be removed (change the type first). Audited before -> after.
export const stickerPrintSettings = () => ({
  keys: [STICKER_PRINT_KEY],
  view: store => ({[STICKER_PRINT_KEY]: readStickerPrint(store.one('vc_settings', {key: STICKER_PRINT_KEY}))}),
  prepare(values, store) {
    const used = [...new Set(loadStickerCategories(store).filter(c => c.active).map(c => c.size))];
    const next = parseStickerPrint(values[STICKER_PRINT_KEY], used), before = readStickerPrint(store.one('vc_settings', {key: STICKER_PRINT_KEY}));
    const changed = changedProfileIds(before, next); // only what this save changed (the audit row keeps 400 characters)
    return {rows: [[STICKER_PRINT_KEY, JSON.stringify(next)]],
      audit: {action: 'STICKER_PRINT_UPDATED', summary: `STICKER_PRINT_UPDATED ${stickerPrintSummary(before, changed)} -> ${stickerPrintSummary(next, changed)}`}};
  }
});

// VC-ADR-071: the public registration path (switch, limits per IP, the notice on the form). System admin, audited before -> after.
// VC-ADR-073 PR 1: the data lifecycle (pending requests expire; OFF by default). Audited before → after.
export const dataLifecycleSettings = () => ({
  keys: [DATA_LIFECYCLE_KEY],
  view: store => ({[DATA_LIFECYCLE_KEY]: readDataLifecycle(store.one('vc_settings', {key: DATA_LIFECYCLE_KEY}))}),
  prepare(values, store) {
    const next = parseDataLifecycle(values[DATA_LIFECYCLE_KEY]), before = readDataLifecycle(store.one('vc_settings', {key: DATA_LIFECYCLE_KEY}));
    return {rows: [[DATA_LIFECYCLE_KEY, JSON.stringify(next)]], audit: {action: 'DATA_LIFECYCLE_UPDATED', summary: `DATA_LIFECYCLE_UPDATED ${dataLifecycleSummary(before)} -> ${dataLifecycleSummary(next)}`}};
  }
});

export const publicRegistrationSettings = () => ({
  keys: [PUBLIC_REGISTRATION_KEY],
  view: store => ({[PUBLIC_REGISTRATION_KEY]: readPublicRegistration(store.one('vc_settings', {key: PUBLIC_REGISTRATION_KEY}))}),
  prepare(values, store) {
    const next = parsePublicRegistration(values[PUBLIC_REGISTRATION_KEY]), before = readPublicRegistration(store.one('vc_settings', {key: PUBLIC_REGISTRATION_KEY}));
    return {rows: [[PUBLIC_REGISTRATION_KEY, JSON.stringify(next)]], audit: {action: 'PUBLIC_REGISTRATION_UPDATED', summary: `PUBLIC_REGISTRATION_UPDATED ${publicRegistrationSummary(before)} -> ${publicRegistrationSummary(next)}`}};
  }
});

// BRIEF_SMART_VEHICLE_SEARCH_20261204: the partial vehicle search limits (list size, searches per user per hour); audited before→after
export const vehicleSearchSettings = () => ({
  keys: [VEHICLE_SEARCH_KEY],
  view: store => ({[VEHICLE_SEARCH_KEY]: readVehicleSearch(store.one('vc_settings', {key: VEHICLE_SEARCH_KEY}))}),
  prepare(values, store) {
    const next = parseVehicleSearch(values[VEHICLE_SEARCH_KEY]), before = readVehicleSearch(store.one('vc_settings', {key: VEHICLE_SEARCH_KEY}));
    return {rows: [[VEHICLE_SEARCH_KEY, JSON.stringify(next)]], audit: {action: 'VEHICLE_SEARCH_UPDATED', summary: `VEHICLE_SEARCH_UPDATED ${vehicleSearchSummary(before)} -> ${vehicleSearchSummary(next)}`}};
  }
});
