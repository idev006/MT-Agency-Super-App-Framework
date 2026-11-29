// Port: turns a link into a QR image (data URL) for the vehicle QR card, the sticker sheet and the campaign share tools.
// The implementation (infrastructure/media/qr-image.js) is provided by App.vue.
export const qrImageKey = Symbol('qrImage')

export function assertQrImageRenderer(renderer) {
  if (!renderer || typeof renderer.dataUrl !== 'function') throw new TypeError('QR image renderer must implement dataUrl')
  return renderer
}
