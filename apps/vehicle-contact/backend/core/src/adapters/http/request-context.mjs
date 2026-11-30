// VC-ADR-064: the source IP of the HTTP request, kept for the history rows the Computer-Related Crime Act (s.26) asks for.
// ONE interception point: the HTTP entry runs each request inside requestContext; the Firestore store rule reads
// currentClientIp() when it inserts into a history table (FirestoreRules.js, CLIENT_IP_TABLES). No use case passes it.
//
// Cloud Run's Google front end APPENDS the address it saw to X-Forwarded-For, so the LAST entry is the real client;
// earlier entries are whatever the caller sent and can be forged. Only a well-formed IPv4 / IPv6 address is kept.
import {AsyncLocalStorage, AsyncResource} from 'node:async_hooks';

export const requestContext = new AsyncLocalStorage();

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-fA-F:.]{2,45}$/;

export function clientIpOf(headers = {}) {
  const raw = headers['x-forwarded-for'];
  const value = Array.isArray(raw) ? raw.join(',') : String(raw || '');
  const last = value.split(',').map(s => s.trim()).filter(Boolean).pop() || '';
  if (IPV4.test(last)) return last;
  return last.includes(':') && IPV6.test(last) ? last.toLowerCase() : '';
}

export const currentClientIp = () => requestContext.getStore()?.clientIp || '';

// wrap a (req, res) handler: everything the request awaits sees its own client IP. The handlers read the body with
// req.on('data' / 'end'); an event listener runs in the context of whoever EMITS (the socket, created outside run()), so
// each listener added during the request is bound to the request's context (live 0.9.79: without this the rows had no IP).
export const withRequestContext = handle => (req, res) => requestContext.run({clientIp: clientIpOf(req.headers)}, () => {
  for (const name of ['on', 'addListener', 'once', 'prependListener', 'prependOnceListener']) {
    const original = req[name];
    if (typeof original === 'function') req[name] = (event, listener) => original.call(req, event, typeof listener === 'function' ? AsyncResource.bind(listener) : listener);
  }
  return handle(req, res);
});
