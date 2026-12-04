// Content Security Policy of the web app (owner 2026-12-04 "ทำส่วนที่ยังขาด"): a second wall if a bug ever lets
// someone's text run as script. GitHub Pages cannot send headers, so the policy is a <meta> written into index.html
// at BUILD time (the dev server stays without it). What the app needs, and nothing else:
//   scripts / workers  only this site (the Vite bundle; no inline script, no eval)
//   connect            this site + the core (VITE_CORE_API_URL) — every API call goes there — + Google Fonts (the font CSS is fetched)
//   images             this site + data: (QR codes, photos as base64) + blob: (photo previews before upload)
//   styles / fonts     this site + Google Fonts (Krub); inline styles (Vue :style, html5-qrcode)
//   camera             mediastream: / blob: for the QR scanner
// frame-ancestors cannot be set from a <meta> (browsers ignore it there); see docs/SECURITY_ASSESSMENT_20261204.md.
export function buildCsp(coreUrl) {
  let core = ''
  try { core = coreUrl ? new URL(coreUrl).origin : '' } catch { core = '' }
  const directives = {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'worker-src': ["'self'", 'blob:'],
    'connect-src': ["'self'", core, 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'].filter(Boolean),
    'img-src': ["'self'", 'data:', 'blob:'],
    'media-src': ["'self'", 'blob:', 'mediastream:'],
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  }
  return Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ')
}

// Vite plugin: the <meta http-equiv="Content-Security-Policy"> goes right after <meta charset> (before any script or
// style) in the built index.html only
export function cspPlugin(coreUrl) {
  const meta = () => `<meta http-equiv="Content-Security-Policy" content="${buildCsp(coreUrl)}" />`
  return {
    name: 'p6vc-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => (/<meta charset="UTF-8" \/>/i.test(html)
        ? html.replace(/<meta charset="UTF-8" \/>/i, (m) => `${m}\n    ${meta()}`)
        : html.replace('<head>', `<head>\n    ${meta()}`)),
    },
  }
}
