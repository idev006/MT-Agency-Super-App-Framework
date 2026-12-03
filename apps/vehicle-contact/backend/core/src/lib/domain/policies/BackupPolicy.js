// VC-ADR-078 brief v2 (owner 2026-12-03 "ก. .jsonl อย่างเดียว ก่อน"; docs/briefs/BRIEF_FREE_BACKUP_20261203.md): the ONE place
// for the nightly backup's rules — which tables, file names, the plain-text JSONL line format (both ways, so the restore side
// uses the same code) and which old sets go to the Drive trash. Pure functions, no I/O.
import {DATABASE_SCHEMA} from '../ports/SchemaRepository.js';

export const BACKUP_FORMAT = 'p6vc-backup-jsonl-v1';
// transient rows: sign-in tokens, rate counters, replay keys, half-finished uploads — useless after a restore and a risk
export const BACKUP_EXCLUDED = Object.freeze(['vc_idempotency', 'vc_photo_staging', 'vc_rate_limits', 'vc_sessions']);
// every other table of the schema: a table added later is backed up without touching this list
export const BACKUP_TABLES = Object.freeze(Object.keys(DATABASE_SCHEMA.tables).filter(t => !BACKUP_EXCLUDED.includes(t)).sort());
export const BACKUP_KEEP_SETS = 14;
export const BACKUP_READ_CAP = 30000;            // rows per night (Firestore free reads: 50,000 a day, shared with the system)
export const BACKUP_PART_BYTES = 4 * 1024 * 1024; // a part's base64 (≈ 5.6 MB) stays under the bridge's 7,000,000 limit
export const BACKUP_PAGE = 500;

const fail = code => { throw new Error(code); };
// the set of one night is named by its date in Bangkok (UTC+7)
export const backupDate = nowMs => new Date(nowMs + 7 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
export const partName = (date, table, n) => `p6vc-${date}-${table}-${String(n).padStart(2, '0')}.jsonl`;
export const manifestName = date => `p6vc-${date}-manifest.json`;
export const dateOf = name => (/^p6vc-([0-9]{8})-/.exec(String(name)) || [])[1] || null;
// VC-ADR-078 PR 5 (owner 2026-12-03 "อนุมัติตามแนะนำ"): before a whole-system restore the job writes the data as it is into a
// set of the same format named YYYYMMDDTHHMM (Bangkok) — a "pre-restore" set. dateOf above ignores it (nightly retention
// never counts it); it can be checked and restored like a nightly set (= the undo of a restore).
export const SET_ID = /^[0-9]{8}(T[0-9]{4})?$/;
export const isSetId = s => typeof s === 'string' && SET_ID.test(s);
export const isPreSet = s => isSetId(s) && s.length > 8;
export const preSetId = nowMs => new Date(nowMs + 7 * 3600000).toISOString().slice(0, 16).replace(/[-:]/g, '');
export const setOf = name => (/^p6vc-([0-9]{8}(?:T[0-9]{4})?)-/.exec(String(name)) || [])[1] || null;
// the sets named YYYYMMDDTHHMM: pre-restore sets and back-up-now sets (VC-ADR-082) — the newest 10 complete ones are kept
export const BACKUP_KEEP_PRE_SETS = 10;
// the pre-restore sets beyond the newest `keep` complete ones (with their files) → the Drive trash
export function preFilesToTrash(files, keep = BACKUP_KEEP_PRE_SETS) {
  const complete = [...new Set(files.filter(f => isPreSet(setOf(f.name)) && f.name === manifestName(setOf(f.name))).map(f => setOf(f.name)))].sort().reverse();
  if (complete.length <= keep) return [];
  const oldestKept = complete[keep - 1];
  return files.filter(f => isPreSet(setOf(f.name)) && setOf(f.name) < oldestKept);
}

// one line = one row: {"id":"<document id>","data":{...every stored field...}}; a Firestore timestamp → {"$date":"<ISO>"};
// any other non-JSON value (bytes, geo point, reference, NaN) refuses the whole set — never a silent conversion
const DATE = '$date';
const plain = v => v !== null && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));
function encodeValue(v) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : fail('BACKUP_UNENCODABLE');
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? {[DATE]: v.toISOString()} : fail('BACKUP_UNENCODABLE');
  if (Array.isArray(v)) return v.map(encodeValue);
  if (plain(v)) {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === DATE) fail('BACKUP_UNENCODABLE'); // would read back as a timestamp
    return Object.fromEntries(keys.map(k => [k, encodeValue(v[k])]));
  }
  return fail('BACKUP_UNENCODABLE');
}
function decodeValue(v) {
  if (Array.isArray(v)) return v.map(decodeValue);
  if (plain(v)) {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === DATE) { const d = new Date(v[DATE]); return Number.isFinite(d.getTime()) ? d : fail('BACKUP_BAD_LINE'); }
    return Object.fromEntries(keys.map(k => [k, decodeValue(v[k])]));
  }
  return v;
}
export function encodeLine({id, fields}) {
  if (typeof id !== 'string' || !id || !plain(fields)) fail('BACKUP_UNENCODABLE');
  return JSON.stringify({id, data: encodeValue(fields)});
}
export function decodeLine(line) {
  let row;
  try { row = JSON.parse(line); } catch { fail('BACKUP_BAD_LINE'); }
  if (!plain(row) || typeof row.id !== 'string' || !row.id || !plain(row.data)) fail('BACKUP_BAD_LINE');
  return {id: row.id, fields: decodeValue(row.data)};
}

// files: [{id, name}] of the backup folder. A set counts only when its manifest exists (written last). Keep the newest
// `keep` complete sets and anything newer; with fewer complete sets than `keep`, nothing goes.
export function filesToTrash(files, keep = BACKUP_KEEP_SETS) {
  const complete = [...new Set(files.filter(f => f.name === manifestName(dateOf(f.name))).map(f => dateOf(f.name)))].sort().reverse();
  if (complete.length <= keep) return [];
  const oldestKept = complete[keep - 1];
  return files.filter(f => dateOf(f.name) && dateOf(f.name) < oldestKept);
}

// PR 3: Drive file → text without Node built-ins (atob / TextDecoder are web standards, present in Node and browsers)
export function textFromBase64(base64) {
  const bin = atob(String(base64 || ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
}
// PR 3: the backup folder's files ([{id, name, size}]) → one row per set, newest first (complete = its manifest exists);
// PR 5: a pre-restore set too (pre: true; its date field is the set id YYYYMMDDTHHMM)
export function summarizeSets(files) {
  const by = new Map();
  for (const f of files) {
    const date = setOf(f.name);
    if (!date) continue;
    const s = by.get(date) || {date, pre: isPreSet(date), complete: false, files: 0, bytes: 0};
    s.files++; s.bytes += Number(f.size) || 0;
    if (f.name === manifestName(date)) s.complete = true;
    by.set(date, s);
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}
