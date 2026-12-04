// UC-OWNER-02 (VC-ADR-086, owner 2026-12-04 "Approve as proposed"): owners.activate — a vehicle owner opens his own OWNER
// account, or sets a new password, with no system admin: the receipt of an APPROVED registration + the phone number of the
// vehicle's primary contact + a password he chooses. Public (no session).
//   - the account: username = the phone in local form (0xxxxxxxxx); one account per phone, so a second vehicle with the
//     same phone (its own receipt) links to the same account; the id is derived from the phone, so two activations at once
//     cannot make two accounts (the second insert hits DUPLICATE_KEY and is retried as "account exists")
//   - every miss answers the SAME code (ACTIVATION_NOT_MATCHED): no oracle for which part was wrong
//   - guessing: per-IP buckets (kind 'a') + at most FAILS_PER_RECEIPT wrong tries per receipt per clock hour
//   - one commit: account (+ OWNER role) or new password, the vehicle's owner, the audit rows; then old sessions revoked
import {RECEIPT, rateBuckets, rateReads, rateCheck, isRateRace, RATE_RETRY_ATTEMPTS, RATE_TABLE}
  from '../lib/domain/policies/PublicRegistrationPolicy.js';
import {runFlowAsync} from '../lib/application/flows/FlowRunner.js';
import {revokeUserFlow} from '../lib/application/flows/AuthFlows.js';
import {thaiPhone as storedPhone, phoneE164} from '../lib/domain/policies/PhonePolicy.js';

export const ACTIVATE_LIMITS = Object.freeze({perIpPerHour: 10, perIpPerDay: 30});
export const FAILS_PER_RECEIPT = 5;
export const MISS = 'ACTIVATION_NOT_MATCHED';
const PASSWORD_MIN = 12, PASSWORD_MAX = 128; // = PasswordHash.js (checked here first: no hashing work on a bad request)

// any Thai form (the shared rule, PhonePolicy.js) → {local: '0…', e164: '+66…'}; anything else → null
export function thaiPhone(value) {
  const local = storedPhone(value);
  return local ? {local, e164: phoneE164(local)} : null;
}
export const ownerUserIdOf = (local, sha256) => 'owner-' + sha256('owner-account:' + local).slice(0, 32);

const failKey = (receipt, at, sha256) => `af:h:${at.slice(0, 13).replace(/[-T:]/g, '')}:${sha256('receipt:' + receipt).slice(0, 24)}`;
const audit = ({id, at}, actor, entityType, entityId, action) => ({op: 'insert', table: 'vc_change_audit', data: {audit_id: id(), actor_id: actor,
  entity_type: entityType, entity_id: entityId, action, redacted_summary: action, correlation_id: id().slice(0, 16), created_at: at}});

