// The acceptance harness through the Node core (VC-ADR-051): the SAME seeds, fake Drive and fake security as the legacy
// harness (gas/tests/acceptance-fixture.mjs), with the core in front — exactly like production: the core answers the
// operations it has, everything else is forwarded to the legacy engine; both work on ONE in-memory store. So the legacy
// acceptance tests (generated as async copies by scripts/gen-core-acceptance.mjs) run end to end through the core, and
// keep passing while operations move from the legacy engine to the core.
import {pdfReportRenderer} from '../../src/adapters/pdf/activity-report-pdf.mjs';
import {createAcceptanceHarness as legacyHarness, PHOTO_SLOTS} from '../../../gas/tests/acceptance-fixture.mjs';
import {BOT_PROOF_OPS, solveBotProof} from '../../src/lib/domain/policies/BotProof.js';
import {createCoreFacade} from '../../src/facade/operations.mjs';
import {createRouter} from '../../src/http/routing.mjs';
export {PHOTO_SLOTS, SAMPLE_PASSWORD, FIXED_NOW, assertOk, assertError} from '../../../gas/tests/acceptance-fixture.mjs';

// the core's async Store port over the harness's synchronous store (the same rows, the same injected failures)
export function asyncStoreOver(store) {
  const readOne = r => (r.kind === 'one' ? store.one(r.name, r.filter)
    : r.kind === 'versioned' ? {row: store.one(r.name, r.filter), version: null}
      : r.kind === 'count' ? store.list(r.name, r.filter).length
        : r.kind === 'newest' ? store.listNewest(r.name, r.filter, r.limit || 1)
          : store.list(r.name, r.filter, ...(r.limit ? [r.limit] : [])));
  const self = {
    supportsTtl: false,
    one: async (t, f) => store.one(t, f),
    list: async (t, f, l) => store.list(t, f, ...(l ? [l] : [])),
    listNewest: async (t, f, l) => store.listNewest(t, f, l),
    // the in-memory store has no _seq: the cursor is the position in the newest-first list (same contract as store.mjs)
    pageNewest: async (t, f, {limit = 500, after = null} = {}) => {
      const all = store.list(t, f).reverse(), from = after ? after.seq : 0, rows = all.slice(from, from + limit);
      return {rows, next: from + limit < all.length ? {seq: from + limit, ids: []} : null};
    },
    count: async (t, f) => store.list(t, f).length,
    insert: async (t, row) => store.insert(t, row),
    update: async (t, f, fields) => store.update(t, f, fields),
    remove: async (t, f) => store.remove(t, f),
    patch: async (t, f, fields) => (store.update(t, f, fields), true),
    writeMany: async ops => store.writeMany(ops),
    readMany: async (reqs, opts = {}) => { for (const [t, row] of opts.inserts || []) store.insert(t, row); return reqs.map(readOne); },
    withLock: async fn => fn(),
    sequence: async fn => fn(self) // the harness store has no isolation either; one in-memory store
  };
  return self;
}

