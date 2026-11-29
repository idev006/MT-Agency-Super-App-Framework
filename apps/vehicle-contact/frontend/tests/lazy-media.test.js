import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { lazyPhotoProcessor, lazyQrImageRenderer } from '../src/infrastructure/media/lazy-media.js'
import { assertPhotoProcessor } from '../src/application/media/photo-processor-port.js'
import { assertQrImageRenderer } from '../src/application/qr/qr-image-port.js'

describe('media ports load their libraries on first use', () => {
  it('the QR renderer answers empty until the library is loaded, then the image', async () => {
    assertQrImageRenderer(lazyQrImageRenderer)
    expect(lazyQrImageRenderer.dataUrl('https://x/#/q/abc')).toBe('')
    await expect.poll(() => lazyQrImageRenderer.dataUrl('https://x/#/q/abc')).toMatch(/^data:image\/gif;base64,/)
    await nextTick()
  })

  it('the photo processor keeps the port shape and refuses a non-image like the browser codec', async () => {
    assertPhotoProcessor(lazyPhotoProcessor)
    await expect(lazyPhotoProcessor.compress(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).rejects.toMatchObject({ code: 'INVALID_MEDIA' })
  })
})

describe('the QR library is fetched in the background after start-up', () => {
  it('preload schedules the import once; the renderer then answers at once', async () => {
    const { preloadQrImageRenderer, lazyQrImageRenderer: renderer } = await import('../src/infrastructure/media/lazy-media.js')
    const scheduled = []
    preloadQrImageRenderer((fn) => scheduled.push(fn))
    expect(scheduled).toHaveLength(1)
    scheduled[0]()
    await expect.poll(() => renderer.dataUrl('https://x/#/q/abc')).toMatch(/^data:image\/gif;base64,/)
  })
})
