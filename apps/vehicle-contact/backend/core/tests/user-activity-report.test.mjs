// UC-ADMIN-13 PR 2 (VC-ADR-090): audit.userActivityReport — the complete activity of one user in a date range as a PDF,
// its SHA-256 recorded (USER_ACTIVITY_REPORTED) — and audit.verifyActivityReport, which answers from that record.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createAcceptanceHarness, assertOk, assertError, SAMPLE_PASSWORD} from './support/core-harness.mjs';
import {renderActivityReport} from '../src/adapters/pdf/activity-report-pdf.mjs';
import {REPORT_MAX_ROWS, auditUserActivityReport} from '../src/use-cases/user-activity-report.mjs';
import {readLogPolicy} from '../src/lib/domain/policies/LogPolicy.js';

async function world() {
  const h = createAcceptanceHarness();
  assert.equal((await h.call('auth.login', {username: 'staff', password: 'wrong-password-1'})).ok, false);
  assertOk(assert, await h.call('auth.login', {username: 'staff', password: SAMPLE_PASSWORD}), 'login');
  assertOk(assert, await h.as('staff', 'vehicles.lookup', {query: 'ฮฮ 999'}), 'search');
  return h;
}
const report = (h, payload, as = 'sys') => h.as(as, 'audit.userActivityReport', payload);
const pdfOf = r => Buffer.from(r.pdfBase64, 'base64');
const lookups = (h, n, at, tag = 'a') => { for (let i = 0; i < n; i++) h.store.insert('vc_lookup_audit', {audit_id: `bulk-${tag}-${i}`, actor_id: 'u-staff', vehicle_id: 'SEARCH',
  lookup_source: 'SEARCH', result: 'NOT_FOUND', query_text: 'กก|1|', created_at: at(i)}); };

test('RPT-01 only audit.read may make or check a report', async () => {
  const h = await world();
  for (const role of ['staff', 'reg', 'owner']) {
    assertError(assert, await report(h, {userId: 'u-staff'}, role), 'FORBIDDEN', role);
    assertError(assert, await h.as(role, 'audit.verifyActivityReport', {sha256: 'a'.repeat(64)}), 'FORBIDDEN', role);
  }
});

