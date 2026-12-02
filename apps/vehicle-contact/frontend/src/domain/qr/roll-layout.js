// VC-ADR-070: stickers laid out on a print-shop roll (or a custom sheet) by a print profile (sticker-print.js). All mm.
// Profile v2 (the shop's sample; owner 2026-12-01 "เส้นที่จะไดคัท คือ เส้นขอบสีดำยื่นเกินออกมาประมาณ 1 มม." — the pink line in
// the sample is only Illustrator's path view):
//   artwork      the sticker's printed design, size = the size in cm (colour, plate, QR)
//   border       a printed ring borderMm wide (borderHex) OUTSIDE the artwork — the shop die-cuts along it
//   cut path     optional (cutLine NONE by default): on the border's OUTER edge or its CENTER (on the artwork edge without
//                a border)
//   bleed        colour past the artwork, used only without a border (clipped to the white space round the sticker)
//   frame        a CSS-like box (owner: "เฟรมก็มี border size border color padding margin border radius"): its border
//                (frameBorderMm, frameHex, frameRadiusMm) counts in the box; padding = the frame's inner edge → the sticker's
//                black border; margin = frame → frame. Frame box = artwork + 2 × (black border + padding + frame border).
//                Rows run across the roll width; each size starts a new row (biggest first); a new file starts past maxLengthMm
//   edge         a margin round the file for the cutter (and its registration marks when asked): the profile's edgeMm
//                (v3; a roll 5 mm as always, an office printer ~8 mm)
// VC-ADR-076: one layout wherever it is printed. A SHEET profile (paper A0–A5) is laid out the same way; its pages are the
// paper's full size (a roll file is as long as its content).
// Pure: no DOM. The print sheet and the app PDF draw exactly these positions; the page shows area and cost from them.
export const EDGE_MM = 5 // a profile without edgeMm (v2)
export const MARK_MM = 5 // registration mark size
export const MARK_ZONE_MM = 12 // room the marks take at the edge (mark + clear space)

export const edgeOf = (p) => (typeof p.edgeMm === 'number' ? p.edgeMm : EDGE_MM)
export const marginOf = (p) => edgeOf(p) + (p.registrationMarks ? MARK_ZONE_MM : 0)
const border = (p) => (p.borderMm > 0 ? p.borderMm : 0)
const frameBorder = (p) => (p.frame ? p.frameBorderMm : 0)
const insetOf = (p) => border(p) + p.paddingMm + frameBorder(p) // the frame's outer edge → the artwork
export const boxOf = (p, sizeCm) => sizeCm * 10 + 2 * insetOf(p) // the frame box (outer edge)
// how far the print (the border, or the colour bleed without one) reaches past the artwork
export const outsetOf = (p) => (border(p) ? p.borderMm : Math.min(p.bleedMm, p.paddingMm + p.marginMm / 2))
// the printed border ring: its centre line offset from the artwork edge and its width; null without a border
export const borderRing = (p) => (border(p) ? { offset: p.borderMm / 2, width: p.borderMm } : null)
// where the optional cut path runs, measured outward from the artwork edge; null when the file carries no cut path
export function cutOffset(p) {
  if (p.cutLine === 'NONE') return null
  return border(p) ? (p.cutPosition === 'CENTER' ? p.borderMm / 2 : p.borderMm) : 0
}

// how many of one size fit across the roll
export function perRow(profile, sizeCm) {
  const box = boxOf(profile, sizeCm), m = marginOf(profile)
  return Math.max(0, Math.floor((profile.rollWidthMm - 2 * m + profile.marginMm) / (box + profile.marginMm)))
}

// items: [{ key, size }] (size in cm) → { files: [{ widthMm, lengthMm, cells: [{ key, size, x, y }] }], areaSqm, usedPct, cost, unfit }
// x, y = the top-left corner of the ARTWORK
export function layoutRoll(profile, items) {
  const m = marginOf(profile), gap = profile.marginMm, inset = insetOf(profile), maxLen = profile.maxLengthMm
  const sizes = [...new Set(items.map((x) => x.size))].sort((a, b) => b - a)
  const files = []
  let file = null, y = 0
  const unfit = []
  const newFile = () => { file = { widthMm: profile.rollWidthMm, lengthMm: 0, cells: [] }; files.push(file); y = m }
  for (const size of sizes) {
    const box = boxOf(profile, size), cols = perRow(profile, size)
    const list = items.filter((x) => x.size === size)
    if (!cols || box + 2 * m > maxLen) { unfit.push(...list); continue }
    for (let i = 0; i < list.length; i += cols) {
      if (!file || y + box + m > maxLen) newFile()
      list.slice(i, i + cols).forEach((x, c) => file.cells.push({ key: x.key, size, x: m + c * (box + gap) + inset, y: y + inset }))
      y += box + gap
      file.lengthMm = profile.media === 'SHEET' ? maxLen : Math.ceil(y - gap + m) // a sheet page = the whole paper
    }
  }
  const areaSqm = files.reduce((a, f) => a + (f.widthMm * f.lengthMm) / 1e6, 0)
  const stickerSqm = items.filter((x) => !unfit.includes(x)).reduce((a, x) => a + ((x.size * 10 + 2 * border(profile)) ** 2) / 1e6, 0)
  return {
    files, unfit,
    areaSqm: Math.round(areaSqm * 1000) / 1000,
    usedPct: areaSqm ? Math.round((stickerSqm / areaSqm) * 100) : 0,
    cost: profile.pricePerSqm === null ? null : Math.round(areaSqm * profile.pricePerSqm * 100) / 100,
  }
}

// a rounded square grown by `by` mm on every side, relative to the artwork's corner (the radius grows with it)
export function grownRect(profile, sizeCm, by) {
  const s = sizeCm * 10
  const r = profile.corner === 'ROUND' ? Math.max(0, Math.min(profile.cornerRadiusMm + by, s / 2 + by)) : 0
  return { x: 0 - by, y: 0 - by, width: s + 2 * by, height: s + 2 * by, rx: r } // 0 - by: never -0
}
// the optional cut path (null when none) and the frame of one sticker
export const cutRect = (profile, sizeCm) => { const o = cutOffset(profile); return o === null ? null : grownRect(profile, sizeCm, o) }
// the frame's stroke: centred inside the box by half its width, the corner radius from the setting (not the sticker's)
export function frameRect(profile, sizeCm) {
  const s = sizeCm * 10, by = insetOf(profile) - frameBorder(profile) / 2, w = s + 2 * by
  return { x: 0 - by, y: 0 - by, width: w, height: w, rx: Math.max(0, Math.min(profile.frameRadiusMm - frameBorder(profile) / 2, w / 2)) }
}
export const ptToMm = (pt) => (pt * 25.4) / 72
export const dashOf = (profile) => (profile.lineStyle === 'DASHED' ? `${2} ${1}` : '') // mm
