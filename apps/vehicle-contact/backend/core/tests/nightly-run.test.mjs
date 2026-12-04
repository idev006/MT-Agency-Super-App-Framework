// VC-ADR-089 M2 (owner 2026-12-04 "ระบบควร maintenance less"): the nightly job leaves one row saying when it last ran; the
// settings read (system.config.get) turns it into a warning when the job has stopped — no one has to open GitHub or Google Cloud.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, asyncStoreOver} from './support/core-harness.mjs';
import {NIGHTLY_RUN_KEY, NIGHTLY_LATE_HOURS, nightlyRunValue, nightlyRunView} from '../src/lib/domain/policies/NightlyRunPolicy.js';
import {TRANSIENT_KEYS} from '../src/lib/domain/policies/LifecyclePolicy.js';
import {JOBS} from '../src/facade/jobs.mjs';

const H = 3600000, NOW = Date.parse('2026-12-04T20:30:00.000Z');
const row = value => ({key: NIGHTLY_RUN_KEY, value: JSON.stringify(value)});

test('NR-01 the view: never ran / ran recently / stopped (more than 48 h) / a broken row = never', () => {
  assert.deepEqual(nightlyRunView(null, NOW), {lastAt: '', status: 'NEVER', backupComplete: false, backupCode: '', late: true});
  const at = new Date(NOW - 20 * H).toISOString();
  assert.deepEqual(nightlyRunView(row({at, status: 'PASS', backupComplete: true, backupCode: ''}), NOW),
    {lastAt: at, status: 'PASS', backupComplete: true, backupCode: '', late: false});
  assert.equal(nightlyRunView(row({at: new Date(NOW - (NIGHTLY_LATE_HOURS + 1) * H).toISOString(), status: 'PASS'}), NOW).late, true);
  assert.equal(nightlyRunView(row({at: new Date(NOW - (NIGHTLY_LATE_HOURS - 1) * H).toISOString(), status: 'PASS'}), NOW).late, false);
  assert.equal(nightlyRunView({key: NIGHTLY_RUN_KEY, value: '{broken'}, NOW).status, 'NEVER');
  assert.equal(nightlyRunView(row({at: 'yesterday'}), NOW).status, 'NEVER');
});

test('NR-02 the stored value: counts and codes only — PASS only when the whole night passed', () => {
  const at = new Date(NOW).toISOString();
  assert.deepEqual(nightlyRunValue({status: 'PASS', backup: {complete: true, code: null}, rows: [{secret: 1}]}, at),
    {at, status: 'PASS', backupComplete: true, backupCode: ''});
  assert.deepEqual(nightlyRunValue({status: 'PARTIAL', backup: {complete: false, code: 'BACKUP_READ_CAP'}}, at),
    {at, status: 'PARTIAL', backupComplete: false, backupCode: 'BACKUP_READ_CAP'});
  assert.equal(nightlyRunValue(null, at).status, 'PARTIAL');
});

test('NR-03 system.config.get carries nightlyRun; NEVER + late before the first night', async () => {
  const h = createAcceptanceHarness();
  const got = assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get');
  assert.equal(got.nightlyRun.status, 'NEVER');
  assert.equal(got.nightlyRun.late, true);
});

test('NR-04 the nightly job (APPLY) writes the row, a dry run writes nothing; the screen then shows it, not late', async () => {
  const h = createAcceptanceHarness();
  const store = asyncStoreOver(h.store);
  const media = {list: async () => ({files: [], nextPageToken: null}), trash: async () => ({}), stat: async () => ({files: []})};
  const nowMs = Date.parse(h.security.now());
  await JOBS['drive-photo-housekeeping']({store, media, apply: false, nowMs});
  assert.equal(h.read('vc_settings').some(r => r.key === NIGHTLY_RUN_KEY), false, 'a dry run wrote the row');
  const report = await JOBS['drive-photo-housekeeping']({store, media, apply: true, nowMs});
  assert.equal(report.nightlyRecorded, true);
  const stored = JSON.parse(h.read('vc_settings').find(r => r.key === NIGHTLY_RUN_KEY).value);
  assert.equal(stored.at, new Date(nowMs).toISOString());
  assert.equal(stored.status, report.status);
  const view = assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get').nightlyRun;
  assert.equal(view.lastAt, stored.at);
  assert.equal(view.late, false);
  // a second night updates the same row (one row, not one per night)
  await JOBS['drive-photo-housekeeping']({store, media, apply: true, nowMs: nowMs + 24 * H});
  assert.equal(h.read('vc_settings').filter(r => r.key === NIGHTLY_RUN_KEY).length, 1);
});

test('NR-05 the row never counts in an Init keep-set (the job may write it between preview and apply)', () => {
  assert.ok(TRANSIENT_KEYS.includes(NIGHTLY_RUN_KEY));
});
