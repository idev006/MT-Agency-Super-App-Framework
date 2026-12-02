// 2026-12-02 rule 3 of the photo housekeeping: file-cleanup requests in the operation journal (a replaced photo whose old file
// could not be trashed, the files of a purged live-suite run). Those files may sit in a vehicle's own folder (rule 2 scans only
// the photo folder), so the request names the file; a file that a row still references is never trashed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {drivePhotoHousekeepingFlow, JOURNAL_CLEANUP_STATUSES} from '../src/lib/application/flows/DrivePhotoHousekeepingFlow.js';

const NOW = Date.parse('2026-12-31T00:00:00.000Z');
function runFlow(gen, {photos = [], staging = [], journal = [], trashFails = []}) {
  const trashed = [], patched = [];
  let step = gen.next();
  while (!step.done) {
    const e = step.value;
    if (e.reads && e.reads[0].name === 'vc_operation_journal') step = gen.next(e.reads.map(r => journal.filter(j => j.status === r.filter.status)));
    else if (e.reads) step = gen.next([staging, photos, []]);
    else if (e.mediaTrash) {
      if (trashFails.includes(e.mediaTrash.ref)) { step = gen.throw(new Error('TRASH_FAILED')); continue; }
      trashed.push(e.mediaTrash.ref); step = gen.next(true);
    } else if (e.patch) { patched.push([e.patch.filter.event_id, e.patch.fields.status]); step = gen.next(true); }
    else if (e.mediaList) step = gen.next({files: [], nextPageToken: null});
    else if (e.remove) step = gen.next(true);
    else throw new Error('unexpected effect ' + Object.keys(e));
  }
  return {out: step.value, trashed, patched};
}
const req = (id, status, ref) => ({event_id: id, status, detail_json: JSON.stringify({storageRef: ref})});

test('HK-J1 both request kinds: the file is trashed and the request closed as done', () => {
  assert.deepEqual([...JOURNAL_CLEANUP_STATUSES], ['OLD_FILE_CLEANUP_REQUIRED', 'FILE_CLEANUP_REQUIRED']);
  const r = runFlow(drivePhotoHousekeepingFlow({apply: true, nowMs: NOW}),
    {journal: [req('j1', 'OLD_FILE_CLEANUP_REQUIRED', 'f-old'), req('j2', 'FILE_CLEANUP_REQUIRED', 'f-suite')]});
  assert.deepEqual(r.trashed.sort(), ['f-old', 'f-suite']);
  assert.deepEqual(r.patched.sort(), [['j1', 'FILE_CLEANUP_DONE'], ['j2', 'FILE_CLEANUP_DONE']]);
  assert.equal(r.out.cleanupRequests, 2); assert.equal(r.out.cleanupDone, 2);
});

test('HK-J2 a file a row still uses is never trashed; the request is closed as still referenced', () => {
  const r = runFlow(drivePhotoHousekeepingFlow({apply: true, nowMs: NOW}),
    {photos: [{photo_id: 'p', storage_ref: 'f-live'}], journal: [req('j1', 'FILE_CLEANUP_REQUIRED', 'f-live')]});
  assert.deepEqual(r.trashed, []);
  assert.deepEqual(r.patched, [['j1', 'FILE_CLEANUP_STILL_REFERENCED']]);
});

test('HK-J3 dry run: nothing trashed, nothing closed; a failed trash keeps the request open for the next run', () => {
  const dry = runFlow(drivePhotoHousekeepingFlow({apply: false, nowMs: NOW}), {journal: [req('j1', 'FILE_CLEANUP_REQUIRED', 'f')]});
  assert.deepEqual([dry.trashed, dry.patched], [[], []]); assert.equal(dry.out.cleanupRequests, 1);
  const failed = runFlow(drivePhotoHousekeepingFlow({apply: true, nowMs: NOW}), {journal: [req('j1', 'FILE_CLEANUP_REQUIRED', 'f-bad')], trashFails: ['f-bad']});
  assert.deepEqual(failed.patched, [], 'still open'); assert.equal(failed.out.trashFailed, 1); assert.equal(failed.out.status, 'PARTIAL');
});
