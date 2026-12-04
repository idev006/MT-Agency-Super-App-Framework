// Bot check for the public pages (VC-ADR-088 PR 2; owner 2026-12-04 "ทำส่วนที่ยังขาด ยกเว้นเรื่อง PDPA" and "ระบบควร
// maintenance less"): a proof of work instead of a CAPTCHA service — no account, no key, no cost, nothing to renew, no
// visitor data sent to anyone. Before a public request the browser finds a nonce whose hash starts with BOT_PROOF_BITS zero
// bits (~65,000 tries, about a second on a phone); the core checks it with ONE hash and accepts each proof once. A person
// does not notice; a bot that sends thousands of requests (from many IPs, past the per-IP limits) pays for every one.
//   proof  "<unix seconds>.<nonce>"  — the hash input is "p6vc-bot|<operation>|<seconds>|<nonce>" (one operation only)
//   time   within ±BOT_PROOF_WINDOW_S of the core's clock: wide on purpose (a phone with a wrong clock still works);
//          replay is stopped by the one-time record, not by the time
// Not a setting: the web app and the core must agree on it, and no admin can judge a good number (owner rule: settings are
// for what an admin could tune). ONE module for the core and the web app (pure, no imports).
export const BOT_PROOF_BITS = 16;
export const BOT_PROOF_WINDOW_S = 24 * 3600;
export const BOT_PROOF_OPS = Object.freeze(['registrations.submit', 'registrations.status', 'owners.activate']);
const PROOF = /^(\d{9,11})\.([0-9a-z]{1,16})$/;

export const botProofInput = (op, seconds, nonce) => `p6vc-bot|${op}|${seconds}|${nonce}`;

export function leadingZeroBits(hex) {
  let bits = 0;
  for (const ch of String(hex)) {
    const v = parseInt(ch, 16);
    if (v === 0) { bits += 4; continue; }
    return bits + Math.clz32(v) - 28;
  }
  return bits;
}

// the core: a proof string → its hash (the one-time key), or throws BOT_CHECK_FAILED
export function checkBotProof({proof, op, nowSeconds, sha256Hex, bits = BOT_PROOF_BITS}) {
  const m = PROOF.exec(typeof proof === 'string' ? proof : '');
  if (!m || !BOT_PROOF_OPS.includes(op) || Math.abs(Number(m[1]) - nowSeconds) > BOT_PROOF_WINDOW_S) throw new Error('BOT_CHECK_FAILED');
  const hex = sha256Hex(botProofInput(op, m[1], m[2]));
  if (leadingZeroBits(hex) < bits) throw new Error('BOT_CHECK_FAILED');
  return hex;
}

// the web app (and test clients): find a proof; `pause` (async) is awaited every `chunk` tries so the page stays responsive
export async function solveBotProof({op, nowSeconds, sha256Hex = sha256HexOf, bits = BOT_PROOF_BITS, start = 0, chunk = 4000, pause = null}) {
  const seconds = String(Math.floor(nowSeconds));
  for (let n = start; ; n++) {
    const nonce = n.toString(36);
    if (leadingZeroBits(sha256Hex(botProofInput(op, seconds, nonce))) >= bits) return `${seconds}.${nonce}`;
    if (pause && n % chunk === chunk - 1) await pause();
  }
}

// SHA-256 of a string (UTF-8) as hex — plain JS so the browser can run it synchronously (WebCrypto is async per call,
// far too slow for 65,000 tries); tests check it against node:crypto.
const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb,
  0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f,
  0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
const W = new Uint32Array(64);
const rotr = (x, n) => (x >>> n) | (x << (32 - n));
export function sha256HexOf(text) {
  const bytes = new TextEncoder().encode(String(text));
  const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(bytes); buf[len] = 0x80;
  const bitLen = len * 8;
  buf[total - 4] = (bitLen >>> 24) & 255; buf[total - 3] = (bitLen >>> 16) & 255; buf[total - 2] = (bitLen >>> 8) & 255; buf[total - 1] = bitLen & 255;
  buf[total - 5] = Math.floor(bitLen / 2 ** 32) & 255;
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = (buf[o + 4 * i] << 24) | (buf[o + 4 * i + 1] << 16) | (buf[o + 4 * i + 2] << 8) | buf[o + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return Array.from(H, x => x.toString(16).padStart(8, '0')).join('');
}
