// The media ports App.vue provides, with their libraries loaded on first use (they stay out of the first download).
// QR images are synchronous for the components (a computed), so the renderer returns '' until the library has loaded;
// the load sets a reactive ref, every computed that asked re-runs and the image appears.
import { shallowRef } from 'vue'
import { backgroundFile } from '../../domain/qr/sticker-design.js'

const qrModule = shallowRef(null)
let qrLoading = null
export const lazyQrImageRenderer = Object.freeze({
  dataUrl(text, options) {
    const loaded = qrModule.value
    if (loaded) return loaded.qrImageDataUrl(text, options)
    qrLoading ||= import('./qr-image.js').then((module) => { qrModule.value = module })
    return ''
  },
  // VC-ADR-070: vector QR for the print-shop roll ({size, d}); null until the library has loaded (same as dataUrl)
  svgPath(text, options) {
    const loaded = qrModule.value
    if (loaded) return loaded.qrSvgPath(text, options)
    qrLoading ||= import('./qr-image.js').then((module) => { qrModule.value = module })
    return null
  },
})

// fetch the QR library in the background once the first page is up (idle time), so a QR card or a print sheet shows its
// images at once — the first download stays small, the library is just not waited for (FE 0.9.28)
export function preloadQrImageRenderer(schedule = globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 1500))) {
  schedule(() => { qrLoading ||= import('./qr-image.js').then((module) => { qrModule.value = module }) })
}

// VC-ADR-070 PR 3: the print-shop roll PDF (pdf-lib + the canvas face + the vector QR), loaded on the first press only
export const lazyRollPdfBuilder = Object.freeze({
  // logoUrl (VC-ADR-074): the badge, loaded once per file; '' = no badge. VC-ADR-075: each type's background picture is
  // fetched once (backgroundFile) and embedded once; a type without one keeps its plain colour.
  async build({ profile, layout, items, unitMark, title, link, logoUrl = '' }) {
    const base = import.meta.env.BASE_URL
    const [{ buildRollPdf }, { renderStickerFace }, { qrSvgPath }] = await Promise.all([import('./roll-pdf.js'), import('./sticker-face-canvas.js'), import('./qr-image.js')])
    const fontFamily = getComputedStyle(document.body).fontFamily
    const radiusMm = profile.corner === 'ROUND' ? profile.cornerRadiusMm : 0
    const logo = logoUrl ? await createImageBitmap(await (await fetch(logoUrl)).blob()) : null
    return buildRollPdf({ profile, layout, title, byKey: new Map(items.map((x) => [x.vehicleId, x])),
      face: (item) => renderStickerFace({ item, unitMark, fontFamily, radiusMm, logo, plain: !backgroundFile(item.sticker.code) }),
      background: async (item) => { const file = backgroundFile(item.sticker.code); return file ? new Uint8Array(await (await fetch(`${base}${file}`)).arrayBuffer()) : null },
      qr: (item) => qrSvgPath(link(item.token), { margin: 2 }) })
  },
})

const photos = () => import('./image-compress.js')
export const lazyPhotoProcessor = Object.freeze({
  inspect: async (file, policy) => (await photos()).inspectPhoto(file, policy),
  compress: async (file, policy) => (await photos()).compressForUpload(file, policy),
})
