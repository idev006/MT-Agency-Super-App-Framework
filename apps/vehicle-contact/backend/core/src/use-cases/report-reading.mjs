// What every legal-request report shares (UC-ADMIN-13, VC-ADR-090): the range (Bangkok days or minutes), the request
// letter, reading a whole trail in cursor batches (never a sample) under one row / scan budget, recording the issued file's
// SHA-256 in vc_change_audit, and answering "did the system issue this file?" from that record.
import {rangeEdgeMs} from '../lib/domain/policies/ActivityLabels.js';

export const REPORT_MAX_ROWS = 20000; // one PDF; more → ask for a shorter range
export const REPORT_MAX_SCAN = 100000; // rows newer than "to" are read and skipped; past this the range is too far back
export const BATCH = 500;
// action code → the kind of report it records (entity_id = the file's SHA-256)
export const REPORT_RECORDS = Object.freeze({USER_ACTIVITY_REPORTED: 'USER', VEHICLE_ACCESS_REPORTED: 'VEHICLE'});

// {from, to} ('YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm', Bangkok) → their first / last millisecond (null = open)
export function rangeOf(p) {
  const from = rangeEdgeMs(p.from, false), to = rangeEdgeMs(p.to, true);
  if (Number.isNaN(from) || Number.isNaN(to) || (from !== null && to !== null && from > to)) throw new Error('INVALID_DATE_RANGE');
  return {from, to, text: {from: p.from || '', to: p.to || ''}};
}

export function referenceOf(v) {
  if (v === undefined) return '';
  if (typeof v !== 'string' || v.length > 200) throw new Error('INVALID_REFERENCE');
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
}

export const newBudget = () => ({rows: 0, scanned: 0});

// every row of one trail inside [from, to], newest first
export async function readTrail(store, source, range, budget) {
  const out = [];
  let after = null;
  for (;;) {
    const {rows, next} = await store.pageNewest(source.name, source.filter, {limit: BATCH, after});
    for (const r of rows) {
      if ((budget.scanned += 1) > REPORT_MAX_SCAN) throw new Error('REPORT_TOO_LARGE');
      const at = Date.parse(r.created_at);
      if (range.to !== null && at > range.to) continue;
      if (range.from !== null && at < range.from) return out;
      out.push(source.map(r));
      if ((budget.rows += 1) > REPORT_MAX_ROWS) throw new Error('REPORT_TOO_LARGE');
    }
    if (!next) return out;
    after = next;
  }
}

export const newestFirst = (a, b) => String(b.at).localeCompare(String(a.at)) || String(b.eventId).localeCompare(String(a.eventId));
export const reportIdOf = (prefix, generatedAt, id) => `${prefix}-${generatedAt.slice(0, 10).replace(/-/g, '')}-${id().slice(0, 8)}`;

export function recordReport(store, {action, entityType, actor, pdf, details, id, at}) {
  return store.writeMany([{op: 'insert', table: 'vc_change_audit', data: {audit_id: id(), actor_id: actor.userId, entity_type: entityType,
    entity_id: pdf.sha256, action, redacted_summary: JSON.stringify(details), correlation_id: id().slice(0, 16), created_at: at}}]);
}

// audit.verifyActivityReport: the SHA-256 the reader computed of their copy → what was recorded when it was issued
export async function auditVerifyActivityReport(p, _actor, {store}) {
  const hash = String(p.sha256 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('INVALID_SHA256');
  return {sha256: hash, match: false, ...await recorded(store, hash)};
}
async function recorded(store, hash) {
  const [row] = await store.readMany([{kind: 'one', name: 'vc_change_audit', filter: {entity_id: hash}}]);
  if (!row || !REPORT_RECORDS[row.action]) return {};
  let d = {};
  try { d = JSON.parse(row.redacted_summary || '{}'); } catch { d = {}; }
  return {match: true, reportKind: REPORT_RECORDS[row.action], reportId: d.reportId || '', title: d.title || '', userId: d.userId || '',
    username: d.username || '', kinds: Array.isArray(d.kinds) ? d.kinds : [], plate: d.plate || '', province: d.province || '',
    from: d.from || '', to: d.to || '', reference: d.reference || '', rows: Number(d.rows) || 0, pages: Number(d.pages) || 0,
    issuedAt: row.created_at || '', issuedBy: row.actor_id || ''};
}
