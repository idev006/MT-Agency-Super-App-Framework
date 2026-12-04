// VC-ADR-088 PR 2: the bot check of the public path (BotProof.js + use-cases/bot-check.mjs). The harness attaches a fresh
// proof to every public call; these tests pass {botProof} themselves to try the ways a bot would get it wrong.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {BOT_PROOF_BITS, BOT_PROOF_WINDOW_S, botProofInput, checkBotProof, leadingZeroBits, sha256HexOf, solveBotProof} from '../src/lib/domain/policies/BotProof.js';

const node = s => createHash('sha256').update(s, 'utf8').digest('hex');
const STATUS = {receiptCode: 'P6-AAAA-AA', phoneLast4: '0000'};
const secsOf = h => Math.floor(Date.parse(h.now()) / 1000);
const status = (h, botProof, extra = {}) => h.call('registrations.status', STATUS, null, {anonymous: true, botProof, ...extra});

test('BC-01 the shared SHA-256 equals node:crypto; zero bits are counted right; a solved proof checks', async () => {
  for (const s of ['', 'abc', 'ทะเบียน กท 1234', 'x'.repeat(55), 'x'.repeat(56), 'y'.repeat(200)]) assert.equal(sha256HexOf(s), node(s), s.length);
  assert.deepEqual(['ffff', '0fff', '00ff', '001f', '0000'].map(leadingZeroBits), [0, 4, 8, 11, 16]);
  const proof = await solveBotProof({op: 'owners.activate', nowSeconds: 1764835200});
  const [secs, nonce] = proof.split('.');
  assert.ok(leadingZeroBits(node(botProofInput('owners.activate', secs, nonce))) >= BOT_PROOF_BITS);
  assert.equal(checkBotProof({proof, op: 'owners.activate', nowSeconds: 1764835200, sha256Hex: node}).length, 64);
});

test('BC-02 no proof, a malformed one, one for another operation, one too far in time, a weak one → BOT_CHECK_FAILED', async () => {
  const h = createAcceptanceHarness(), now = secsOf(h);
  const forOther = await solveBotProof({op: 'owners.activate', nowSeconds: now, sha256Hex: node});
  const old = await solveBotProof({op: 'registrations.status', nowSeconds: now - BOT_PROOF_WINDOW_S - 60, sha256Hex: node});
  let weak = 0; while (leadingZeroBits(node(botProofInput('registrations.status', String(now), weak.toString(36)))) >= 8) weak++;
  for (const [why, proof] of [['none', null], ['malformed', 'abc.def!'], ['other op', forOther], ['too old', old], ['weak', `${now}.${weak.toString(36)}`]])
    assertError(assert, await status(h, proof), 'BOT_CHECK_FAILED', why);
  // refused before the operation: the lookup itself was never counted
  assert.equal(h.read('vc_rate_limits').filter(r => !r.key.startsWith('bp:')).length, 0);
});

test('BC-03 a good proof lets the request through once; the same proof again is refused', async () => {
  const h = createAcceptanceHarness();
  const proof = await solveBotProof({op: 'registrations.status', nowSeconds: secsOf(h), sha256Hex: node});
  assertError(assert, await status(h, proof), 'RECEIPT_NOT_FOUND', 'first: the operation ran');
  assertError(assert, await status(h, proof), 'BOT_CHECK_FAILED', 'replay');
  assert.equal(h.read('vc_rate_limits').filter(r => r.key.startsWith('bp:')).length, 1);
  // a phone whose clock is hours off still works (the window is wide; replay is stopped by the record)
  const skewed = await solveBotProof({op: 'registrations.status', nowSeconds: secsOf(h) - 6 * 3600, sha256Hex: node});
  assertError(assert, await status(h, skewed), 'RECEIPT_NOT_FOUND', 'skewed clock');
});

test('BC-04 only staff intake skips it (its session is checked); a made-up token on a public lookup does not', async () => {
  const h = createAcceptanceHarness();
  const junk = await h.core.dispatch({apiVersion: 'v1', group: 'registrations', action: 'status', payload: STATUS, sessionToken: 'x'.repeat(64), requestId: 'bc04'}, 'POST');
  assertError(assert, junk, 'BOT_CHECK_FAILED', 'junk token, no proof');
  const org = await h.createOrganization(), c = await h.createCampaign();
  const staff = await h.call('registrations.submit', h.registrationPayload(c.campaignToken, org, await h.stagePhotos(c.campaignToken), {idempotencyKey: 'bc04'}));
  assertOk(assert, staff, 'staff intake without a proof');
});

test('BC-05 the envelope field is a short string or the request is BAD_REQUEST', async () => {
  const h = createAcceptanceHarness();
  for (const botProof of ['9'.repeat(41), 12345]) {
    const r = await h.core.dispatch({apiVersion: 'v1', group: 'registrations', action: 'status', payload: STATUS, botProof, requestId: 'bc05'}, 'POST');
    assertError(assert, r, 'BAD_REQUEST', String(botProof).slice(0, 8));
  }
});
