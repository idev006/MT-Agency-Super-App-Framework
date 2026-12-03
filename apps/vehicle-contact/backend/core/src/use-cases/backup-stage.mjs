// VC-ADR-081 PR 2 (owner 2026-12-03 "ควรดาวน์โหลดรายการไฟล์ที่จะใช้ restore มาไว้ที่ Core จากนั้น ดำเนินการตาม pipeline"):
// the files of one backup set are downloaded to the core first — one list, then a few backupReadMany calls (live: one
// bridge call ~3 s, so per-file reads cost minutes) — and the pipeline (check against the manifest, plan, restore,
// compare) reads them from the stage. The stage is always closed afterwards (finally = its files deleted).
// ctx.backupStage: the disk stage of the facade (facade/backup-stage-disk.mjs); absent (tests) → an in-memory stage.
// Not staged (the pipeline reads through the bridge as before): a set over STAGE_MAX_BYTES (Cloud Run tmp is memory) or
// no file of the set in the folder (the pipeline answers its usual code).
import {setOf} from '../lib/domain/policies/BackupPolicy.js';
import {READ_MANY_MAX} from '../lib/infrastructure/media/DriveBackups.js';
import {listBackupFiles} from './backup-writer.mjs';

export const STAGE_MAX_BYTES = 64 * 1024 * 1024;
const OLD_BRIDGE = 'BRIDGE_BAD_REQUEST'; // a bridge without backupReadMany
const FALLBACK_PARALLEL = 6;              // per-file reads at a time through an older bridge

export const memoryStage = Object.freeze({open: async () => {
  const files = new Map();
  return {put: async (id, name, base64) => { files.set(String(id), {name, base64}); },
    get: async id => { const f = files.get(String(id)); return f ? {name: f.name, size: Math.floor(String(f.base64).length * 3 / 4), base64: f.base64} : null; },
    close: async () => files.clear()};
}});

// the wanted files onto the stage: backupReadMany in batches; an older bridge → backupRead per file. A file that cannot
// be read is not staged — the pipeline then reports it as before (FILE_UNREADABLE)
async function download(media, wanted, stage) {
  let ids = wanted.map(f => f.id), many = typeof media.backupReadMany === 'function';
  while (ids.length && many) {
    let got;
    try { got = await media.backupReadMany(ids.slice(0, READ_MANY_MAX)); }
    catch (e) { if (e && e.message === OLD_BRIDGE) { many = false; break; } throw e; }
    const done = new Set();
    for (const f of got.files) { await stage.put(f.id, f.name, f.base64); done.add(f.id); }
    if (!done.size) throw new Error('BACKUP_STAGE_FAILED'); // the bridge returns at least one file per call
    ids = ids.filter(id => !done.has(id));
  }
  for (let i = 0; i < ids.length; i += FALLBACK_PARALLEL) {
    const got = await Promise.all(ids.slice(i, i + FALLBACK_PARALLEL).map(id => media.backupRead(id).catch(() => null)));
    for (const f of got) if (f) await stage.put(f.id, f.name, f.base64);
  }
}

// run fn(stagedCtx) with the files of set `setId` (names passing `pick`, default all) staged; ctx.media is replaced by one
// whose backupList / backupRead answer from the listing and the stage (other ops unchanged)
export async function withStagedSet(ctx, setId, fn, {pick = () => true} = {}) {
  const media = ctx.media;
  if (!media || typeof media.backupList !== 'function') return fn(ctx); // BACKUP_NOT_CONFIGURED comes from the pipeline
  const files = await listBackupFiles(media);
  const listed = {...media, backupList: async () => ({files, nextPageToken: null})};
  const wanted = files.filter(f => setOf(f.name) === setId && pick(f.name));
  const bytes = wanted.reduce((n, f) => n + (Number(f.size) || 0), 0);
  if (!wanted.length || bytes > STAGE_MAX_BYTES) return fn({...ctx, media: listed});
  const stage = await (ctx.backupStage || memoryStage).open();
  try {
    await download(media, wanted, stage);
    const staged = {...listed, backupRead: async id => {
      const f = await stage.get(id);
      return f ? {id, ...f} : media.backupRead(id); // not staged: through the bridge (its own error if it fails)
    }};
    return await fn({...ctx, media: staged});
  } finally {
    await stage.close();
  }
}
