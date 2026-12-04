// The public system checks of the owner development runner (split out for the file-size rule, VC-ADR-077):
// VC-ADR-068 system.mode, and VC-ADR-083 the maintenance window — public to read; a clear while there is NO window is a
// no-op. A real window the owner set is never touched by the suite: then the clear is skipped (the check passes, nothing sent).
import assert from 'node:assert/strict';

export async function systemChecks({test, request, adminToken}) {
  await test('SYSTEM.MODE', 'system.mode', async () => {
    const r = await request('system.mode', {});
    assert.equal(r.ok, true, r.error?.code); assert.ok(['DEVELOPMENT', 'PREPARED', 'DEMO', 'PRODUCTION'].includes(r.data.mode), r.data.mode);
  });
  let off = false;
  await test('SYSTEM.MAINTENANCE.STATUS', 'system.maintenance.status', async () => {
    const r = await request('system.maintenance.status', {});
    assert.equal(r.ok, true, r.error?.code); assert.ok(['OFF', 'SCHEDULED', 'ACTIVE'].includes(r.data.state), r.data.state);
    off = r.data.state === 'OFF';
  });
  await test('SYSTEM.MAINTENANCE.CLEAR', 'system.maintenance.clear', async () => {
    if (!off) return;
    const r = await request('system.maintenance.clear', {}, adminToken);
    assert.equal(r.ok, true, r.error?.code); assert.equal(r.data.state, 'OFF');
  });
}
