// VC-ADR-066 (database review D3): remove composite indexes that the contract no longer declares
// (contracts/firestore-indexes.v1.json is the SSOT). Every write keeps every index up to date, so an index nothing queries
// is pure write cost. Removing an index never touches data; re-adding it is ensure-firestore-indexes.mjs --apply.
// Two-step and gated:
//   dry run  lists the live indexes the contract does not declare (nothing changes)
//   --apply  deletes ONLY when P6VC_REMOVE_INDEXES names exactly the dry run's list (comma-separated, same order) —
//            an index that appeared since the dry run, or a typo, deletes nothing
//   P6VC_ALLOW_INDEX_ADMIN=ENSURE_FIRESTORE_INDEXES node scripts/remove-firestore-indexes.mjs [--apply]
import './load-env.mjs';
import fs from 'node:fs';
import {GoogleAuth} from 'google-auth-library';
import {INDEX_GATE, INDEX_SSOT} from './ensure-firestore-indexes.mjs';

const shapeOf = fields => fields.map(f => f.fieldPath + ':' + f.order).join(',');
export const labelOf = i => i.coll + '(' + i.shape + ')';

export async function removeExtraIndexes({env = process.env, apply = false, client} = {}) {
  if (env.P6VC_ALLOW_INDEX_ADMIN !== INDEX_GATE) return {status: 'BLOCKED', reason: 'MISSING_INDEX_GATE'};
  const key = client ? {} : JSON.parse(fs.readFileSync(env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
  const project = env.FIRESTORE_PROJECT_ID || key.project_id || 'test-project', db = env.FIRESTORE_DATABASE_ID || '(default)';
  const http = client || await new GoogleAuth({credentials: key, scopes: ['https://www.googleapis.com/auth/datastore']}).getClient();
  const base = `https://firestore.googleapis.com/v1/projects/${project}/databases/${encodeURIComponent(db)}`;
  const listLive = async () => ((await http.request({url: `${base}/collectionGroups/-/indexes`})).data.indexes || [])
    .filter(i => i.queryScope === 'COLLECTION' || !i.queryScope)
    .map(i => ({name: i.name, coll: i.name.split('/collectionGroups/')[1].split('/')[0], state: i.state,
      shape: shapeOf(i.fields.filter(f => f.fieldPath !== '__name__'))}));
  const declared = new Set(INDEX_SSOT.indexes.map(i => i.collection + '(' + shapeOf(i.fields) + ')'));
  const extras = (await listLive()).filter(l => !declared.has(labelOf(l)));
  const report = {database: db, declared: declared.size, extras: extras.map(labelOf), deleted: []};
  if (!apply) return {...report, status: extras.length ? 'EXTRA' : 'PASS'};
  const named = String(env.P6VC_REMOVE_INDEXES || '').split(',').map(s => s.trim()).filter(Boolean);
  if (named.join(',') !== report.extras.join(',')) return {...report, status: 'REFUSED', reason: 'P6VC_REMOVE_INDEXES must equal the dry run list exactly'};
  for (const x of extras) { await http.request({url: `https://firestore.googleapis.com/v1/${x.name}`, method: 'DELETE'}); report.deleted.push(labelOf(x)); }
  const after = (await listLive()).filter(l => !declared.has(labelOf(l)));
  return {...report, status: after.length ? 'PARTIAL' : 'PASS', remaining: after.map(labelOf)};
}

if (process.argv[1]?.endsWith('remove-firestore-indexes.mjs')) {
  removeExtraIndexes({apply: process.argv.includes('--apply')}).then(r => {
    console.log('INDEX_REMOVE ' + JSON.stringify(r));
    if (!['PASS', 'EXTRA'].includes(r.status)) process.exitCode = 1;
  }).catch(e => { console.log('INDEX_REMOVE_ERROR ' + String(e.response?.data?.error?.status || e.message).slice(0, 120)); process.exitCode = 1; });
}
