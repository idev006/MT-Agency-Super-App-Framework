// VC-ADR-078 PR 3 (owner 2026-12-03 "Start PR 3"; brief v2 diagram ②): the data owner looks into the nightly backup sets —
// READ ONLY. system.backup.list = the sets in the Drive backup folder; system.backup.compare = one table of one set: every
// file checked against its manifest (size + sha256 + rows, every line decodable = the restore drill, go-live B2), then
// compared row by row with the table now. The answer holds counts and document ids only — never a row's content.
import {BACKUP_TABLES, BACKUP_KEEP_SETS, BACKUP_FORMAT, BACKUP_PAGE, manifestName, encodeLine, decodeLine, textFromBase64, summarizeSets}
  from '../lib/domain/policies/BackupPolicy.js';
import {RESTORE_TABLES} from '../lib/domain/policies/BackupRestorePolicy.js';
import {owner} from './system-lifecycle.mjs';

const SAMPLE = 20;              // ids shown per kind of difference
const MAX_ROWS = 20000;         // a larger table is not compared in one request (Firestore free reads)
const fail = code => { throw new Error(code); };

async function listFiles(media) {
  if (!media || typeof media.backupList !== 'function') fail('BACKUP_NOT_CONFIGURED');
  const files = [];
  for (let token = null, first = true; first || token; first = false) {
    const page = await media.backupList(token);
    files.push(...page.files); token = page.nextPageToken;
  }
  return files;
}
const readText = async (media, file) => textFromBase64((await media.backupRead(file.id)).base64);

export async function backupList(_p, actor, ctx) {
  owner(actor, ctx);
  const sets = summarizeSets(await listFiles(ctx.media));
  return {sets, tables: [...BACKUP_TABLES], keep: BACKUP_KEEP_SETS, restorable: [...RESTORE_TABLES]};
}

// one table of one set, checked: every file exactly as the manifest says, each line a row. Shared with the restore
// (backup-restore.mjs), which uses a table's rows only when the check found no problem. rows: id → {fields, line}
export async function loadTableSet(ctx, date, table, files = null) {
  const byName = new Map((files || await listFiles(ctx.media)).map(f => [f.name, f]));
  const mf = byName.get(manifestName(date));
  if (!mf) fail('BACKUP_SET_INCOMPLETE'); // no manifest = the night did not finish: never used
  let manifest;
  try { manifest = JSON.parse(await readText(ctx.media, mf)); } catch { fail('BACKUP_MANIFEST_INVALID'); }
  if (!manifest || manifest.format !== BACKUP_FORMAT || !manifest.tables || typeof manifest.tables !== 'object') fail('BACKUP_MANIFEST_INVALID');
  const entry = manifest.tables[table];
  if (entry === undefined) fail('BACKUP_TABLE_NOT_IN_SET'); // G1: a table added to the schema after this night
  if (!entry || !Array.isArray(entry.files)) fail('BACKUP_MANIFEST_INVALID');
  if (entry.rows > MAX_ROWS) fail('BACKUP_TABLE_TOO_LARGE');
  const problems = [], rows = new Map();
  let lineCount = 0;
  for (const part of entry.files) {
    const f = byName.get(part.name);
    if (!f) { problems.push({file: part.name, code: 'FILE_MISSING'}); continue; }
    let text;
    try { text = await readText(ctx.media, f); } catch { problems.push({file: part.name, code: 'FILE_UNREADABLE'}); continue; }
    if (ctx.sha256(text) !== part.sha256) { problems.push({file: part.name, code: 'CHECKSUM_MISMATCH'}); continue; }
    const lines = text.split('\n').filter(Boolean);
    if (lines.length !== part.rows) { problems.push({file: part.name, code: 'ROW_COUNT_MISMATCH'}); continue; }
    try { for (const line of lines) { const row = decodeLine(line); rows.set(row.id, {fields: row.fields, line: encodeLine(row)}); lineCount++; } }
    catch { problems.push({file: part.name, code: 'BAD_LINE'}); }
  }
  // every file fine but the set as a whole does not add up: say why (never a bare "not verified")
  if (!problems.length && rows.size !== entry.rows)
    problems.push({file: manifestName(date), code: rows.size < lineCount ? 'DUPLICATE_ID' : 'ROW_COUNT_MISMATCH'});
  return {manifest, entry, problems, verified: problems.length === 0, rows};
}
export {listFiles};

export async function backupCompare(p, actor, ctx) {
  owner(actor, ctx);
  const date = String(p.date || ''), table = String(p.table || '');
  if (!/^[0-9]{8}$/.test(date) || !BACKUP_TABLES.includes(table)) fail('INVALID_REQUEST');
  // 1. the drill
  const {manifest, entry, problems, verified, rows} = await loadTableSet(ctx, date, table);
  const backup = new Map([...rows].map(([id, r]) => [id, r.line]));

  // 2. the table now (raw documents, the same encoding) — read in pages, capped
  const now = new Map();
  for (let after = null; ;) {
    const page = await ctx.store.scanRaw(table, {after, limit: BACKUP_PAGE});
    for (const doc of page) now.set(doc.id, encodeLine(doc));
    if (now.size > MAX_ROWS) fail('BACKUP_TABLE_TOO_LARGE');
    if (page.length < BACKUP_PAGE) break;
    after = page[page.length - 1].id;
  }
  const missingNow = [], changed = [], newSince = [];
  let same = 0;
  for (const [id, line] of backup) {
    if (!now.has(id)) missingNow.push(id); else if (now.get(id) === line) same++; else changed.push(id);
  }
  for (const id of now.keys()) if (!backup.has(id)) newSince.push(id);
  return {date, table, verified, problems, backupRows: backup.size, manifestRows: entry.rows, currentRows: now.size,
    same, changed: changed.length, missingNow: missingNow.length, newSince: newSince.length,
    samples: {changed: changed.slice(0, SAMPLE), missingNow: missingNow.slice(0, SAMPLE), newSince: newSince.slice(0, SAMPLE)},
    backupStartedAt: String(manifest.startedAt || ''), backendVersion: String(manifest.backendVersion || '')};
}
