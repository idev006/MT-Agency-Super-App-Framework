// VC-ADR-078 PR 2 (brief v2, owner 2026-12-03 "ก. .jsonl อย่างเดียว ก่อน … ดำเนินการตามแผน"): the backup step of the nightly
// job. Count → (check the folder) → read each table page by page → plain-text .jsonl parts into the owner's private Drive
// folder through the signed bridge → the manifest LAST (a set without one is incomplete) → old sets to the Drive trash.
// Free: Firestore free reads (capped), the owner's Drive, the existing bridge and mail. The report and the mail carry
// counters and error codes only — never a row.
import {BACKUP_FORMAT, BACKUP_TABLES, BACKUP_EXCLUDED, BACKUP_KEEP_SETS, BACKUP_READ_CAP, BACKUP_PART_BYTES, BACKUP_PAGE,
  backupDate, partName, manifestName, encodeLine, filesToTrash} from '../lib/domain/policies/BackupPolicy.js';

// codec: {bytes(text) -> number, base64(text) -> string, sha256(text) -> hex} (node:crypto / Buffer live in the facade)
export async function runNightlyBackup({store, media, apply = false, nowMs = Date.now(), codec, backendVersion = '',
  now = () => new Date().toISOString(), readCap = BACKUP_READ_CAP, partBytes = BACKUP_PART_BYTES, keep = BACKUP_KEEP_SETS}) {
  const date = backupDate(nowMs);
  const out = {rule: 'nightly-backup', mode: apply ? 'APPLY' : 'COUNT_ONLY', date, tables: BACKUP_TABLES.length, rows: 0,
    files: 0, bytes: 0, trashed: 0, trashFailed: 0, complete: false, existing: false, code: null, mailed: false};
  const finish = async code => {
    out.code = code;
    if (typeof media?.mailOwner === 'function') {
      try {
        await media.mailOwner('P6VC: สำรองข้อมูลคืนนี้ไม่สำเร็จ (' + date + ')',
          `ชุดสำรอง ${date} ไม่สมบูรณ์ รหัส ${code}\nนับได้ ${out.rows} แถว, เขียนแล้ว ${out.files} ไฟล์\nงานล้างอื่นรันต่อ; ลบรถถาวรถูกข้ามคืนนี้`);
        out.mailed = true;
      } catch { /* the report still says PARTIAL; the GitHub run turns red */ }
    }
    return Object.freeze({...out, status: 'PARTIAL'});
  };
  try {
    const counts = {};
    for (const t of BACKUP_TABLES) { counts[t] = await store.count(t); out.rows += counts[t]; }
    if (out.rows > readCap) return await finish('BACKUP_READ_CAP');
    if (!apply) return Object.freeze({...out, status: 'PASS'});

    // the folder first: a missing / wrong folder fails before a single row is read
    const listed = [];
    for (let token = null, first = true; first || token; first = false) {
      const page = await media.backupList(token);
      listed.push(...page.files); token = page.nextPageToken;
    }
    // G2 (test report 2026-12-03): today's set is already complete (a manual re-run) → keep it as it is. Writing again would
    // replace its files one by one; a failure half way would leave the old manifest over a mix of old and new files.
    if (listed.some(f => f.name === manifestName(date))) return Object.freeze({...out, complete: true, existing: true, status: 'PASS'});

    const manifest = {format: BACKUP_FORMAT, date, startedAt: now(), finishedAt: null, backendVersion, excluded: BACKUP_EXCLUDED, tables: {}};
    const put = async (name, text) => {
      const r = await media.backupPut(name, codec.base64(text));
      out.files++; out.bytes += r.size;
      return {name, bytes: codec.bytes(text), sha256: codec.sha256(text)};
    };
    let read = 0;
    for (const table of BACKUP_TABLES) {
      const entry = {rows: 0, files: []};
      let lines = [], size = 0;
      const flush = async () => {
        if (!lines.length) return;
        const text = lines.join('\n') + '\n';
        entry.files.push({...await put(partName(date, table, entry.files.length + 1), text), rows: lines.length});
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
    await put(manifestName(date), JSON.stringify(manifest, null, 1));
    out.complete = true;
    out.rows = read;

    // retention: the files listed before tonight's writes + tonight's set (now complete)
    for (const f of filesToTrash([...listed, {id: null, name: manifestName(date)}], keep)) {
      if (!f.id) continue;
      try { await media.backupTrash(f.id); out.trashed++; } catch { out.trashFailed++; }
    }
    return Object.freeze({...out, status: out.trashFailed ? 'PARTIAL' : 'PASS'});
  } catch (e) {
    const code = String(e?.message || ''); // fixed codes only: an internal message never reaches the report or the mail
    return finish(/^[A-Z][A-Z0-9_]{2,63}$/.test(code) ? code : 'BACKUP_FAILED');
  }
}
