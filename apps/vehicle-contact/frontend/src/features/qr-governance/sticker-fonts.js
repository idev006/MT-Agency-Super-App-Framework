// VC-ADR-075 (UI side — infrastructure may not be imported here, FE-DEP): the sticker font (Pridi, SIL OFL, served from public/fonts/) — loaded once, on the first sticker shown, and
// awaited before the PDF faces are drawn (a canvas does not wait for a web font by itself).
import { STICKER_FONT, STICKER_FONT_FILES } from '../../domain/qr/sticker-design.js'

let loading = null
export function loadStickerFonts(base = import.meta.env.BASE_URL) {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve(false)
  loading ||= Promise.all(Object.entries(STICKER_FONT_FILES).map(async ([weight, file]) => {
    const face = new FontFace(STICKER_FONT, `url(${base}${file})`, { weight, style: 'normal' })
    await face.load()
    document.fonts.add(face)
  })).then(() => true, () => { loading = null; return false }) // offline: the fallback font, retried next time
  return loading
}

// the CSS / canvas font stack: Pridi, then the app's own font if Pridi could not load
export const stickerFontStack = () => `${STICKER_FONT}, ${typeof document !== 'undefined' ? getComputedStyle(document.body).fontFamily : 'sans-serif'}`

// how wide a text is, in em (1 em = the font size): lets a line shrink to the width it may use, as canvas fillText(maxWidth)
let measureCtx = null
export function textWidthEm(text, weight) {
  if (typeof document === 'undefined') return 0
  measureCtx ||= document.createElement('canvas').getContext('2d')
  if (!measureCtx) return 0
  measureCtx.font = `${weight} 100px ${stickerFontStack()}`
  return measureCtx.measureText(String(text || '')).width / 100
}
