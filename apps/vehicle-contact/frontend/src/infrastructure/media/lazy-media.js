// The media ports App.vue provides, with their libraries loaded on first use (they stay out of the first download).
// QR images are synchronous for the components (a computed), so the renderer returns '' until the library has loaded;
// the load sets a reactive ref, every computed that asked re-runs and the image appears.
import { shallowRef } from 'vue'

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

const photos = () => import('./image-compress.js')
export const lazyPhotoProcessor = Object.freeze({
  inspect: async (file, policy) => (await photos()).inspectPhoto(file, policy),
  compress: async (file, policy) => (await photos()).compressForUpload(file, policy),
})
