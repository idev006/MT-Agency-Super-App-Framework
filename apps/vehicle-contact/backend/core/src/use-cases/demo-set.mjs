// VC-ADR-068 B4: the demo set of UC-ADMIN-06 (Init for presentation), built THROUGH THE REAL OPERATIONS (call = the core
// facade's dispatch with a session the job issues), so every row has exactly the shape the web app and the rules expect.
// Deterministic: the same names, plates and numbers every run (DEMO_SET in LifecyclePolicy.js). Synthetic only: names
// end in "(สาธิต)" or say สาธิต, phone numbers are fictional (+6689555xxxx), the photos are drawings (assets/demo-photos).
// The demo accounts get the password the admin typed (its hash comes in the work order; the text is never seen here).
import {DEMO_SET} from '../lib/domain/policies/LifecyclePolicy.js';
import {PHOTO_SLOTS as SLOTS} from '../lib/domain/policies/VehicleLifecycle.js';

export const DEMO_ORGANIZATIONS = Object.freeze([
  {name: 'สภ.เมืองตัวอย่าง (สาธิต)', type: 'POLICE'}, {name: 'สภ.ชายแดนตัวอย่าง (สาธิต)', type: 'POLICE'},
  {name: 'ศูนย์รักษาความปลอดภัยตัวอย่าง (สาธิต)', type: 'EXTERNAL'}]);
export const DEMO_ACCOUNTS = Object.freeze([
  {username: 'demo_admin', displayName: 'ผู้ดูแลระบบ (สาธิต)', roles: ['SYSTEM_ADMIN'], org: 0, role: 'ผู้ดูแลระบบ'},
  {username: 'demo_approver', displayName: 'ผู้อนุมัติ (สาธิต)', roles: ['REGISTRATION_ADMIN'], org: 0, role: 'ผู้อนุมัติลงทะเบียน'},
  {username: 'demo_staff1', displayName: 'เจ้าหน้าที่ 1 (สาธิต)', roles: ['STAFF'], org: 0, role: 'เจ้าหน้าที่'},
  {username: 'demo_staff2', displayName: 'เจ้าหน้าที่ 2 (สาธิต)', roles: ['STAFF'], org: 1, role: 'เจ้าหน้าที่'},
  {username: 'demo_owner1', displayName: 'เจ้าของรถ 1 (สาธิต)', roles: ['OWNER'], org: 2, role: 'เจ้าของรถ'},
  {username: 'demo_owner2', displayName: 'เจ้าของรถ 2 (สาธิต)', roles: ['OWNER'], org: 2, role: 'เจ้าของรถ'}]);
const pick = (list, i) => list[i % list.length];

