import qrcode from 'qrcode-generator'

// Renders text as a QR image data URL (GIF) for posters/printing. Error level M survives light damage.
// mode 'Alphanumeric' (0-9, A-Z, a few symbols) packs a 64-char hex code into version 4 instead of 5:
// bigger modules at the same size, easier for a phone camera to read.
export function qrImageDataUrl(text, { cellSize = 8, margin = 4, mode } = {}) {
  const qr = qrcode(0, 'M')
  if (mode) qr.addData(text, mode)
  else qr.addData(text)
  qr.make()
  return qr.createDataURL(cellSize, margin)
}

// VC-ADR-070: the same QR as one vector path (a print shop wants it sharp at any size): {size, d} in module units,
// size includes the quiet zone (margin modules on each side).
export function qrSvgPath(text, { margin = 2, mode } = {}) {
  const qr = qrcode(0, 'M')
  if (mode) qr.addData(text, mode)
  else qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  let d = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`
  return { size: n + 2 * margin, d }
}
