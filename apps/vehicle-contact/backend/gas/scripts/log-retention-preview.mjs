// R17 (#308) — READ-ONLY preview of applying the log policy (VC-ADR-040) to old log rows: rows written before the policy
// existed carry no expire_at, so Firestore TTL never deletes them. This counts, per kind, the rows without expire_at and
// what the current policy would do to them (expire_at = created_at + days): already past → TTL would delete them within
// about a day of applying; still in the future → kept until then; days 0 (keep forever) → nothing changes.
// It writes NOTHING and prints counts only (no ids, no row data). Applying is a separate, owner-confirmed step.
//   node scripts/log-retention-preview.mjs            → one line: R17_PREVIEW {...}
import './load-env.mjs';
import fs from 'node:fs';
import {GoogleAuth} from 'google-auth-library';
import {LOG_TABLES, LOG_SETTING_KEY, LOG_EXPIRE_FIELD, readLogPolicy, logDecision} from '../../core/src/lib/domain/policies/LogPolicy.js';

const key = JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
const http = await new GoogleAuth({credentials: key, scopes: ['https://www.googleapis.com/auth/datastore']}).getClient();
const base = `https://firestore.googleapis.com/v1/projects/${process.env.FIRESTORE_PROJECT_ID || key.project_id}/databases/(default)/documents`;
const str = f => (f && (f.stringValue ?? f.timestampValue)) || '';

// the policy as stored (missing / unreadable → defaults, the same rule the backend uses)
const setting = (await http.request({url: base + ':runQuery', method: 'POST', data: {structuredQuery: {from: [{collectionId: 'vc_settings'}],
  where: {fieldFilter: {field: {fieldPath: 'key'}, op: 'EQUAL', value: {stringValue: LOG_SETTING_KEY}}}, limit: 1}}})).data.find(x => x.document);
const policy = readLogPolicy(setting ? str(setting.document.fields.value) : '');

const nowMs = Date.now();
const nowIso = new Date(nowMs).toISOString();
const report = {};
let scanned = 0;
for (const table of LOG_TABLES) {
  let pageToken = '';
  do {
    const mask = ['created_at', 'lookup_source', 'action', LOG_EXPIRE_FIELD].map(f => 'mask.fieldPaths=' + f).join('&');
    const {data} = await http.request({url: `${base}/${table}?pageSize=300&${mask}${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`});
    for (const doc of data.documents || []) {
      scanned++;
      const f = doc.fields || {};
      const row = {created_at: str(f.created_at), lookup_source: str(f.lookup_source), action: str(f.action)};
      const d = logDecision(policy, table, row, nowIso);
      const k = (report[(d.code || 'UNGOVERNED') + ' ' + table] ||= {rows: 0, hasExpiry: 0, missingExpiry: 0, wouldExpireNow: 0, wouldExpireLater: 0, keptForever: 0, noCreatedAt: 0, oldest: null});
      k.rows++;
      if (row.created_at && (!k.oldest || row.created_at < k.oldest)) k.oldest = row.created_at.slice(0, 10);
      if (f[LOG_EXPIRE_FIELD]) { k.hasExpiry++; continue; }
      k.missingExpiry++;
      if (!row.created_at) k.noCreatedAt++;
      else if (!d.expireAt) k.keptForever++;
      else if (Date.parse(d.expireAt) <= nowMs) k.wouldExpireNow++;
      else k.wouldExpireLater++;
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);
}
const totals = Object.values(report).reduce((t, k) => ({missingExpiry: t.missingExpiry + k.missingExpiry, wouldExpireNow: t.wouldExpireNow + k.wouldExpireNow}), {missingExpiry: 0, wouldExpireNow: 0});
console.log('R17_PREVIEW ' + JSON.stringify({at: nowIso, readOnly: true, scanned, policy, totals, byKind: report}));
