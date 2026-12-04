// The Node core's Firestore store (port Store, async) — the same storage rules as the legacy FirestoreStore, imported from
// ONE place (backend/core/src/lib/infrastructure/persistence/firestore/FirestoreRules.js); only the I/O is asynchronous.
// Two paths, as in the legacy store: the FAST path on the gateway (every write one atomic commit with preconditions) and the
// TRANSACTION path inside sequence(fn) (VC-ADR-046 phase 3 wave 0): fn gets a store bound to one read-write transaction with
// buffered writes and read-your-writes (sdk-gateway runTransaction = the legacy REST gateway's semantics). fn may run more
// than once (Firestore retries a contended transaction), so it must not have side effects outside the store it is given.
import {createFirestoreRules, SEQ_FIELD, MAX_LIMIT} from '../../lib/infrastructure/persistence/firestore/FirestoreRules.js';

// clientIp: () => the current request's source IP (VC-ADR-064; the HTTP entry's request context) — stamped on history rows
export function createFirestoreStoreAsync({gateway, clientIp = () => ''}) {
  if (!gateway) throw new Error('STORAGE_NOT_CONFIGURED');
  const R = createFirestoreRules(undefined, {clientIp});
  const {columns, primaryKey, whereOf, checkLimit, strip, mapCommitError, checkPatch, isPk} = R;

  function build(gw) {
    const fast = typeof gw.commit === 'function'; // the transaction object has get/create/update/delete/query instead
    const commit = async writes => { try { await gw.commit(writes); } catch (e) { throw mapCommitError(e); } };
    const txWrite = async fn => { try { return await fn(); } catch (e) { throw mapCommitError(e); } };

    async function one(name, filter) {
      columns(name);
      const hits = await gw.query(name, {where: whereOf(filter)});
      if (hits.length > 1) throw new Error('DUPLICATE_KEY');
      return hits.length ? strip(hits[0].fields) : null;
    }
    async function list(name, filter = {}, limit = MAX_LIMIT) {
      columns(name); checkLimit(limit);
      return (await gw.query(name, {where: whereOf(filter), orderBy: {field: SEQ_FIELD, direction: 'asc'}, limit})).map(d => strip(d.fields));
    }
    async function listNewest(name, filter = {}, limit = MAX_LIMIT) {
      columns(name); checkLimit(limit);
      return (await gw.query(name, {where: whereOf(filter), orderBy: {field: SEQ_FIELD, direction: 'desc'}, limit})).map(d => strip(d.fields));
    }
    // VC-ADR-090 (a complete report): the newest rows of a filter one batch at a time, every row exactly once. after = the
    // cursor of the previous batch {seq, ids}: rows at or below its _seq, minus the ids already returned at that _seq (two
    // instances may write the same _seq). next = null when nothing is left. Outside a transaction only. Index: filter + _seq desc.
    async function pageNewest(name, filter = {}, {limit = 500, after = null} = {}) {
      if (!fast) throw new Error('SEQUENCE_NOT_SUPPORTED');
      columns(name); checkLimit(limit);
      if (after !== null && (!Number.isSafeInteger(after.seq) || !Array.isArray(after.ids))) throw new Error('INVALID_CURSOR');
      const where = [...whereOf(filter), ...(after ? [{field: SEQ_FIELD, op: '<=', value: after.seq}] : [])];
      const hits = await gw.query(name, {where, orderBy: {field: SEQ_FIELD, direction: 'desc'}, limit: limit + (after ? after.ids.length : 0)});
      const seen = new Set(after ? after.ids : []);
      const page = hits.filter(d => !(after && Number(d.fields[SEQ_FIELD]) === after.seq && seen.has(d.id))).slice(0, limit);
      if (page.length < limit) return {rows: page.map(d => strip(d.fields)), next: null};
      const seq = Number(page.at(-1).fields[SEQ_FIELD]);
      const ids = [...page.filter(d => Number(d.fields[SEQ_FIELD]) === seq).map(d => d.id), ...(after && after.seq === seq ? after.ids : [])];
      return {rows: page.map(d => strip(d.fields)), next: {seq, ids}};
    }
    async function count(name, filter = {}) {
      columns(name);
      if (typeof gw.count === 'function') return gw.count(name, {where: whereOf(filter)});
      return (await gw.query(name, {where: whereOf(filter)})).length;
    }
    async function insert(name, data) {
      const w = R.createWrite(name, data);
      if (fast) await commit([w]); else await txWrite(() => gw.create(name, w.id, w.fields));
      return {...data};
    }
    async function resolveId(name, filter) {
      if (isPk(name, filter)) return String(filter[primaryKey(name)]);
      const hits = await gw.query(name, {where: whereOf(filter)});
      if (hits.length !== 1) throw new Error(hits.length ? 'DUPLICATE_KEY' : 'NOT_FOUND');
      return hits[0].id;
    }
    async function update(name, filter, fields) {
      checkPatch(columns(name), fields);
      const id = await resolveId(name, filter);
      if (fast) { await commit([{type: 'patch', coll: name, id, fields}]); return strip({...filter, ...fields}); }
      const current = await gw.get(name, id);
      if (!current) throw new Error('NOT_FOUND');
      await txWrite(() => gw.update(name, id, fields));
      return strip({...current, ...fields});
    }
    async function remove(name, filter) {
      columns(name);
      const id = await resolveId(name, filter);
      if (fast) await commit([{type: 'delete', coll: name, id}]); else await txWrite(() => gw.delete(name, id));
      return true;
    }
    async function writeMany(ops) {
      const writes = ops.map(R.manyWrite);
      if (!writes.length) return true;
      R.checkDistinctTargets(writes);
      if (fast) { await commit(writes); return true; }
      for (const o of ops) {
        if (o.op === 'insert') await insert(o.table, o.data);
        else if (o.op === 'update') await update(o.table, o.key, o.fields);
        else await remove(o.table, o.key);
      }
      return true;
    }
    async function readMany(reqs, opts = {}) {
      const inserts = Array.isArray(opts.inserts) ? opts.inserts : [];
      if (!fast) { // inside a transaction: inserts first (read-your-writes), then the reads one by one
        for (const [table, data] of inserts) await insert(table, data);
        const out = [];
        for (const r of reqs) out.push(r.kind === 'one' ? await one(r.name, r.filter) : r.kind === 'versioned' ? {row: await one(r.name, r.filter), version: null}
          : r.kind === 'newest' ? await listNewest(r.name, r.filter, r.limit || 1) : r.kind === 'count' ? await count(r.name, r.filter)
            : await list(r.name, r.filter, r.limit || MAX_LIMIT));
        return out;
      }
      const specs = reqs.map(R.readSpec);
      let results;
      if (inserts.length) {
        const writes = inserts.map(([table, data]) => R.createWrite(table, data));
        try { results = (await gw.queryManyAndCommit(specs, writes)).slice(0, specs.length); } catch (e) { throw mapCommitError(e); }
      } else results = await gw.queryMany(specs);
      return results.map((hits, i) => R.readResult(reqs[i], hits));
    }
    // VC-ADR-078 nightly backup ONLY: one page of raw documents ({id, fields} with _seq / expire_at kept, so a restore keeps
    // order and TTL), in document-id order; after = the last id of the previous page. Outside a transaction only.
    async function scanRaw(name, {after = null, limit = 500} = {}) {
      columns(name);
      if (typeof gw.scan !== 'function') throw new Error('SCAN_NOT_SUPPORTED');
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error('INVALID_LIMIT');
      if (after !== null && (typeof after !== 'string' || !after)) throw new Error('INVALID_CURSOR');
      return gw.scan(name, {after, limit});
    }
    // VC-ADR-078 PR 4 (restore rows) ONLY: raw documents by id with their version, and ONE atomic commit that puts raw
    // documents back (create = must not exist; replace = only if unchanged since read) together with the audit rows.
    async function readRaw(name, ids) {
      columns(name);
      if (!Array.isArray(ids) || ids.length > 500 || ids.some(id => typeof id !== 'string' || !id)) throw new Error('INVALID_REQUEST');
      if (typeof gw.getRaw !== 'function') throw new Error('SCAN_NOT_SUPPORTED');
      return gw.getRaw(name, ids);
    }
    async function restoreRaw(rows, inserts = []) {
      if (!fast) throw new Error('SEQUENCE_NOT_SUPPORTED');
      const writes = rows.map(r => {
        columns(r.table);
        if (r.kind === 'create') return {type: 'create', coll: r.table, id: r.id, fields: r.fields};
        if (r.kind === 'replace') return {type: 'replace', coll: r.table, id: r.id, fields: r.fields, remove: r.remove || [], ifUpdateTime: r.ifUpdateTime};
        throw new Error('INVALID_WRITE');
      }).concat(inserts.map(([table, data]) => R.createWrite(table, data)));
      if (writes.length > 450) throw new Error('RESTORE_TOO_LARGE');
      await commit(writes);
      return true;
    }
    // VC-ADR-078 PR 5 (whole-system restore job) ONLY: rows of ONE table put back exactly as in the set (put) or removed
    // (drop), in commits of at most 400; not atomic across commits — the job backs everything up first and counts after.
    async function restoreTable(name, puts, drops) {
      if (!fast) throw new Error('SEQUENCE_NOT_SUPPORTED');
      columns(name);
      const writes = [...puts.map(r => ({type: 'put', coll: name, id: r.id, fields: r.fields})), ...drops.map(id => ({type: 'drop', coll: name, id}))];
      if (writes.some(w => typeof w.id !== 'string' || !w.id)) throw new Error('INVALID_WRITE');
      for (let i = 0; i < writes.length; i += 400) await commit(writes.slice(i, i + 400));
      return writes.length;
    }
    async function patch(name, filter, fields) {
      const cols = columns(name);
      if (!fields || !Object.keys(fields).length || Object.keys(fields).some(k => !cols.some(c => c.name === k))) throw new Error('INVALID_PATCH');
      if (!isPk(name, filter)) throw new Error('PATCH_REQUIRES_PRIMARY_KEY');
      if (!fast) { await update(name, filter, fields); return true; }
      try { await gw.commit([{type: 'patch', coll: name, id: String(filter[primaryKey(name)]), fields}]); }
      catch (e) { if (e && e.code === 'NOT_FOUND') throw new Error('NOT_FOUND'); throw e; }
      return true;
    }
    const withLock = fn => fn(); // every Firestore write is already atomic
    async function sequence(fn) {
      if (!fast) return fn(build(gw)); // nested: the same transaction
      if (typeof gw.runTransaction !== 'function') throw new Error('SEQUENCE_NOT_SUPPORTED');
      return gw.runTransaction(tx => fn(build(tx)));
    }
    return Object.freeze({one, list, listNewest, pageNewest, count, insert, update, remove, withLock, sequence, readMany, patch, writeMany, scanRaw, readRaw, restoreRaw, restoreTable, supportsTtl: true});
  }
  return build(gateway);
}