// deps: {call(op, payload, token), issueToken(userId), endTokens(), store, ownerUserId, demoPasswordHash, runId, now, photos: {SLOT: base64}}
export async function seedDemoSet(deps) {
  const {call, issueToken, store, ownerUserId, demoPasswordHash, runId, now, photos} = deps;
  const ok = async (op, payload, token, label) => {
    const r = await call(op, payload, token);
    if (!r || !r.ok) throw new Error('DEMO_' + (label || op) + ':' + (r && r.error && r.error.code || 'FAILED'));
    return r.data;
  };
  if (!demoPasswordHash) throw new Error('DEMO_PASSWORD_MISSING');
  const owner = await issueToken(ownerUserId);
  const counts = {organizations: 0, accounts: 0, campaigns: 0, photos: 0, registrations: 0, vehicles: 0, pendingRegistrations: 0, changeRequests: 0};
  // organizations
  const orgIds = [];
  for (const o of DEMO_ORGANIZATIONS) { orgIds.push((await ok('organizations.create', o, owner)).organizationId); counts.organizations++; }
  // accounts: created with a throw-away password, then given the hash of the admin's demo password (no forced change)
  const users = {};
  for (const [i, a] of DEMO_ACCOUNTS.entries()) {
    const temp = 'Tmp-' + String(runId).slice(0, 12) + '-' + i + '-Aa9!';
    const {userId} = await ok('users.create', {username: a.username, displayName: a.displayName, temporaryPassword: temp, organizationId: orgIds[a.org]}, owner);
    await store.update('vc_users', {user_id: userId}, {password_hash: demoPasswordHash, password_change_required: false, updated_at: now()});
    await ok('users.assignRoles', {userId, roles: a.roles}, owner);
    users[a.username] = userId; counts.accounts++;
  }
  // the review work runs as the demo approver (REGISTRATION_ADMIN), so it does not depend on the data owner's own roles
  const approver = await issueToken(users.demo_approver);
  // reference lists, a sticker category, a campaign
  const refs = await ok('references.registration', {}, approver);
  const L = refs.lists || {};
  for (const k of ['provinces', 'plateTypes', 'vehicleTypes', 'relationships', 'brands', 'colors'])
    if (!Array.isArray(L[k]) || !L[k].length) throw new Error('DEMO_REFERENCE_MISSING:' + k);
  const cfg = await ok('system.config.get', {}, owner);
  const stickers = (cfg.sticker_categories || []).filter(c => c.active !== false);
  const t = Date.parse(now());
  const camp = await ok('campaigns.create', {name: 'แคมเปญลงทะเบียน (สาธิต)', startsAt: new Date(t - 60000).toISOString(),
    endsAt: new Date(t + 30 * 86400000).toISOString(), maxSubmissions: DEMO_SET.vehicles + DEMO_SET.pendingRegistrations + 5}, owner);
  counts.campaigns++;
  // registrations: vehicles + pending ones, each with the five synthetic photos
  const total = DEMO_SET.vehicles + DEMO_SET.pendingRegistrations, requests = [];
  for (let i = 0; i < total; i++) {
    // the five photos of a vehicle go up together (each upload is a Drive write through the bridge, ~2-3 s; one by one the
    // 115 uploads took most of the ~10-minute run — owner 2026-12-01 "ทำไมมันนานจัง")
    const staged = await Promise.all(SLOTS.map(async slot => {
      const up = await ok('photos.upload', {campaignToken: camp.campaignToken, slot, base64Image: photos[slot], mimeType: 'image/jpeg'}, approver, 'UPLOAD'); // VC-ADR-071: staff intake (the approver's session), not the public path
      counts.photos++;
      return {slot, photoId: up.photoId};
    }));
    const brand = pick(L.brands, i * 7), models = (L.models || []).filter(m => m.parentCode === brand.code);
    const sub = await ok('registrations.submit', {campaignToken: camp.campaignToken, plate: 'สธ' + (1001 + i), province: pick(L.provinces, i * 11).code,
      plateType: L.plateTypes[0].code, vehicleType: pick(L.vehicleTypes, i).code, brand: brand.code, model: models[0]?.code || models[0]?.label || 'สาธิต',
      color: pick(L.colors, i * 3).code, organizationId: pick(orgIds, i), relationship: pick(L.relationships, i).code,
      contactName: `ผู้ประสานงานสาธิต ${i + 1}`, contactPhone: '+6689' + String(5550000 + i), photos: staged,
      idempotencyKey: 'demo-' + String(runId).slice(0, 16) + '-' + i, ...(refs.version ? {referenceVersion: refs.version} : {})}, approver, 'SUBMIT');
    requests.push(sub.requestId); counts.registrations++;
  }
  // approve all but the last DEMO_SET.pendingRegistrations (they wait in the review queue for the presentation)
  const vehicles = [];
  for (const [i, requestId] of requests.entries()) {
    if (i >= DEMO_SET.vehicles) { counts.pendingRegistrations++; continue; }
    const rev = await ok('registrations.review', {requestId, decision: 'APPROVE', platePhotoVerified: true,
      ...(stickers.length ? {stickerCategory: pick(stickers, i).code} : {})}, approver, 'APPROVE');
    vehicles.push(rev.vehicleId); counts.vehicles++;
  }
  // two vehicles get a demo owner, each owner proposes a change (pending, for the approval demo)
  for (const [k, username] of ['demo_owner1', 'demo_owner2'].entries()) {
    if (counts.changeRequests >= DEMO_SET.changeRequests || !vehicles[k]) break;
    await ok('vehicles.update', {vehicleId: vehicles[k], expectedVersion: 1, ownerUserId: users[username]}, approver, 'OWNER');
    const ownerToken = await issueToken(users[username]);
    await ok('changes.submit', {vehicleId: vehicles[k], contactName: `ผู้ประสานงานสาธิต (แก้ไข) ${k + 1}`}, ownerToken, 'CHANGE');
    counts.changeRequests++;
  }
  return {counts, demoAccounts: DEMO_ACCOUNTS.map(a => ({username: a.username, role: a.role}))};
}
