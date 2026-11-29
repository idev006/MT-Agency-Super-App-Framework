// Port: the device-side photo processing the registration and maintenance screens use (VC-ADR-055).
// The browser implementation (infrastructure/media/image-compress.js) is provided by App.vue.
//   inspect(file, policy)  → '' or a problem code, without encoding
//   compress(file, policy) → { base64Image, mimeType } that follows the admin photo rules
export const photoProcessorKey = Symbol('photoProcessor')

export function assertPhotoProcessor(processor) {
  if (!processor || ['inspect', 'compress'].some((method) => typeof processor[method] !== 'function')) {
    throw new TypeError('photo processor must implement inspect and compress')
  }
  return processor
}
