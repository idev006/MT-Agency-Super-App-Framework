// VC-ADR-073 PR 1: the nightly housekeeping expires registration requests nobody reviewed (DataLifecyclePolicy). One read
// round (setting, rejected days, pending requests, campaigns); each expiry = ONE commit of the request update + its audit row.
// Setting OFF (default) or a dry run: counts only — the report is the preview the owner reads before turning it on.
// Effects (FlowRunner): reads, writeMany. Report: counters and 8-char id prefixes only.
import {dataLifecycleRead, readDataLifecycle, duePendingRequests, EXPIRED_STATUS, EXPIRY_ACTOR, EXPIRY_PER_RUN,
  dueApprovedRequests, trimmedApplication, TRIM_ACTOR, TRIM_PER_RUN} from '../../domain/policies/DataLifecyclePolicy.js';
import {REJECTED_DAYS_KEY, readRejectedDays} from '../../domain/policies/RejectedRetentionPolicy.js';

const short = id => String(id).slice(0, 8);

export function* pendingExpiryFlow({apply = false, nowMs, id}) {
  if (!Number.isFinite(nowMs)) throw new Error('INVALID_CLOCK');
  const [settingRow, rejectedRow, pending, campaigns] = yield {reads: [dataLifecycleRead,
    {kind: 'one', name: 'vc_settings', filter: {key: REJECTED_DAYS_KEY}},
    {kind: 'list', name: 'vc_registration_requests', filter: {status: 'PENDING_APPROVAL'}, limit: 5000},
    {kind: 'list', name: 'vc_campaigns', limit: 5000}]};
  const setting = readDataLifecycle(settingRow);
  const keepDays = readRejectedDays(rejectedRow);
  const due = duePendingRequests(pending, new Map((campaigns || []).map(c => [c.campaign_id, c])), nowMs, setting.pendingExpireDays);
  const out = {rule: 'pending-expiry', enabled: setting.pendingExpireEnabled, mode: apply && setting.pendingExpireEnabled ? 'APPLY' : 'COUNT_ONLY',
    days: setting.pendingExpireDays, keepDaysAfter: keepDays, pending: (pending || []).length, due: due.length, expired: 0, failed: 0,
    truncated: due.length > EXPIRY_PER_RUN, sample: due.slice(0, 10).map(r => short(r.request_id))};
  if (out.mode !== 'APPLY') return Object.freeze({...out, status: 'PASS'});
  const at = new Date(nowMs).toISOString(), expireAt = new Date(nowMs + keepDays * 86400000).toISOString();
  for (const r of due.slice(0, EXPIRY_PER_RUN)) {
    try {
      yield {writeMany: [
        {op: 'update', table: 'vc_registration_requests', key: {request_id: r.request_id},
          fields: {status: EXPIRED_STATUS, reviewed_by: EXPIRY_ACTOR, reviewed_at: at, review_reason: 'EXPIRED', expire_at: expireAt}},
        {op: 'insert', table: 'vc_change_audit', data: {audit_id: id(), actor_id: EXPIRY_ACTOR, entity_type: 'registration', entity_id: r.request_id,
          action: 'REGISTRATION_EXPIRED', redacted_summary: `REGISTRATION_EXPIRED campaign closed >${setting.pendingExpireDays}d`, correlation_id: id().slice(0, 16), created_at: at}}]};
      out.expired++;
    } catch { out.failed++; } // e.g. reviewed meanwhile: the next run re-reads
  }
  return Object.freeze({...out, status: out.failed ? 'PARTIAL' : 'PASS'});
}

// VC-ADR-073 PR 2: approved requests drop the applicant's personal data after approvedTrimDays (the vehicle holds the data).
// Same shape as the expiry: OFF / dry run = counts only; each trim = ONE commit of the request update + its audit row.
export function* approvedTrimFlow({apply = false, nowMs, id}) {
  if (!Number.isFinite(nowMs)) throw new Error('INVALID_CLOCK');
  const [settingRow, approved] = yield {reads: [dataLifecycleRead,
    {kind: 'list', name: 'vc_registration_requests', filter: {status: 'APPROVED'}, limit: 5000}]};
  const setting = readDataLifecycle(settingRow);
  const due = dueApprovedRequests(approved, nowMs, setting.approvedTrimDays);
  const out = {rule: 'approved-trim', enabled: setting.approvedTrimEnabled, mode: apply && setting.approvedTrimEnabled ? 'APPLY' : 'COUNT_ONLY',
    days: setting.approvedTrimDays, approved: (approved || []).length, due: due.length, trimmed: 0, failed: 0,
    truncated: due.length > TRIM_PER_RUN, sample: due.slice(0, 10).map(r => short(r.request_id))};
  if (out.mode !== 'APPLY') return Object.freeze({...out, status: 'PASS'});
  const at = new Date(nowMs).toISOString();
  for (const r of due.slice(0, TRIM_PER_RUN)) {
    try {
      yield {writeMany: [
        {op: 'update', table: 'vc_registration_requests', key: {request_id: r.request_id},
          fields: {application_json: JSON.stringify(trimmedApplication(JSON.parse(r.application_json), at))}},
        {op: 'insert', table: 'vc_change_audit', data: {audit_id: id(), actor_id: TRIM_ACTOR, entity_type: 'registration', entity_id: r.request_id,
          action: 'REGISTRATION_TRIMMED', redacted_summary: `REGISTRATION_TRIMMED approved >${setting.approvedTrimDays}d`, correlation_id: id().slice(0, 16), created_at: at}}]};
      out.trimmed++;
    } catch { out.failed++; }
  }
  return Object.freeze({...out, status: out.failed ? 'PARTIAL' : 'PASS'});
}