export async function ownersActivate(p, _principal, deps) {
  const {store, now, id, sha256, passwords, ipDigest} = deps;
  const receipt = typeof p.receiptCode === 'string' ? p.receiptCode.trim().toUpperCase() : '';
  const phone = thaiPhone(p.phone);
  if (!RECEIPT.test(receipt) || !phone) throw new Error('INVALID_REQUEST');
  if (typeof p.newPassword !== 'string' || p.newPassword.length < PASSWORD_MIN || p.newPassword.length > PASSWORD_MAX) throw new Error('INVALID_PASSWORD');
  if (!passwords) throw new Error('PASSWORDS_NOT_CONFIGURED');
  const at = now(), fk = failKey(receipt, at, sha256);

  // round 1: the request(s) of this receipt + this receipt's failures this hour + the per-IP counters (counted on every try)
  let requests;
  for (let attempt = 1; ; attempt++) {
    const buckets = rateBuckets('a', ipDigest || 'unknown', at, ACTIVATE_LIMITS);
    const [found, fails, ...counters] = await store.readMany([
      {kind: 'list', name: 'vc_registration_requests', filter: {receipt_code: receipt}, limit: 2},
      {kind: 'one', name: RATE_TABLE, filter: {key: fk}}, ...rateReads(buckets)]);
    if (Number(fails && fails.count || 0) >= FAILS_PER_RECEIPT) throw new Error('RATE_LIMITED');
    const writes = rateCheck(buckets, counters, at); // over the IP limit → RATE_LIMITED, nothing counted
    try { await store.writeMany(writes); requests = found || []; break; }
    catch (e) { if (!isRateRace(e) || attempt >= RATE_RETRY_ATTEMPTS) throw e; }
  }
  const miss = async () => { await countFailure(store, fk, at); throw new Error(MISS); };

  const request = requests.find(r => r.status === 'APPROVED');
  if (!request || !request.vehicle_id) return miss();
  const vehicleId = String(request.vehicle_id);
  const [vehicleRead, contacts, byName] = await store.readMany([
    {kind: 'versioned', name: 'vc_vehicles', filter: {vehicle_id: vehicleId}},
    {kind: 'list', name: 'vc_vehicle_contacts', filter: {vehicle_id: vehicleId}},
    {kind: 'one', name: 'vc_users', filter: {username_normalized: phone.local}}]);
  const vehicle = vehicleRead && vehicleRead.row;
  const primary = (contacts || []).find(c => (c.is_primary === true || c.is_primary === 'true') && c.status === 'ACTIVE');
  if (!vehicle || vehicle.status !== 'ACTIVE' || !primary || storedPhone(primary.phone || primary.phone_e164) !== phone.local) return miss();

  // the account of this phone: none yet, or an ACTIVE account whose only active role is OWNER (never touch a staff account)
  let user = byName || null;
  if (user) {
    const roles = (await store.list('vc_user_roles', {user_id: user.user_id})).filter(r => r.status === 'ACTIVE').map(r => String(r.role_id));
    if (user.status !== 'ACTIVE' || roles.length !== 1 || roles[0] !== 'OWNER') return miss();
  }
  const userId = user ? String(user.user_id) : ownerUserIdOf(phone.local, sha256);
  if (vehicle.owner_user_id && String(vehicle.owner_user_id) !== userId) return miss();

  const hash = await passwords.hash(p.newPassword);
  const created = !user, linked = String(vehicle.owner_user_id || '') !== userId, d = {id, at};
  const writes = [];
  if (created) {
    writes.push({op: 'insert', table: 'vc_users', data: {user_id: userId, username_normalized: phone.local,
      display_name: String(primary.display_name || phone.local).replace(/[\r\n]/g, ' ').slice(0, 200), password_hash: hash, password_salt: '',
      password_change_required: false, status: 'ACTIVE', org_id: String(vehicle.organization_id || ''), created_at: at, updated_at: at}},
    {op: 'insert', table: 'vc_user_roles', data: {assignment_id: 'role-' + userId, user_id: userId, role_id: 'OWNER', status: 'ACTIVE'}},
    audit(d, userId, 'account', userId, 'OWNER_ACCOUNT_CREATED'));
  } else {
    writes.push({op: 'update', table: 'vc_users', key: {user_id: userId}, fields: {password_hash: hash, password_change_required: false, updated_at: at}});
  }
  if (linked) {
    writes.push({op: 'update', table: 'vc_vehicles', key: {vehicle_id: vehicleId},
      fields: {owner_user_id: userId, version: Number(vehicle.version || 0) + 1, updated_at: at, updated_by: userId},
      ...(vehicleRead.version ? {ifVersion: vehicleRead.version} : {})},
    audit(d, userId, 'vehicle', vehicleId, 'OWNER_VEHICLE_LINKED'));
  }
  writes.push(audit(d, userId, 'account', userId, 'OWNER_PASSWORD_SET'));
  try { await store.writeMany(writes); }
  catch (e) {
    // the same phone activated at the same moment (the derived id exists now) / the vehicle changed meanwhile → try again
    if (e && (e.message === 'DUPLICATE_KEY' || e.message === 'WRITE_CONFLICT')) throw new Error('BUSY');
    throw e;
  }
  if (!created) await runFlowAsync(revokeUserFlow(userId, {now, id, sha256}), {store});
  return {username: phone.local, created, linked};
}

async function countFailure(store, key, at) {
  for (let attempt = 1; attempt <= RATE_RETRY_ATTEMPTS; attempt++) {
    const [read] = await store.readMany([{kind: 'versioned', name: RATE_TABLE, filter: {key}}]);
    const row = read && read.row;
    try {
      await store.writeMany([row
        ? {op: 'update', table: RATE_TABLE, key: {key}, fields: {count: Number(row.count || 0) + 1, updated_at: at}, ...(read.version ? {ifVersion: read.version} : {})}
        : {op: 'insert', table: RATE_TABLE, data: {key, count: 1, created_at: at, updated_at: at}}]);
      return;
    } catch (e) { if (!isRateRace(e)) throw e; }
  }
}
