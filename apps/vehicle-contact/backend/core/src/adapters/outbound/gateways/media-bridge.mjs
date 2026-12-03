// Gateway: photo files in the owner's Google Drive through the signed GAS bridge (port MediaStore, VC-ADR-034/047).
// Same wire contract as backend/cloudrun/media-bridge-client.mjs, but async. Retries only read / trash / list (registry).
import {signMediaBridge} from '../signers/hmac-media-bridge.mjs';

// load test 2026-12-02: at 150 uploads in flight 29 failed with BRIDGE_DRIVE_FAILED (Drive refused under the burst). An
// upload whose Drive write FAILED created no file, so it is tried once more after a short random wait; a timeout or any
// other error is not (the file may exist — a second try could leave a stray file).
export const UPLOAD_RETRY_CODE = 'BRIDGE_DRIVE_FAILED';
const defaultSleep = ms => new Promise(r => setTimeout(r, ms));
export function createMediaBridgeGateway({http, secret, idempotent = [], now = () => new Date().toISOString(), sleep = defaultSleep,
  random = Math.random, log = null}) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('MEDIA_BRIDGE_NOT_CONFIGURED');
  async function call(op, args) {
    const ts = now();
    const sig = signMediaBridge({secret, op, ts, args});
    let json;
    try {
      ({json} = await http.request({method: 'POST', headers: {'content-type': 'text/plain;charset=utf-8'},
        body: JSON.stringify({bridge: 'media', op, ts, args, sig}), idempotent: idempotent.includes(op)}));
    } catch (e) { throw new Error(e?.code || 'UPSTREAM_UNAVAILABLE'); }
    if (!json || json.ok !== true) {
      const code = typeof json?.error?.code === 'string' ? json.error.code : 'MEDIA_BRIDGE_FAILED';
      log?.({event: 'media-bridge-error', op, code}); // load test 2026-12-02: HTTP 200 + ok:false was invisible in the logs
      throw new Error(code);
    }
    return json.data;
  }
  return Object.freeze({
    upload: async (base64, mime) => {
      try { return await call('upload', {base64, mime}); }
      catch (e) {
        if (!e || e.message !== UPLOAD_RETRY_CODE) throw e;
        const waitMs = 800 + Math.floor(random() * 1200);
        log?.({event: 'media-upload-retry', code: e.message, waitMs});
        await sleep(waitMs);
        return call('upload', {base64, mime});
      }
    },
    read: storageRef => call('read', {storageRef}),
    trash: async storageRef => (await call('trash', {storageRef})).trashed === true,
    trashAll: () => call('trashAll', {}),
    list: pageToken => call('list', pageToken ? {pageToken} : {}),
    organize: req => call('organize', req), // VC-ADR-050
    stat: refs => call('stat', {refs}),
    // VC-ADR-068 B2: mail to the Apps Script owner only (the address never leaves Google)
    // to: the data owner's verified address (B3); empty → the Apps Script owner
    mailOwner: (subject, body, to = '') => call('mailOwner', to ? {subject, body, to} : {subject, body}),
    mailStatus: () => call('mailStatus', {}),
    // VC-ADR-078: the nightly backup files in their own private Drive folder (never retried: a put may already exist)
    backupPut: (name, base64) => call('backupPut', {name, base64}),
    backupList: pageToken => call('backupList', pageToken ? {pageToken} : {}),
    backupTrash: id => call('backupTrash', {id}),
    backupRead: id => call('backupRead', {id}), // PR 3: read-only, retried (registry idempotent)
    backupReadMany: ids => call('backupReadMany', {ids}) // VC-ADR-081: {files, left}; an older bridge answers BRIDGE_BAD_REQUEST
  });
}
