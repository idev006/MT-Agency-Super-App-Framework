// Browser gateway on Cloud Run (VC-ADR-044 PR 2): POST /api/frontend from the web app.
// Same contract as the Cloudflare Worker's /api/frontend it replaces (same HTTP status + error codes, so
// backend/cloudrun/verify-gateway-failclosed.mjs checks either): allowed Origin only (CORS),
// JSON only, size limits, strict envelope, known operations only, DTO payload, bounded nested values, session shape.
// The operation list, DTO fields and public operations come from the backend itself (one source), not a copy.
import {DTO_OPERATIONS, validateOperationPayload} from '../core/src/lib/api/dto/OperationPayloadValidator.js';
import {PUBLIC_OPERATIONS} from '../core/src/lib/api/controllers/OperationController.js';
import {BOT_PROOF_OPS} from '../core/src/lib/domain/policies/BotProof.js';

export const FRONTEND_PATH = '/api/frontend';
const ROUTER_OPERATIONS = ['system.health']; // answered by the Router, no DTO
const KNOWN = new Set([...DTO_OPERATIONS, ...ROUTER_OPERATIONS]);
const PUBLIC = new Set([...PUBLIC_OPERATIONS, ...ROUTER_OPERATIONS]);
const MEDIA = new Set(['photos.upload', 'photos.replace']);
const ENVELOPE_FIELDS = new Set(['apiVersion', 'group', 'action', 'payload', 'requestId', 'sessionToken', 'botProof']);
// VC-ADR-088: the proof of work, only on the bot-checked public operations, only in its own shape (the core checks the work)
const BOT_PROOF = /^\d{9,11}\.[0-9a-z]{1,16}$/;
const MAX_MEDIA_BODY = 8 * 1024 * 1024, MAX_BODY = 32768, MAX_MEDIA_PAYLOAD = 7_500_000;
// arrays are small except where the API takes a list (backend QR_EXPORT_MAX 100, STICKER_CATEGORY_MAX 20)
const ARRAY_MAX = {'qr.export': 100, 'qr.markPrinted': 100, 'system.config.update': 20};
// nesting / keys per object: 3 levels and 10 keys by default; the settings update (system admin only, every value checked by
// its settings entry) carries the print-shop profiles — values.sticker_print.profiles[i].field = 4 levels, 31 keys (VC-ADR-076 profile v3: + media, paper, orientation, edgeMm, cutter, flatten, pagePerFile, separateCutFile)
const SHAPE = {'system.config.update': {depth: 4, keys: 34}};
const DEFAULT_SHAPE = {depth: 3, keys: 10};
const HEX64 = /^[0-9a-f]{64}$/i;
export const OPTIONAL_SESSION = new Set(['campaigns.validate', 'photos.upload', 'registrations.submit']);

// The web app's origins (BRIEF_MOVE_TO_GITHUB_ORG_20261204): the personal Pages origin until the repo moves to the
// organization p6-vehicle-contact, then the organization's own origin only (step 4 removes the first).
export const DEFAULT_ALLOWED_ORIGINS = 'https://p6-vehicle-contact.github.io';
export function allowedOrigin(origin, configured = process.env.P6VC_ALLOWED_ORIGINS) {
  if (typeof origin !== 'string' || !origin) return null;
  if (/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(origin)) return origin; // local dev server (live UI tests)
  const list = String(configured || DEFAULT_ALLOWED_ORIGINS).split(',').map(x => x.trim()).filter(Boolean);
  return list.includes(origin) ? origin : null;
}

export const corsHeaders = origin => ({
  'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type', 'access-control-max-age': '600', vary: 'Origin'
});

function safeValue(value, max, depth = 0, shape = DEFAULT_SHAPE) {
  if (depth > shape.depth) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.length <= 4096 || depth === 0; // top-level strings are bounded by the DTO
  if (Array.isArray(value)) return value.length <= max && value.every(x => safeValue(x, max, depth + 1, shape));
  if (typeof value === 'object') return Object.keys(value).length <= shape.keys && Object.entries(value).every(([k, x]) =>
    /^[A-Za-z0-9_]{1,80}$/.test(k) && !['__proto__', 'constructor', 'prototype'].includes(k) && safeValue(x, max, depth + 1, shape));
  return false;
}

