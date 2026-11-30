// VC-ADR-068 B3: starts the Cloud Run Job `system-lifecycle` for one work order. The core's service account may only RUN
// this one job (with an override) — B4 grants that; the job's own service account holds the export / delete powers.
// Only the run id is passed: the job reads the single-use work order from Firestore, so a run started without the core's
// e-mail-code checks finds no order and does nothing. Not configured (P6VC_LIFECYCLE_JOB unset) → no runner.
// Outbound calls go through the shared HTTP client (the one place that calls fetch).
import {createHttpClient} from '../http-client.mjs';

const METADATA = 'http://metadata.google.internal';
const RUN_API = 'https://run.googleapis.com';

export function createLifecycleRunner({project, region, job, fetchImpl}) {
  if (!project || !region || !job) return null;
  const opt = fetchImpl ? {fetchImpl} : {};
  const metadata = createHttpClient({name: 'gcp-metadata', url: METADATA, timeoutMs: 5000, ...opt});
  const runApi = createHttpClient({name: 'cloud-run-admin', url: RUN_API, timeoutMs: 15000, ...opt});
  return Object.freeze({
    async run(runId) {
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(runId || ''))) throw new Error('INVALID_RUN_ID');
      const {json: tok} = await metadata.request({path: '/computeMetadata/v1/instance/service-accounts/default/token', headers: {'Metadata-Flavor': 'Google'}});
      if (!tok || !tok.access_token) throw new Error('RUNNER_TOKEN_FAILED');
      await runApi.request({method: 'POST', path: `/v2/projects/${project}/locations/${region}/jobs/${job}:run`,
        headers: {authorization: 'Bearer ' + tok.access_token, 'content-type': 'application/json'},
        body: JSON.stringify({overrides: {containerOverrides: [{env: [{name: 'P6VC_LIFECYCLE_RUN_ID', value: String(runId)}]}]}})});
      return true;
    }
  });
}

export const lifecycleRunnerFromEnv = (env = process.env, fetchImpl) =>
  createLifecycleRunner({project: env.FIRESTORE_PROJECT_ID, region: env.P6VC_REGION || 'asia-southeast3', job: env.P6VC_LIFECYCLE_JOB, fetchImpl});
