// The audit checks of the owner development runner (split out for the file-size rule, VC-ADR-077): audit.query / audit.export
// of the suite's approved vehicle, and UC-ADMIN-13 (VC-ADR-090) audit.userActivity of the suite's own staff account —
// its sign-ins and lookups are there, no phone / password / token, staff may not ask.
import assert from 'node:assert/strict';

export async function auditChecks({test, request, ok, denied, adminToken, state}) {
  await test('AUDIT.QUERY', 'audit.query', async () => {
    assert.ok(ok(await request('audit.query', {vehicleId: state.approved.vehicleId, limit: 100}, adminToken)).length > 0);
  });
  await test('AUDIT.EXPORT', 'audit.export', async () => {
    assert.equal(ok(await request('audit.export', {vehicleId: state.approved.vehicleId, limit: 100}, adminToken)).format, 'JSON');
  });
  await test('AUDIT.USERACTIVITY', 'audit.userActivity', async () => {
    const staff = state.users.staff;
    const r = ok(await request('audit.userActivity', {userId: staff.userId, page: 1, pageSize: 100}, adminToken));
    assert.equal(r.user.userId, staff.userId);
    assert.ok(r.total >= r.items.length && r.items.length > 0, 'rows');
    assert.ok(r.items.some(x => x.kind === 'LOGIN' && x.result === 'SUCCESS'), 'the staff sign-in is there');
    const text = JSON.stringify(r);
    for (const bad of ['phone', 'password', 'sessionToken', 'username_digest']) assert.ok(!text.includes(bad), bad);
    const logins = ok(await request('audit.userActivity', {userId: staff.userId, kinds: ['LOGIN'], page: 1, pageSize: 10}, adminToken));
    assert.ok(logins.items.every(x => x.kind === 'LOGIN'), 'kinds filter');
    denied(await request('audit.userActivity', {userId: staff.userId, page: 1, pageSize: 10}, state.tokens.staff), 'FORBIDDEN');
  });
}
