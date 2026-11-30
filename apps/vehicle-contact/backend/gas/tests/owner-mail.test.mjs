// VC-ADR-068 B2: the bridge mails the Apps Script OWNER only (the address the script runs as), plain text, no links;
// signed like every bridge op; mail errors are fixed codes; the core gateway sends exactly {subject, body}.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMediaBridgeServer} from '../../core/src/lib/infrastructure/media/MediaBridgeServer.js';
import {mediaBridgeSignature} from '../../core/src/lib/infrastructure/media/MediaBridgeSignature.js';
import {createOwnerMail, maskEmail} from '../../core/src/lib/infrastructure/media/OwnerMail.js';
import {createMediaBridgeGateway} from '../../core/src/adapters/outbound/gateways/media-bridge.mjs';
import {nodeUtilities} from '../../cloudrun/runtime.mjs';

const SECRET = 's'.repeat(40), utilities = nodeUtilities();
function fakeMail({quota = 100} = {}) {
  const sent = [];
  return {sent, getRemainingDailyQuota: () => quota, sendEmail: (to, subject, body) => sent.push({to, subject, body})};
}
const session = email => ({getEffectiveUser: () => ({getEmail: () => email})});

test('MAIL-01 mail goes to the script owner, or to ONE verified address the core passes; plain text, no links; quota checked; masked', () => {
  const mailApp = fakeMail(), m = createOwnerMail({mailApp, session: session('owner.p6@gmail.com')});
  assert.deepEqual(m.send({subject: 'P6VC รหัสยืนยัน', body: 'รหัส 123456 ใช้ได้ 10 นาที'}), {sent: true, to: 'o***@gmail.com'});
  assert.deepEqual(mailApp.sent, [{to: 'owner.p6@gmail.com', subject: 'P6VC รหัสยืนยัน', body: 'รหัส 123456 ใช้ได้ 10 นาที'}]);
  // approved 2026-11-30: the data owner's verified address (B3) may be passed; one plain address only
  assert.equal(m.send({subject: 's', body: 'b', to: ' New.Owner@Example.ORG '}).to, 'n***@example.org');
  assert.equal(mailApp.sent.at(-1).to, 'new.owner@example.org');
  assert.equal(m.send({subject: 's', body: 'b', to: ''}).to, 'o***@gmail.com', 'empty → the script owner');
  for (const to of ['a@b.org, c@d.org', 'Name <a@b.org>', 'no-at-sign', 'a@b', 'a@b.org;c@d.org', 'x'.repeat(250) + '@b.org'])
    assert.throws(() => m.send({subject: 's', body: 'b', to}), /INVALID_MAIL/, to);
  for (const bad of [{subject: '', body: 'b'}, {subject: 's', body: ''}, {subject: 'x'.repeat(121), body: 'b'}, {subject: 's', body: 'x'.repeat(2001)},
    {subject: 's', body: 'กดที่ https://evil.example'}, {subject: 'www.evil.example', body: 'b'}])
    assert.throws(() => m.send(bad), /INVALID_MAIL/);
  assert.throws(() => createOwnerMail({mailApp: fakeMail({quota: 0}), session: session('a@b.c')}).send({subject: 's', body: 'b'}), /MAIL_QUOTA_EXCEEDED/);
  assert.throws(() => createOwnerMail({mailApp: fakeMail(), session: session('')}).send({subject: 's', body: 'b'}), /MAIL_OWNER_UNKNOWN/);
  assert.throws(() => createOwnerMail({mailApp: null, session: session('a@b.c')}).send({subject: 's', body: 'b'}), /MAIL_UNAVAILABLE/);
  assert.deepEqual(m.status(), {quota: 100, to: 'o***@gmail.com'});
  assert.equal(maskEmail('x'), '');
});

function server(mailApp) {
  const props = {VEHICLE_MEDIA_BRIDGE_SECRET: SECRET};
  return createMediaBridgeServer({propertiesService: {getScriptProperties: () => ({getProperty: k => props[k] ?? null})}, utilities,
    driveApp: {getFolderById() { throw new Error('Drive must not be touched'); }}, mailApp, session: session('owner.p6@gmail.com')});
}
const signed = (op, args, secret = SECRET) => { const ts = new Date().toISOString(); return {bridge: 'media', op, ts, args, sig: mediaBridgeSignature({utilities, secret, op, ts, args})}; };

test('MAIL-02 the bridge ops mailOwner / mailStatus are signed like every op; mail errors are fixed codes; Drive untouched', () => {
  const mailApp = fakeMail(), s = server(mailApp);
  assert.deepEqual(s.handle(signed('mailOwner', {subject: 'P6VC', body: 'รหัส 123456'})), {ok: true, data: {sent: true, to: 'o***@gmail.com'}, error: null});
  assert.deepEqual(s.handle(signed('mailStatus', {})).data, {quota: 100, to: 'o***@gmail.com'});
  assert.equal(s.handle(signed('mailOwner', {subject: 'P6VC', body: 'b'}, 'x'.repeat(40))).error.code, 'BRIDGE_UNAUTHORIZED');
  assert.equal(s.handle(signed('mailOwner', {subject: 'P6VC', body: 'https://x'})).error.code, 'INVALID_MAIL');
  assert.equal(server(null).handle(signed('mailStatus', {})).error.code, 'MAIL_UNAVAILABLE');
  assert.equal(mailApp.sent.length, 1);
});

test('MAIL-03 the core gateway sends exactly {subject, body} to mailOwner and {} to mailStatus', async () => {
  const calls = [];
  const http = {request: async ({body}) => { const r = JSON.parse(body); calls.push([r.op, r.args]); return {json: {ok: true, data: {sent: true}, error: null}}; }};
  const g = createMediaBridgeGateway({http, secret: SECRET});
  await g.mailOwner('หัวข้อ', 'เนื้อหา');
  await g.mailOwner('หัวข้อ', 'เนื้อหา', 'owner@example.org');
  await g.mailStatus();
  assert.deepEqual(calls, [['mailOwner', {subject: 'หัวข้อ', body: 'เนื้อหา'}], ['mailOwner', {subject: 'หัวข้อ', body: 'เนื้อหา', to: 'owner@example.org'}],
    ['mailStatus', {}]]);
});
