// The public receipt checks of the owner development runner (split out for the file-size rule, VC-ADR-077):
//  - registrations.status (VC-ADR-071) and owners.activate (VC-ADR-086) answer one code for any miss, no session
//  - VC-ADR-086 success path: the suite's own approved synthetic request → the owner activates with its receipt + the
//    contact phone and a random password (never printed) → signs in with the phone → sees the vehicle in vehicles.listMine.
//    The synthetic phone's OWNER account stays in DEV (one per phone: every run sets a new password on the same account).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {BOT_PROOF_OPS, solveBotProof} from '../../core/src/lib/domain/policies/BotProof.js';

export async function publicReceiptChecks({test, request, ok, receiptCode, phone, vehicleId}) {
  const MISSES = [['REGISTRATIONS.STATUS', 'registrations.status', {receiptCode: 'P6-AAAA-AA', phoneLast4: '0000'}, 'RECEIPT_NOT_FOUND'],
    ['OWNERS.ACTIVATE', 'owners.activate', {receiptCode: 'P6-AAAA-AA', phone: '0800000000', newPassword: 'x'.repeat(12)}, 'ACTIVATION_NOT_MATCHED']];
  for (const [name, op, payload, code] of MISSES) {
    await test(name, op, async () => {
      const r = await request(op, payload);
      assert.equal(r.ok, false); assert.ok([code, 'RATE_LIMITED'].includes(r.error.code), JSON.stringify(r.error));
    });
  }
  await test('OWNERS.ACTIVATE.SUCCESS', 'owners.activate', async () => {
    const newPassword = crypto.randomBytes(18).toString('base64url');
    const local = '0' + String(phone).replace(/^\+66/, '');
    const done = ok(await request('owners.activate', {receiptCode, phone, newPassword}));
    assert.equal(done.username, local); assert.equal(done.linked, true);
    const login = ok(await request('auth.login', {username: local, password: newPassword}));
    const mine = ok(await request('vehicles.listMine', {}, login.sessionToken));
    assert.ok((mine.items || mine).some(v => v.vehicleId === vehicleId), 'the activated owner sees the vehicle');
    await request('auth.logout', {}, login.sessionToken);
  });
}

// vehicles.lookup by a STAFF token: the old full call, then the partial search (VC-ADR-087) — the suite's plate is
// TST + 8 unique digits, so the number alone and TST + number each find exactly this vehicle (the full view); a series
// alone answers a list without contacts (or the single vehicle); too little to search is refused.
export async function vehicleLookupChecks({test, request, ok, plate, token, vehicleId}) {
  await test('VEHICLES.LOOKUP', 'vehicles.lookup', async () => {
    assert.equal(ok(await request('vehicles.lookup', {plate, province: 'TH-10'}, token)).vehicleId, vehicleId);
  });
  await test('VEHICLES.LOOKUP.PARTIAL', 'vehicles.lookup', async () => {
    const number = plate.replace(/^\D+/, '');
    for (const query of [number, 'TST ' + number, 'TST-' + number]) { // no province: the suite's vehicle has the made-up code TH-10 (LK-08 covers real codes offline)
      const one = ok(await request('vehicles.lookup', {query}, token));
      assert.equal(one.vehicleId, vehicleId, query); assert.ok(Array.isArray(one.contacts), query);
    }
    const list = ok(await request('vehicles.lookup', {query: 'TST'}, token));
    if (list.candidates) assert.ok(list.total >= 1 && list.candidates.every(c => !('contacts' in c)), 'list without contacts');
    else assert.ok(list.vehicleId, 'one vehicle');
    const short = await request('vehicles.lookup', {query: '12'}, token);
    assert.equal(short.ok, false); assert.equal(short.error.code, 'SEARCH_TOO_SHORT');
  });
}

// VC-ADR-088: a public call (no session) to a bot-checked operation carries a proof of work, like the web app (random start:
// two calls in the same second never send the same proof)
export async function botProofFor(op, token) {
  if (token || !BOT_PROOF_OPS.includes(op)) return {};
  const sha256Hex = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
  return {botProof: await solveBotProof({op, nowSeconds: Date.now() / 1000, sha256Hex, start: crypto.randomInt(2 ** 40)})};
}
