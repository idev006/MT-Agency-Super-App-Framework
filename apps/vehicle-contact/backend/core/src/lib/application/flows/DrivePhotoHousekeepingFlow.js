// Drive photo housekeeping (owner 2026-11-25: "ต้องการให้ลบไฟล์ใน Drive" + the unclaimed-upload rule) as ONE shared flow
// (VC-ADR-046 phase 2c): the Node core runs it as a scheduled job through the photo bridge; until GAS is bridge-only the
// GAS editor runs the same flow on Drive directly. Rules moved unchanged from infrastructure/media/DrivePhotoHousekeeping.js:
//  1. an upload left STAGED (never used by a registration) for more than STAGING_TTL_DAYS: its file is trashed and its
//     staging row removed (the row stays while its file could not be trashed);
//  1b. (VC-ADR-065) an upload CLAIMED by a registration that no longer exists (a rejected request deleted by its retention)
//     and that no vehicle photo uses: its file is trashed and its staging row removed (after MIN_ORPHAN_AGE_HOURS);
//  2. a file in the photos folder that no photo/staging row references and that is older than MIN_ORPHAN_AGE_HOURS (so an
//     upload in flight is never touched) is trashed.
// Files go to the Drive TRASH (recoverable for 30 days), never a permanent delete. Dry run unless apply. At most
// MAX_TRASH_PER_RUN files per run and MAX_FOLDER_SCAN files scanned. Reports counters + short id prefixes only.
//  3. a file-cleanup request in the operation journal (rule 3 below).
// Effects (FlowRunner): reads, remove, patch, mediaList (one page of the folder), mediaTrash.
export const STAGING_TTL_DAYS = 7;
export const MIN_ORPHAN_AGE_HOURS = 24;
export const MAX_FOLDER_SCAN = 5000;
export const MAX_TRASH_PER_RUN = 1000;
const SAMPLE = 10;
const short = id => String(id).slice(0, 8);
// every string inside a stored application (the photo refs are among them); unreadable JSON → null (rule 1b then waits)
function refsIn(json) {
  const out = [];
  const walk = v => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x); };
  try { walk(JSON.parse(json || 'null')); } catch { return null; }
  return out;
}

