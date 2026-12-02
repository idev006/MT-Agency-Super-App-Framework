// Port (VC-ADR-070 PR 3): builds the print-shop roll PDF (bytes) from a profile, its layout and the stickers.
// build({ profile, layout, items, unitMark, title }) → Promise<[{ bytes, page, pages }]> (VC-ADR-076: one file, or one per page
// when profile.pagePerFile); items: READY export items with size, sticker,
// plate, provinceName, shortCode, token. The implementation (infrastructure/media/lazy-media.js → roll-pdf.js, loaded on the
// first press) is provided by App.vue, so the page never imports infrastructure.
export const rollPdfKey = Symbol('rollPdf')

export function assertRollPdfBuilder(builder) {
  if (!builder || typeof builder.build !== 'function') throw new TypeError('Roll PDF builder must implement build')
  return builder
}
