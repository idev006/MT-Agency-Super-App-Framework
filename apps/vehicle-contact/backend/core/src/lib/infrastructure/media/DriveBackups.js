// VC-ADR-078 (owner 2026-12-03 "อนุมัติ เริ่ม PR 1"; brief docs/briefs/BRIEF_FREE_BACKUP_20261203.md): the nightly backup files
// in the owner's Google Drive — free (no Cloud Storage, no PITR). A folder of their own (Script Property VEHICLE_BACKUP_FOLDER_ID),
// never the photo folder: the photo housekeeping trashes any file there that no row refers to. Files are PRIVATE (personal data
// + password hashes); these ops touch only files directly inside the backup folder whose name starts "p6vc-".
// .jsonl: brief v2 (owner "ก. .jsonl อย่างเดียว"); the set is a night YYYYMMDD or a pre-restore set YYYYMMDDTHHMM (PR 5 —
// live 2026-12-03 the first real restore stopped at BACKUP with INVALID_BACKUP_NAME because this rule knew only the night)
export const BACKUP_FILE_NAME = /^p6vc-[0-9]{8}(T[0-9]{4})?-[a-z0-9][a-z0-9_.-]{0,100}\.(json|json\.gz|jsonl)$/;
const NAME = BACKUP_FILE_NAME;
export const BACKUP_MAX_BASE64 = 7000000; // ≈ 5.2 MB of bytes: a bridge request is at most 8 MB (gas-bridge WebApp.js)
export const READ_MANY_MAX = 50; // ids per backupReadMany call (VC-ADR-081)
const fail = (code) => { throw new Error(code); };

export function createDriveBackups({driveApp, utilities, folderId, photoFolderId = null}) {
  if (!driveApp || !utilities || !folderId) fail('BACKUP_NOT_CONFIGURED');
  // not the photo folder nor below it: the system reset trashes everything under the photo folder
  const folder = () => {
    const dir = driveApp.getFolderById(folderId);
    for (let f = dir, depth = 0; f && depth < 20; depth++) {
      if (photoFolderId && f.getId() === photoFolderId) fail('BACKUP_FOLDER_INSIDE_PHOTOS');
      const up = f.getParents(); f = up.hasNext() ? up.next() : null;
    }
    return dir;
  };
  const okId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 150;
  const inFolder = (file) => { const it = file.getParents(); while (it.hasNext()) if (it.next().getId() === folderId) return true; return false; };
  const info = (f) => ({id: f.getId(), name: f.getName(), createdMs: new Date(f.getDateCreated()).getTime() || 0, size: Number(f.getSize()) || 0});

  // write one file; a file of the same name already there (a retried night) is trashed after the new one exists → one copy
  function put({name, base64} = {}) {
    if (typeof name !== 'string' || !NAME.test(name)) fail('INVALID_BACKUP_NAME');
    if (typeof base64 !== 'string' || !base64 || base64.length > BACKUP_MAX_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) fail('INVALID_BACKUP_DATA');
    const bytes = utilities.base64Decode(base64);
    const mime = name.endsWith('.gz') ? 'application/gzip' : name.endsWith('.jsonl') ? 'application/x-ndjson' : 'application/json';
    const dir = folder(), before = [];
    const same = dir.getFilesByName(name);
    while (same.hasNext()) before.push(same.next());
    const file = dir.createFile(utilities.newBlob(bytes, mime, name));
    if (driveApp.Access && driveApp.Permission && typeof file.setSharing === 'function') file.setSharing(driveApp.Access.PRIVATE, driveApp.Permission.NONE);
    for (const old of before) old.setTrashed(true);
    return {id: file.getId(), name, size: bytes.length, replaced: before.length};
  }

  // one page of the backup files (not trashed), never content; paged with Drive's continuation token
  function list({pageToken = null} = {}) {
    if (pageToken !== null && (typeof pageToken !== 'string' || !pageToken || pageToken.length > 4000)) fail('INVALID_PAGE_TOKEN');
    const it = pageToken ? driveApp.continueFileIterator(pageToken) : folder().getFiles(), files = [];
    while (files.length < 500 && it.hasNext()) {
      const f = it.next();
      if (!f.isTrashed() && NAME.test(f.getName())) files.push(info(f));
    }
    return {files, nextPageToken: it.hasNext() ? it.getContinuationToken() : null};
  }

  // to the Drive trash (not a permanent delete); refuses any file outside the backup folder or not named as a backup
  function trash({id} = {}) {
    if (!okId(id)) fail('INVALID_STORAGE_REF');
    const file = driveApp.getFileById(id);
    if (!NAME.test(file.getName()) || !inFolder(file)) fail('NOT_A_BACKUP_FILE');
    file.setTrashed(true);
    return {trashed: true};
  }
  // PR 3 (compare / restore drill): one backup file's content, refused like trash for any file outside the folder or not named
  // as a backup — a photo can never be read through this op
  function read({id} = {}) {
    if (!okId(id)) fail('INVALID_STORAGE_REF');
    const file = driveApp.getFileById(id);
    if (!NAME.test(file.getName()) || !inFolder(file) || file.isTrashed()) fail('NOT_A_BACKUP_FILE');
    const bytes = file.getBlob().getBytes();
    return {id, name: file.getName(), size: bytes.length, base64: utilities.base64Encode(bytes)};
  }
  // VC-ADR-081 PR 1: many backup files in one call (one bridge call costs ~3 s live) — each refused exactly like read;
  // stops before the answer passes BACKUP_MAX_BASE64, the rest come back in `left` for the next call (always ≥ 1 file)
  function readMany({ids} = {}) {
    if (!Array.isArray(ids) || !ids.length || ids.length > READ_MANY_MAX || !ids.every(okId)) fail('INVALID_STORAGE_REF');
    const files = [];
    let total = 0, i = 0;
    for (; i < ids.length; i++) {
      const f = read({id: ids[i]});
      if (files.length && total + f.base64.length > BACKUP_MAX_BASE64) break;
      files.push(f); total += f.base64.length;
    }
    return {files, left: ids.slice(i)};
  }
  return Object.freeze({put, list, trash, read, readMany});
}