export function* drivePhotoHousekeepingFlow({apply = false, nowMs}) {
  if (!Number.isFinite(nowMs)) throw new Error('INVALID_CLOCK');
  const out = {mode: apply ? 'APPLY' : 'DRY_RUN', expiredStaging: 0, expiredStagingRemoved: 0, unclaimedUsed: 0, unclaimedUsedRemoved: 0, orphanFiles: 0, cleanupRequests: 0, cleanupDone: 0, trashed: 0, trashFailed: 0,
    scanned: 0, truncated: false, sample: [], rule: {stagingTtlDays: STAGING_TTL_DAYS, minOrphanAgeHours: MIN_ORPHAN_AGE_HOURS}};
  let budget = MAX_TRASH_PER_RUN;
  function* trash(ref) {
    if (budget <= 0) return false;
    if (!apply) { budget--; return true; }
    try { yield {mediaTrash: {ref}}; budget--; out.trashed++; return true; } catch { out.trashFailed++; return false; }
  }
  const [staging, photos, requests] = yield {reads: [{kind: 'list', name: 'vc_photo_staging'}, {kind: 'list', name: 'vc_vehicle_photos'},
    {kind: 'list', name: 'vc_registration_requests'}]};
  // Rule 1: abandoned uploads.
  const cutoff = nowMs - STAGING_TTL_DAYS * 86400000;
  const expired = staging.filter(s => s.status === 'STAGED' && Date.parse(s.created_at) < cutoff);
  out.expiredStaging = expired.length;
  const removed = new Set();
  for (const s of expired) {
    if (s.storage_ref && !(yield* trash(String(s.storage_ref)))) continue; // keep the row while its file could not be trashed
    if (apply) { yield {remove: {table: 'vc_photo_staging', filter: {photo_id: s.photo_id}}}; out.expiredStagingRemoved++; }
    removed.add(s.photo_id);
  }
  // Rule 1b: uploads of a registration that is gone (rejected + expired) and that no vehicle uses.
  const inUse = new Set(photos.map(p => String(p.storage_ref || '')));
  let readable = true;
  for (const r of requests || []) { const refs = refsIn(r.application_json); if (!refs) { readable = false; break; } for (const ref of refs) inUse.add(ref); }
  const minUsed = nowMs - MIN_ORPHAN_AGE_HOURS * 3600000;
  // one unreadable application = we cannot tell which uploads it uses: nothing is trashed by this rule this run
  const unclaimed = !readable ? [] : staging.filter(s => s.status === 'CLAIMED' && s.storage_ref && !inUse.has(String(s.storage_ref))
    && Date.parse(s.used_at || s.created_at) < minUsed);
  out.unclaimedUsed = unclaimed.length;
  for (const s of unclaimed) {
    if (!(yield* trash(String(s.storage_ref)))) continue;
    if (apply) { yield {remove: {table: 'vc_photo_staging', filter: {photo_id: s.photo_id}}}; out.unclaimedUsedRemoved++; }
    removed.add(s.photo_id);
  }
  // Rule 2: files no row references.
  const referenced = new Set();
  for (const p of photos) referenced.add(String(p.storage_ref || ''));
  for (const s of staging) if (!removed.has(s.photo_id)) referenced.add(String(s.storage_ref || ''));
  const minCreated = nowMs - MIN_ORPHAN_AGE_HOURS * 3600000;
  let pageToken = null;
  scan: do {
    const page = yield {mediaList: {pageToken}};
    for (const f of page.files) {
      if (out.scanned >= MAX_FOLDER_SCAN) { out.truncated = true; break scan; }
      out.scanned++;
      if (f.trashed || referenced.has(f.id)) continue;
      if (f.createdMs && f.createdMs > minCreated) continue;
      out.orphanFiles++;
      if (out.sample.length < SAMPLE) out.sample.push(short(f.id));
      if (apply) {
        if (budget <= 0) { out.truncated = true; continue; }
        try { yield {mediaTrash: {ref: f.id}}; budget--; out.trashed++; } catch { out.trashFailed++; }
      }
    }
    pageToken = page.nextPageToken || null;
    if (pageToken && out.scanned >= MAX_FOLDER_SCAN) { out.truncated = true; break; }
  } while (pageToken);
  // Rule 3 (2026-12-02): file-cleanup requests in the operation journal — a replaced vehicle photo whose old file could not be
  // trashed at the time (OLD_FILE_CLEANUP_REQUIRED, photos.replace) and the files of a purged live-suite run
  // (FILE_CLEANUP_REQUIRED). Those files may sit in a vehicle's own folder, which rule 2 does not scan. A file that any row
  // still references is never trashed (the request is closed as STILL_REFERENCED).
  const requested = yield {reads: JOURNAL_CLEANUP_STATUSES.map(status => ({kind: 'list', name: 'vc_operation_journal', filter: {status}}))};
  for (const row of requested.flat()) {
    let ref = '';
    try { ref = String(JSON.parse(row.detail_json || '{}').storageRef || ''); } catch { ref = ''; }
    out.cleanupRequests++;
    const still = ref && referenced.has(ref);
    if (ref && !still && !(yield* trash(ref))) continue; // keep the request open while its file could not be trashed
    if (apply) {
      yield {patch: {table: 'vc_operation_journal', filter: {event_id: row.event_id}, fields: {status: still ? 'FILE_CLEANUP_STILL_REFERENCED' : 'FILE_CLEANUP_DONE'}}};
      out.cleanupDone++;
    }
  }
  out.status = out.trashFailed ? 'PARTIAL' : 'PASS';
  return Object.freeze(out);
}
export const JOURNAL_CLEANUP_STATUSES = Object.freeze(['OLD_FILE_CLEANUP_REQUIRED', 'FILE_CLEANUP_REQUIRED']);
