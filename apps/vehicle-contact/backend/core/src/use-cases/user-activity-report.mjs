// audit.userActivityReport (UC-ADMIN-13 PR 2, VC-ADR-090): the complete activity of ONE user in a range (Bangkok days or
// minutes) as a signed-off A4 PDF for a legal request — every row the system still keeps, read in cursor batches, never a
// sample. kinds narrows it to one question (owner 2026-12-04): LOOKUP = what did this user look up, LOGIN = when did this
// user sign in. The SHA-256 of the file is recorded in vc_change_audit (USER_ACTIVITY_REPORTED, entity_id = the hash), so
// anyone holding a copy can later ask the system whether it is unchanged (audit.verifyActivityReport, report-reading.mjs).
import {kindsOf, loginDigestOf, lookupRow, changeRow, loginRow, withPlates} from './user-activity.mjs';
import {BATCH, newBudget, newestFirst, rangeOf, readTrail, recordReport, referenceOf, reportIdOf} from './report-reading.mjs';
import {LOG_SETTING_KEY, readLogPolicy} from '../lib/domain/policies/LogPolicy.js';
import {SUMMARY_LINES, reportTitleOf, summaryKeyOf} from '../lib/domain/policies/ActivityLabels.js';
import {PROVINCE_LIST} from './vehicle-search.mjs';

export {REPORT_MAX_ROWS, REPORT_MAX_SCAN, auditVerifyActivityReport} from './report-reading.mjs';
const PROVINCES = new Map(PROVINCE_LIST);

const need = v => { if (typeof v !== 'string' || !v.trim() || v.length > 256) throw new Error('INVALID_USER_ID'); return v.trim(); };

export async function auditUserActivityReport(p, actor, {store, sha256, id, now, reports}) {
  if (!reports) throw new Error('REPORTS_NOT_CONFIGURED');
  const userId = need(p.userId), range = rangeOf(p), reference = referenceOf(p.reference), kinds = kindsOf(p.kinds);
  const [user, roles, maker, setting] = await store.readMany([{kind: 'one', name: 'vc_users', filter: {user_id: userId}},
    {kind: 'list', name: 'vc_user_roles', filter: {user_id: userId}}, {kind: 'one', name: 'vc_users', filter: {user_id: actor.userId}},
    {kind: 'one', name: 'vc_settings', filter: {key: LOG_SETTING_KEY}}]);
  if (!user) throw new Error('USER_NOT_FOUND');
  const [org] = user.org_id ? await store.readMany([{kind: 'one', name: 'vc_organizations', filter: {organization_id: user.org_id}}]) : [null];
  const budget = newBudget();
  const trails = [{kind: 'LOOKUP', name: 'vc_lookup_audit', filter: {actor_id: userId}, map: lookupRow},
    {kind: 'CHANGE', name: 'vc_change_audit', filter: {actor_id: userId}, map: changeRow},
    {kind: 'LOGIN', name: 'vc_security_events', filter: {username_digest: loginDigestOf(user, sha256)}, map: loginRow}].filter(t => kinds.includes(t.kind));
  const rows = [];
  for (const t of trails) rows.push(...await readTrail(store, t, range, budget));
  rows.sort(newestFirst);
  for (let i = 0; i < rows.length; i += BATCH) await withPlates(store, rows.slice(i, i + BATCH));
  for (const r of rows) r.province = PROVINCES.get(r.province) || r.province;
  const counts = new Map();
  for (const r of rows) counts.set(summaryKeyOf(r), (counts.get(summaryKeyOf(r)) || 0) + 1);
  const generatedAt = now(), reportId = reportIdOf('UAR', generatedAt, id), title = reportTitleOf(p.kinds === undefined ? [] : kinds);
  const pdf = await reports.activityReport({reportId, title, kinds, generatedAt, range: range.text, reference, policy: readLogPolicy(setting && setting.value),
    maker: {username: String(maker && maker.username_normalized || actor.userId), displayName: String(maker && maker.display_name || '')},
    subject: {username: String(user.username_normalized || ''), displayName: String(user.display_name || ''), status: String(user.status || ''),
      org: String(org && org.name || user.org_id || ''), createdAt: user.created_at || '',
      roles: (roles || []).filter(r => !r.status || r.status === 'ACTIVE').map(r => String(r.role_id)).sort()},
    summary: SUMMARY_LINES.filter(([k]) => counts.has(k)).map(([k, label]) => [label, counts.get(k)]), total: rows.length,
    rows: rows.map(({kind, eventId, at, action, result, plate, province, query, ip}) => ({kind, eventId, at, action, result, plate, province, query, ip}))});
  const details = {reportId, title, userId, username: String(user.username_normalized || ''), kinds, from: range.text.from, to: range.text.to,
    reference, rows: rows.length, pages: pdf.pages};
  await recordReport(store, {action: 'USER_ACTIVITY_REPORTED', entityType: 'activity_report', actor, pdf, details, id, at: generatedAt});
  return {...details, sha256: pdf.sha256, size: pdf.size, fileName: `${reportId}.pdf`, contentType: 'application/pdf', pdfBase64: pdf.base64};
}
