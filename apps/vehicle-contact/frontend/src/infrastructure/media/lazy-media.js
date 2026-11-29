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
})

const photos = () => import('./image-compress.js')
export const lazyPhotoProcessor = Object.freeze({
  inspect: async (file, policy) => (await photos()).inspectPhoto(file, policy),
  compress: async (file, policy) => (await photos()).compressForUpload(file, policy),
})