test('RPT-02 a PDF of every row the activity screen counts; the hash is of exactly the bytes sent', async () => {
  const h = await world();
  const all = assertOk(assert, await h.as('sys', 'audit.userActivity', {userId: 'u-staff', page: 1, pageSize: 100}), 'activity');
  const r = assertOk(assert, await report(h, {userId: 'u-staff', reference: 'หนังสือ ทดสอบ 1/2569'}), 'report');
  const bytes = pdfOf(r);
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  assert.equal(r.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual([r.rows, r.size, r.contentType, r.username, r.reference], [all.total, bytes.length, 'application/pdf', 'staff', 'หนังสือ ทดสอบ 1/2569']);
  assert.match(r.reportId, /^UAR-\d{8}-[0-9a-f]{8}$/); assert.equal(r.fileName, r.reportId + '.pdf');
  assert.ok(r.pages >= 2, 'cover + table');
  assertError(assert, await report(h, {userId: 'u-nobody'}), 'USER_NOT_FOUND', 'unknown user');
});

test('RPT-03 the hash is recorded; verify says match for that file only', async () => {
  const h = await world();
  const r = assertOk(assert, await report(h, {userId: 'u-staff', from: '2020-01-01', reference: 'ref-1'}), 'report');
  const rows = h.read('vc_change_audit').filter(x => x.action === 'USER_ACTIVITY_REPORTED');
  assert.deepEqual(rows.map(x => [x.actor_id, x.entity_type, x.entity_id]), [['u-sys', 'activity_report', r.sha256]]);
  const ok = assertOk(assert, await h.as('sys', 'audit.verifyActivityReport', {sha256: r.sha256.toUpperCase()}), 'verify');
  assert.deepEqual([ok.match, ok.reportId, ok.userId, ok.username, ok.from, ok.reference, ok.rows, ok.pages, ok.issuedBy],
    [true, r.reportId, 'u-staff', 'staff', '2020-01-01', 'ref-1', r.rows, r.pages, 'u-sys']);
  const changed = createHash('sha256').update(Buffer.concat([pdfOf(r), Buffer.from(' ')])).digest('hex');
  assert.equal(assertOk(assert, await h.as('sys', 'audit.verifyActivityReport', {sha256: changed}), 'changed').match, false);
  assertError(assert, await h.as('sys', 'audit.verifyActivityReport', {sha256: 'not-a-hash'}), 'INVALID_REQUEST', 'bad hash');
});

test('RPT-04 the date range (Bangkok days) and its checks', async () => {
  const h = await world();
  lookups(h, 3, i => `2026-01-0${i + 1}T17:30:00.000Z`); // 00:30 Bangkok on 2, 3, 4 Jan
  const range = (from, to) => ({userId: 'u-staff', ...(from ? {from} : {}), ...(to ? {to} : {})});
  const rowsIn = async (from, to) => assertOk(assert, await report(h, range(from, to)), `${from}..${to}`).rows;
  assert.equal(await rowsIn('2026-01-02', '2026-01-03'), 2);
  assert.equal(await rowsIn('2026-01-04', '2026-01-04'), 1);
  assert.equal(await rowsIn('2099-01-01', undefined), 0);
  for (const [from, to] of [['2026-01-05', '2026-01-04'], ['2026/01/01', undefined], [undefined, 'yesterday']])
    assertError(assert, await report(h, range(from, to)), 'INVALID_REQUEST', `${from}..${to}`);
  assertError(assert, await report(h, {userId: 'u-staff', reference: 'x'.repeat(201)}), 'INVALID_REQUEST', 'long reference');
});

test('RPT-05 read in cursor batches to the last row; past the cap → REPORT_TOO_LARGE, nothing recorded', async () => {
  const h = await world();
  lookups(h, 1203, i => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString());
  assert.equal(assertOk(assert, await report(h, {userId: 'u-staff', from: '2026-01-01', to: '2026-01-01'}), 'batches').rows, 1203);
  // a trail that never ends (fake store): stops at the cap, renders and writes nothing
  let n = 0, wrote = 0, rendered = 0;
  const store = {readMany: async () => [{user_id: 'u-x', username_normalized: 'x'}, [], null, null], writeMany: async () => { wrote += 1; },
    pageNewest: async () => ({rows: Array.from({length: 500}, () => ({audit_id: 'r' + (n += 1), created_at: '2026-01-01T00:00:00.000Z'})), next: {seq: 1, ids: []}})};
  await assert.rejects(auditUserActivityReport({userId: 'u-x'}, {userId: 'u-sys'}, {store, sha256: x => x, id: () => '0'.repeat(64),
    now: () => '2026-12-04T00:00:00.000Z', reports: {activityReport: async () => { rendered += 1; }}}), /REPORT_TOO_LARGE/);
  assert.deepEqual([n > REPORT_MAX_ROWS, n <= REPORT_MAX_ROWS + 500, wrote, rendered], [true, true, 0, 0]);
});

test('RPT-06 the same model gives the same bytes (so the hash names one file)', async () => {
  const m = {reportId: 'UAR-20261204-00000000', generatedAt: '2026-12-04T13:40:00.000Z', range: {from: '', to: ''}, reference: '',
    policy: readLogPolicy(null), maker: {username: 'sys', displayName: 'ผู้ดูแล'}, total: 1, summary: [['เข้าสู่ระบบสำเร็จ', 1]],
    subject: {username: 'staff', displayName: 'ทดสอบ', org: 'สภ.ทดสอบ', roles: ['STAFF'], status: 'ACTIVE', createdAt: ''},
    rows: [{kind: 'LOGIN', eventId: 'e1', at: '2026-12-04T13:00:00.000Z', action: 'LOGIN', result: 'SUCCESS', plate: '', province: '', query: '', ip: '1.2.3.4'}]};
  const [a, b] = [await renderActivityReport(m), await renderActivityReport(m)];
  assert.ok(a.bytes.equals(b.bytes)); assert.equal(a.pages, b.pages);
});

test('RPT-07 every action code the core writes has a Thai label (no English code in a report)', async () => {
  const {CHANGE_LABEL} = await import('../src/lib/domain/policies/ActivityLabels.js');
  const fs = await import('node:fs'), path = await import('node:path');
  const src = path.resolve(import.meta.dirname, '../src');
  const walk = d => fs.readdirSync(d, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const codes = new Set();
  for (const f of walk(src).filter(x => /\.(m?js)$/.test(x) && !x.endsWith('ActivityLabels.js'))) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/action\s*:\s*['"]([A-Z][A-Z0-9_]{2,}[A-Z0-9])['"]/g)) codes.add(m[1]);
    // audit(…, 'CODE') / auditRow(…, 'CODE') and the "cond ? 'A' : 'B'" form inside them
    for (const m of text.matchAll(/\baudit(?:Row)?\([^;]*?['"]([A-Z][A-Z0-9_]{2,}[A-Z0-9])['"]\)/g)) codes.add(m[1]);
    for (const m of text.matchAll(/\baudit(?:Row)?\([^;]*?\?\s*['"]([A-Z][A-Z0-9_]{2,}[A-Z0-9])['"]\s*:/g)) codes.add(m[1]);
    for (const m of text.matchAll(/['"](BACKUP_RESTORE_[A-Z]+)['"]/g)) codes.add(m[1]);
  }
  for (const d of ['APPROVE', 'REJECT']) codes.add('CHANGE_' + d);
  codes.delete('LOGIN'); // the sign-in rows of the report itself, not a change
  assert.deepEqual([...codes].filter(c => !CHANGE_LABEL[c]).sort(), []);
});
