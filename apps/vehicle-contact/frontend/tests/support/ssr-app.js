// createSSRApp + the ports App.vue provides (QR image, photo processor), with their real implementations,
// so a component that injects a port renders in a unit test exactly as in the app.
import { createSSRApp } from 'vue'
import { qrImageKey } from '../../src/application/qr/qr-image-port.js'
import { photoProcessorKey } from '../../src/application/media/photo-processor-port.js'
import { qrImageDataUrl } from '../../src/infrastructure/media/qr-image.js'
import { compressForUpload, inspectPhoto } from '../../src/infrastructure/media/image-compress.js'

export function ssrApp(component, props) {
  const app = createSSRApp(component, props)
  app.provide(qrImageKey, { dataUrl: qrImageDataUrl })
  app.provide(photoProcessorKey, { inspect: inspectPhoto, compress: compressForUpload })
  return app
}
