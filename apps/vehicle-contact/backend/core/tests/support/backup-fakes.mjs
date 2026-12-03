// VC-ADR-078 (PR 4 + PR 5): Firestore and the Drive backup folder in memory, for the backup / restore tests. The gateway
// keeps the SDK's write rules: create = must not exist, replace = only if unchanged since read, patch / delete = must exist,
// put = the whole document, drop = gone either way; a commit is all-or-nothing.
// Firestore: {coll: Map(id → {fields, v})}
import {BACKUP_FILE_NAME} from '../../src/lib/infrastructure/media/DriveBackups.js';
export function fakeGateway(seed) {
  const db = {}; let v = 0; const commits = [];
  const coll = c => (db[c] ||= new Map());
  for (const [c, docs] of Object.entries(seed)) for (const d of docs) coll(c).set(d.id, {fields: structuredClone(d.fields), v: ++v});
  const err = code => Object.assign(new Error(code), {code});
  const match = (f, where) => where.every(w => f[w.field] === w.value);
  return {db, commits, coll,
    query: async (c, {where = [], limit} = {}) => [...coll(c)].filter(([, d]) => match(d.fields, where)).slice(0, limit ?? Infinity)
      .map(([id, d]) => ({id, fields: structuredClone(d.fields), updateTime: 'v' + d.v})),
    count: async (c, {where = []} = {}) => [...coll(c).values()].filter(d => match(d.fields, where)).length,
    scan: async (c, {after, limit}) => [...coll(c)].sort(([a], [b]) => (a < b ? -1 : 1)).filter(([id]) => after === null || id > after)
      .slice(0, limit).map(([id, d]) => ({id, fields: structuredClone(d.fields)})),
    getRaw: async (c, ids) => ids.map(id => { const d = coll(c).get(id); return {id, fields: d ? structuredClone(d.fields) : null, updateTime: d ? 'v' + d.v : null}; }),
    commit: async writes => {
      for (const w of writes) {
        const d = coll(w.coll).get(w.id);
        if (w.type === 'create' && d) throw err('ALREADY_EXISTS');
        if ((w.type === 'patch' || w.type === 'delete') && !d) throw err('NOT_FOUND');
        if (w.type === 'replace' && (!d || 'v' + d.v !== w.ifUpdateTime)) throw err(d ? 'FAILED_PRECONDITION' : 'NOT_FOUND');
      }
      for (const w of writes) {
        if (w.type === 'create' || w.type === 'put') coll(w.coll).set(w.id, {fields: structuredClone(w.fields), v: ++v});
        else if (w.type === 'drop' || w.type === 'delete') coll(w.coll).delete(w.id);
        else if (w.type === 'patch') coll(w.coll).set(w.id, {fields: {...coll(w.coll).get(w.id).fields, ...structuredClone(w.fields)}, v: ++v});
        else if (w.type === 'replace') {
          const f = {...coll(w.coll).get(w.id).fields, ...structuredClone(w.fields)};
          for (const k of w.remove) delete f[k];
          coll(w.coll).set(w.id, {fields: f, v: ++v});
        } else throw err('UNEXPECTED_' + w.type);
      }
      commits.push(writes.map(w => w.type + ':' + w.coll));
    }};
}
export function fakeDrive() {
  const files = new Map(); let n = 0;
  return {files,
    backupList: async () => ({files: [...files.values()].map(({id, name, size}) => ({id, name, size})), nextPageToken: null}),
    // the real Drive name rule (live 2026-12-03: a fake that took any name hid INVALID_BACKUP_NAME for pre-restore sets)
    backupPut: async (name, base64) => { if (!BACKUP_FILE_NAME.test(name)) throw new Error('INVALID_BACKUP_NAME'); const id = 'f' + (++n); files.set(id, {id, name, base64, size: Buffer.from(base64, 'base64').length}); return {id, name, size: files.get(id).size}; },
    backupTrash: async id => { files.delete(id); return {trashed: true}; },
    backupRead: async id => { const f = files.get(id); if (!f) throw new Error('NOT_A_BACKUP_FILE'); return {id, name: f.name, size: f.size, base64: f.base64}; },
    mailOwner: async () => ({sent: true})};
}
