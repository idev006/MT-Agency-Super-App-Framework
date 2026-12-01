// VC-ADR-070: stickers laid out on a print-shop roll (or a custom sheet) by a print profile (sticker-print.js). All mm.
//   - each sticker = its trim square (the die-cut line) + colour bleed past it
//   - cut lines are `gapMm` apart; the bleed is clipped to half the gap so one sticker's colour never reaches the next cut
//   - rows run across the roll width; each size starts a new row (biggest first); a new file starts past maxLengthMm
//   - the margin round the edge leaves room for the bleed and, when asked, the cutter's registration marks
// Pure: no DOM. The print sheet draws exactly these positions; the page shows the area and cost from the same numbers.
export const EDGE_MM = 5
export const MARK_MM = 5 // registration mark size
export const MARK_ZONE_MM = 12 // room the marks take at the edge (mark + clear space)

export const effectiveBleed = (p) => Math.min(p.bleedMm, p.gapMm / 2)
export const marginOf = (p) => EDGE_MM + (p.registrationMarks ? MARK_ZONE_MM : 0)

// how many of one size fit across the roll
export function perRow(profile, sizeCm) {
  const trim = sizeCm * 10, m = marginOf(profile)
  return Math.max(0, Math.floor((profile.rollWidthMm - 2 * m + profile.gapMm) / (trim + profile.gapMm)))
}

// items: [{ key, size }] (size in cm) → { files: [{ widthMm, lengthMm, cells: [{ key, size, x, y }] }], areaSqm, usedPct, cost, unfit }
export function layoutRoll(profile, items) {
  const m = marginOf(profile), gap = profile.gapMm, maxLen = profile.maxLengthMm
  const sizes = [...new Set(items.map((x) => x.size))].sort((a, b) => b - a)
  const files = []
  let file = null, y = 0
  const unfit = []
  const newFile = () => { file = { widthMm: profile.rollWidthMm, lengthMm: 0, cells: [] }; files.push(file); y = m }
  for (const size of sizes) {
    const trim = size * 10, cols = perRow(profile, size)
    const list = items.filter((x) => x.size === size)
    if (!cols || trim + 2 * m > maxLen) { unfit.push(...list); continue }
    for (let i = 0; i < list.length; i += cols) {
      if (!file || y + trim + m > maxLen) newFile()
      list.slice(i, i + cols).forEach((x, c) => file.cells.push({ key: x.key, size, x: m + c * (trim + gap), y }))
      y += trim + gap
      file.lengthMm = Math.ceil(y - gap + m)
    }
  }
  const areaSqm = files.reduce((a, f) => a + (f.widthMm * f.lengthMm) / 1e6, 0)
  const stickerSqm = items.filter((x) => !unfit.includes(x)).reduce((a, x) => a + (x.size * x.size) / 1e4, 0)
  return {
    files, unfit,
    areaSqm: Math.round(areaSqm * 1000) / 1000,
    usedPct: areaSqm ? Math.round((stickerSqm / areaSqm) * 100) : 0,
    cost: profile.pricePerSqm === null ? null : Math.round(areaSqm * profile.pricePerSqm * 100) / 100,
  }
}

// the die-cut path of one sticker, as an SVG rect (mm, relative to the sticker's trim corner)
export function cutRect(profile, sizeCm) {
  const s = sizeCm * 10
  const r = profile.corner === 'ROUND' ? Math.min(profile.cornerRadiusMm, s / 2) : 0
  return { width: s, height: s, rx: r }
}
export const ptToMm = (pt) => (pt * 25.4) / 72
export const dashOf = (profile) => (profile.lineStyle === 'DASHED' ? `${2} ${1}` : '') // mm