export function createAcceptanceHarness(options = {}) {
  const h = legacyHarness(options);
  const s = h.security;
  const core = createCoreFacade({store: asyncStoreOver(h.store), reports: options.reports === undefined ? pdfReportRenderer : options.reports,
    media: {read: async r => h.drivePhotos.read(r), upload: async (b, m) => h.drivePhotos.upload(b, m), trash: async r => h.drivePhotos.trash(r),
      list: async t => (h.drivePhotos.list ? h.drivePhotos.list(t) : {files: [], nextPageToken: null}),
      organize: async req => (h.drivePhotos.organize ? h.drivePhotos.organize(req) : {folderId: ''}),
      stat: async refs => (h.drivePhotos.stat ? h.drivePhotos.stat(refs) : {files: []}),
      trashAll: async () => h.drivePhotos.trashAll(),
      // VC-ADR-068: the owner-mail op of the bridge (tests pass a recorder)
      mailOwner: async (subject, body, to) => (options.mailOwner ? options.mailOwner(subject, body, to) : {sent: true, to: 'o***@example.org'}),
      ...(options.backupMedia || {})}, // VC-ADR-079: the backup ops of the bridge (tests pass fakeDrive())
    passwords: {hash: async p => s.hashPassword(p), verify: async (p, stored) => (stored == null ? false : s.verifyPassword(p, stored))},
    google: {verify: async token => s.verifyGoogle(token)},
    now: () => s.now(), sha256: x => s.sha256(x), id: () => s.secretToken(), deriveSecret: purpose => s.deriveSecret(purpose), retentionExecuteEnabled: true, resetEnabled: options.allowSystemReset === true,
    dataOwnerUserId: options.dataOwnerUserId || '', lifecycleRunner: options.lifecycleRunner || null});
  const router = createRouter({legacy: {dispatch: async (e, m) => h.dispatch(e, m)}, core});
  // VC-ADR-071: the legacy suites model the registrant WITHOUT an actor; the core now answers that as the PUBLIC path (switch,
  // campaign flag, per-IP limit, no duplicate disclosure). Those suites keep the rules they specify by running the registration
  // intake as assisted staff intake (the REGISTRATION_ADMIN session) — the legacy rules unchanged. The public path itself is
  // tested in tests/public-registration.test.mjs with {anonymous: true}.
  const INTAKE = new Set(['campaigns.validate', 'photos.upload', 'registrations.submit']);
  // VC-ADR-088: a public call (no session) to a bot-checked op carries a fresh proof, like the web app; opts.botProof
  // overrides it (a string, or null = none) for the tests of the check itself
  const proofFor = async (operation, token, opts) => ('botProof' in opts ? opts.botProof
    : !token && BOT_PROOF_OPS.includes(operation) ? nextProof(operation) : null);
  // the clock is frozen in most suites: each proof searches on from the last one (a repeated proof is refused, as live)
  // (a chain per op + second, so parallel calls never find the same proof)
  const lastProof = new Map();
  function nextProof(op) {
    const secs = Math.floor(Date.parse(s.now()) / 1000), k = op + '|' + secs;
    const next = (lastProof.get(k) || Promise.resolve(null)).then(prev => solveBotProof({op, nowSeconds: secs, sha256Hex: x => s.sha256(x),
      start: prev ? parseInt(prev.split('.')[1], 36) + 1 : 0}));
    lastProof.set(k, next);
    return next;
  }
  const send = async (operation, payload, token, opts) => {
    const [group, ...actions] = operation.split('.');
    const botProof = await proofFor(operation, token, opts);
    return router.dispatch({apiVersion: opts.version || 'v1', group, action: actions.join('.'), payload,
      ...(token ? {sessionToken: token} : {}), ...(botProof ? {botProof} : {}), requestId: 'syntheticAcceptance'}, opts.method || 'POST');
  };
  const EXPIRED = new Set(['SESSION_EXPIRED', 'SESSION_IDLE_EXPIRED', 'UNAUTHENTICATED']);
  const call = async (operation, payload = {}, actor = null, opts = {}) => {
    const intake = options.intakeActor || 'reg';
    if (actor || opts.anonymous || !INTAKE.has(operation) || !h.tokens[intake]) return send(operation, payload, actor ? h.tokens[actor] : null, opts);
    // assisted intake: a suite that moves the clock past the session's life gets a fresh REGISTRATION_ADMIN session
    const first = await send(operation, payload, h.tokens[intake], opts);
    if (first.ok || !EXPIRED.has(first.error && first.error.code)) return first;
    h.tokens[intake] = h.sessions.issue(h.store.one('vc_users', {user_id: 'u-' + intake})).sessionToken;
    return send(operation, payload, h.tokens[intake], opts);
  };
  const as = (actor, operation, payload) => call(operation, payload, actor);
  async function stagePhotos(campaignToken) {
    const photos = [];
    for (const slot of PHOTO_SLOTS) {
      const r = await call('photos.upload', {campaignToken, slot, base64Image: 'AAAA-binary-fake', mimeType: 'image/png'});
      if (!r.ok) throw Error('photos.upload failed: ' + JSON.stringify(r));
      photos.push({slot, photoId: r.data.photoId});
    }
    return photos;
  }
  async function createCampaign() {
    const c = await as('sys', 'campaigns.create', {startsAt: '2026-11-17T00:00:00.000Z', endsAt: '2026-11-20T00:00:00.000Z', maxSubmissions: 5});
    if (!c.ok) throw Error('createCampaign: ' + JSON.stringify(c)); return c.data;
  }
  async function createOrganization() {
    const o = await as('sys', 'organizations.create', {name: 'Synthetic Region Six', type: 'POLICE'});
    if (!o.ok) throw Error('createOrganization: ' + JSON.stringify(o)); return o.data.organizationId;
  }
  return {...h, call, as, stagePhotos, createCampaign, createOrganization, core, engineFor: op => router.engineFor(op)};
}