// null when the envelope may go to the application; otherwise the error code (HTTP 403)
export function invalidEnvelope(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'INVALID_BODY';
  if (Object.keys(input).some(k => !ENVELOPE_FIELDS.has(k))) return 'FIELDS_NOT_ALLOWED';
  if (input.apiVersion !== 'v1' || typeof input.group !== 'string' || typeof input.action !== 'string') return 'INVALID_ENVELOPE';
  const op = input.group + '.' + input.action;
  if (!KNOWN.has(op)) return 'OPERATION_NOT_ALLOWED';
  if (input.botProof !== undefined && (!BOT_PROOF_OPS.includes(op) || typeof input.botProof !== 'string' || !BOT_PROOF.test(input.botProof))) return 'FIELDS_NOT_ALLOWED';
  const p = input.payload;
  if (!p || typeof p !== 'object' || Array.isArray(p) || JSON.stringify(p).length > (MEDIA.has(op) ? MAX_MEDIA_PAYLOAD : MAX_BODY)) return 'INVALID_PAYLOAD';
  if (typeof input.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(input.requestId)) return 'INVALID_REQUEST_ID';
  if (ROUTER_OPERATIONS.includes(op)) { if (Object.keys(p).length) return 'INVALID_OPERATION_PAYLOAD'; }
  else {
    try { validateOperationPayload(op, p); } catch { return 'INVALID_OPERATION_PAYLOAD'; }
    if (!Object.values(p).every(v => safeValue(v, ARRAY_MAX[op] || 10, 0, SHAPE[op] || DEFAULT_SHAPE))) return 'INVALID_OPERATION_PAYLOAD';
  }
  // VC-ADR-071: the 3 registration-intake operations take an OPTIONAL session (staff intake sends one; the public path none)
  if (OPTIONAL_SESSION.has(op)) { if (input.sessionToken !== undefined && !HEX64.test(input.sessionToken)) return 'INVALID_SESSION_PAYLOAD'; }
  else if (PUBLIC.has(op)) { if (input.sessionToken !== undefined) return 'INVALID_PUBLIC_PAYLOAD'; }
  else if (!HEX64.test(input.sessionToken || '')) return 'INVALID_SESSION_PAYLOAD';
  return null;
}

// (req, res, application) for requests whose path is FRONTEND_PATH
export function handleFrontend(req, res, application, headers = {}) {
  const origin = allowedOrigin(req.headers.origin);
  let envelope = null;
  const send = (status, body, extra = {}) => {
    res.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
      'x-content-type-options': 'nosniff', ...(origin ? corsHeaders(origin) : {}), ...(typeof headers === 'function' ? headers(envelope) : headers), ...extra});
    res.end(body === null ? '' : JSON.stringify(body));
  };
  if (!origin) return send(403, {error: 'ORIGIN_NOT_ALLOWED'});
  if (req.method === 'OPTIONS') return send(204, null);
  if (req.method !== 'POST') return send(405, {error: 'METHOD_NOT_ALLOWED'});
  if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'application/json') return send(415, {error: 'JSON_REQUIRED'});
  let size = 0, tooLarge = false; const chunks = [];
  req.on('data', c => { size += c.length; if (size > MAX_MEDIA_BODY) { tooLarge = true; chunks.length = 0; } else if (!tooLarge) chunks.push(c); });
  req.on('end', () => {
    if (tooLarge) return send(413, {error: 'REQUEST_TOO_LARGE'});
    const raw = Buffer.concat(chunks).toString('utf8');
    let input;
    try { input = JSON.parse(raw); } catch { return send(400, {error: 'INVALID_JSON'}); }
    const op = input && typeof input === 'object' ? input.group + '.' + input.action : '';
    if (!MEDIA.has(op) && raw.length > MAX_BODY) return send(413, {error: 'REQUEST_TOO_LARGE'});
    envelope = input;
    const invalid = invalidEnvelope(input);
    if (invalid) return send(403, {error: invalid});
    // dispatch: a value (legacy engine) or a promise (core)
    Promise.resolve().then(() => application.dispatch(input, 'POST'))
      .then(result => send(200, result), () => send(500, {ok: false, error: {code: 'OPERATION_FAILED'}}));
  });
}
