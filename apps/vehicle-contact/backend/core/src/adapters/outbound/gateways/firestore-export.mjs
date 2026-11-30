// VC-ADR-068 B4: a whole-database Firestore export to the private backup bucket, done by the lifecycle job (its own
// service account holds datastore.importExportAdmin + write on the bucket) BEFORE anything is deleted in real use.
// → {uri, state} where state is the operation's final state; the job deletes only when state === 'SUCCESSFUL'.
// Outbound calls go through the shared HTTP client (the one place that calls fetch).
import {createHttpClient} from '../http-client.mjs';

export function createFirestoreExporter({project, database = '(default)', bucket, fetchImpl, sleep = ms => new Promise(r => setTimeout(r, ms)), maxPolls = 120, pollMs = 15000}) {
  if (!project || !bucket) return null;
  const opt = fetchImpl ? {fetchImpl} : {};
  const metadata = createHttpClient({name: 'gcp-metadata', url: 'http://metadata.google.internal', timeoutMs: 5000, ...opt});
  const firestore = createHttpClient({name: 'firestore-admin', url: 'https://firestore.googleapis.com', timeoutMs: 30000, ...opt});
  const token = async () => {
    const {json} = await metadata.request({path: '/computeMetadata/v1/instance/service-accounts/default/token', headers: {'Metadata-Flavor': 'Google'}});
    if (!json || !json.access_token) throw new Error('EXPORT_TOKEN_FAILED');
    return json.access_token;
  };
  return Object.freeze({
    async export(label) {
      if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(String(label || ''))) throw new Error('EXPORT_LABEL_INVALID');
      const uri = `gs://${bucket}/${label}`;
      const auth = {authorization: 'Bearer ' + await token(), 'content-type': 'application/json'};
      const {json: op} = await firestore.request({method: 'POST', path: `/v1/projects/${project}/databases/${encodeURIComponent(database)}:exportDocuments`,
        headers: auth, body: JSON.stringify({outputUriPrefix: uri})});
      if (!op || !op.name) throw new Error('EXPORT_NOT_STARTED');
      for (let i = 0; i < maxPolls; i++) {
        const {json: s} = await firestore.request({path: `/v1/${op.name}`, headers: {authorization: 'Bearer ' + await token()}});
        const state = s && s.metadata && s.metadata.operationState;
        if (s && s.done) return {uri, state: s.error ? 'FAILED' : state || 'SUCCESSFUL'};
        if (state === 'FAILED' || state === 'CANCELLED') return {uri, state};
        await sleep(pollMs);
      }
      return {uri, state: 'TIMEOUT'};
    }
  });
}
