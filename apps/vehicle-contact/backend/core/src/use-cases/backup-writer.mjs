// VC-ADR-078: writes ONE backup set into the Drive backup folder — every table of BACKUP_TABLES read page by page into
// plain-text .jsonl parts, the manifest LAST (a set without one is incomplete). Shared by the nightly backup (set id =
// the Bangkok date) and the whole-system restore (PR 5: the data as it is, set id YYYYMMDDTHHMM, before anything is
// written). Throws a fixed code; tally ({files, bytes}) counts what reached Drive, also when it fails half way.
import {BACKUP_FORMAT, BACKUP_TABLES, BACKUP_EXCLUDED, BACKUP_PART_BYTES, BACKUP_PAGE, partName, manifestName, encodeLine}
  from '../lib/domain/policies/BackupPolicy.js';

// codec: {bytes(text) -> number, base64(text) -> string, sha256(text) -> hex} (node:crypto / Buffer live in the facade)
export async function writeBackupSet({store, media, codec, setId, readCap, now, backendVersion = '', partBytes = BACKUP_PART_BYTES,
  tally = {files: 0, bytes: 0}}) {
  const manifest = {format: BACKUP_FORMAT, date: setId, startedAt: now(), finishedAt: null, backendVersion, excluded: BACKUP_EXCLUDED, tables: {}};
  const put = async (name, text) => {
    const r = await media.backupPut(name, codec.base64(text));
    tally.files++; tally.bytes += r.size;
    return {name, bytes: codec.bytes(text), sha256: codec.sha256(text)};
  };
  let read = 0;
  for (const table of BACKUP_TABLES) {
    const entry = {rows: 0, files: []};
    let lines = [], size = 0;
    const flush = async () => {
      if (!lines.length) return;
      const text = lines.join('\n') + '\n';
      entry.files.push({...await put(partName(setId, table, entry.files.length + 1), text), rows: lines.length});
      lines = []; size = 0;
    };
    for (let after = null; ;) {
      const page = await store.scanRaw(table, {after, limit: BACKUP_PAGE});
      read += page.length;
      if (read > readCap) throw new Error('BACKUP_READ_CAP'); // rows added since the count
      for (const doc of page) {
        const line = encodeLine(doc), n = codec.bytes(line) + 1;
        if (size && size + n > partBytes) await flush();
        lines.push(line); size += n; entry.rows++;
      }
      if (page.length < BACKUP_PAGE) break;
      after = page[page.length - 1].id;
    }
    await flush();
    manifest.tables[table] = entry;
  }
  manifest.finishedAt = now();
  await put(manifestName(setId), JSON.stringify(manifest, null, 1));
  return {rows: read, manifest};
}

// every file of the backup folder ([{id, name, size}])
export async function listBackupFiles(media) {
  if (!media || typeof media.backupList !== 'function') throw new Error('BACKUP_NOT_CONFIGURED');
  const files = [];
  for (let token = null, first = true; first || token; first = false) {
    const page = await media.backupList(token);
    files.push(...page.files); token = page.nextPageToken;
  }
  return files;
}
