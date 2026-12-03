// VC-ADR-081 PR 2: where a backup set is staged on the core — a private temp folder per run (mode 0700, files 0600),
// always deleted by close(); a folder left by an instance that stopped half way is swept after STAGE_STALE_MS.
// node:fs stays here (the Dependency Rule keeps it out of the use cases, like BACKUP_CODEC in jobs.mjs).
import {mkdtemp, readdir, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

export const STAGE_PREFIX = 'p6vc-set-';
export const STAGE_STALE_MS = 15 * 60 * 1000;

export function createDiskStage({dir = tmpdir(), nowMs = () => Date.now()} = {}) {
  async function sweep() {
    let removed = 0;
    for (const name of await readdir(dir).catch(() => [])) {
      if (!name.startsWith(STAGE_PREFIX)) continue;
      const full = path.join(dir, name);
      const s = await stat(full).catch(() => null);
      if (s && nowMs() - s.mtimeMs > STAGE_STALE_MS) { await rm(full, {recursive: true, force: true}); removed++; }
    }
    return removed;
  }
  // one staged set: put(id, name, base64) → disk; get(id) → {name, base64} | null; close() deletes the folder
  async function open() {
    await sweep();
    const folder = await mkdtemp(path.join(dir, STAGE_PREFIX));
    const files = new Map();
    let n = 0; // taken before any await: parallel puts never share a file
    return Object.freeze({
      folder,
      put: async (id, name, base64) => {
        const p = path.join(folder, String(++n).padStart(4, '0'));
        await writeFile(p, Buffer.from(String(base64 || ''), 'base64'), {mode: 0o600});
        files.set(String(id), {p, name: String(name)});
      },
      get: async id => {
        const f = files.get(String(id));
        if (!f) return null;
        const buf = await readFile(f.p);
        return {name: f.name, size: buf.length, base64: buf.toString('base64')};
      },
      close: () => rm(folder, {recursive: true, force: true})
    });
  }
  return Object.freeze({open, sweep});
}

export const DISK_STAGE = createDiskStage();
