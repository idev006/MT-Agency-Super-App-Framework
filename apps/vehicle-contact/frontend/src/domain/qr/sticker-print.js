// VC-ADR-070 (owner 2026-12-01 "เรื่องเหล่านี้ ... ให้ systemadmin ตั้งค่าได้"): the print-shop profiles + the sticker sizes
// offered. The server owns the rule (backend StickerPrintPolicy.js) and checks every save; this mirrors its ranges and
// defaults for the settings form and the print page (tests/sticker-print.test.js fails on drift). Profile v2: printed border,
// frame, padding, margin, cut position (the shop's sample, owner "อนุมัติตามที่เสนอ"). Profile v3 (VC-ADR-076, owner 2026-12-02
// "ไม่ว่าจะพิมพ์ที่ไหน ควรออกมาเหมือนกัน"): media ROLL | SHEET (paper A0–A5 + orientation; its size comes from the paper), edgeMm.
export const STICKER_PRINT_KEY = 'sticker_print'
export const SIZE_RANGE = Object.freeze([4, 15])
export const SIZES_MAX = 4
export const PROFILES_MAX = 10
// NONE = no cut path in the file: the shop cuts along the printed black border (owner 2026-12-01: "เส้นที่จะไดคัท คือ เส้นขอบสีดำ")
export const CUT_LINES = Object.freeze(['NONE', 'MAGENTA', 'SPOT'])
export const LINE_STYLES = Object.freeze(['SOLID', 'DASHED'])
export const CORNERS = Object.freeze(['SQUARE', 'ROUND'])
// where an (optional) cut path runs on the black border, which lies OUTSIDE the artwork
export const CUT_POSITIONS = Object.freeze(['OUTER', 'CENTER'])
export const MEDIA = Object.freeze(['ROLL', 'SHEET'])
export const ORIENTATIONS = Object.freeze(['PORTRAIT', 'LANDSCAPE'])
// ISO 216 paper sizes, mm (portrait: width × height)
export const PAPERS = Object.freeze({ A0: Object.freeze([841, 1189]), A1: Object.freeze([594, 841]), A2: Object.freeze([420, 594]),
  A3: Object.freeze([297, 420]), A4: Object.freeze([210, 297]), A5: Object.freeze([148, 210]),
  // digital presses (e.g. Konica Minolta AccurioPress): SRA3 and 13 × 19 in (SRA3+)
  SRA3: Object.freeze([320, 450]), SRA3PLUS: Object.freeze([330, 483]) })
// CUSTOM: a sheet of any size the shop gives (a press's long sheet) — width × length typed, in these ranges (= backend)
export const CUSTOM_PAPER = 'CUSTOM'
export const PAPER_NAMES = Object.freeze([...Object.keys(PAPERS), CUSTOM_PAPER])
export const CUSTOM_SHEET_RANGES = Object.freeze({ rollWidthMm: [100, 1600, 1], maxLengthMm: [100, 5000, 1] })
export const PAPER_LABELS = Object.freeze({ SRA3: 'SRA3', SRA3PLUS: '13 × 19 นิ้ว (SRA3+)', CUSTOM: 'กำหนดขนาดเอง' })
export const paperMm = (paper, orientation) => { if (!PAPERS[paper]) return [NaN, NaN]; const [w, h] = PAPERS[paper]; return orientation === 'LANDSCAPE' ? [h, w] : [w, h] }
export const ROLL_EDGE_MM = 5 // the edge a roll file always had (v2)
// the shop's cutter software (= backend CUTTERS / CUTTER_PRESETS): a preset only FILLS the fields in the form
// DIGITAL_PRESS: a sheet press (e.g. Konica Minolta AccurioPress C84hc) + a separate cutter — the cut path in its OWN file
export const CUTTERS = Object.freeze(['GENERIC', 'ROLAND', 'MIMAKI', 'SUMMA', 'GRAPHTEC', 'FLEXI', 'DIGITAL_PRESS'])
export const CUTTER_PRESETS = Object.freeze({
  GENERIC: Object.freeze({ cutLine: 'NONE', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false }),
  ROLAND: Object.freeze({ cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false }),
  MIMAKI: Object.freeze({ cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: true, separateCutFile: false }),
  SUMMA: Object.freeze({ cutLine: 'SPOT', spotName: 'Kiss-cut', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false }),
  GRAPHTEC: Object.freeze({ cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false }),
  FLEXI: Object.freeze({ cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false }),
  DIGITAL_PRESS: Object.freeze({ cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: true }),
})
export const CUTTER_LABELS = Object.freeze({ GENERIC: 'ทั่วไป (ร้านทำเส้นตัดเอง)', ROLAND: 'Roland (VersaWorks)', MIMAKI: 'Mimaki (RasterLink)',
  SUMMA: 'Summa (GoSign)', GRAPHTEC: 'Graphtec (Cutting Master)', FLEXI: 'SAi Flexi / Onyx',
  DIGITAL_PRESS: 'เครื่องพิมพ์ดิจิทัล (เช่น Konica Minolta AccurioPress) + เครื่องตัดแยก' })
export const PROFILE_RANGES = Object.freeze({
  rollWidthMm: [300, 1600, 1], maxLengthMm: [200, 5000, 1], marginMm: [0, 20, 0.5], paddingMm: [0, 10, 0.5], bleedMm: [0, 5, 0.5],
  cornerRadiusMm: [0, 10, 0.5], lineWidthPt: [0.1, 2, 0.05], borderMm: [0, 3, 0.25], frameBorderMm: [0, 3, 0.05], frameRadiusMm: [0, 20, 0.5],
  pricePerSqm: [0, 100000, 0.01], edgeMm: [3, 20, 0.5],
})
const DEFAULT_PROFILE = Object.freeze({ id: 'roll-120', name: 'ม้วน 120 ซม.', rollWidthMm: 1200, maxLengthMm: 1000,
  marginMm: 3, paddingMm: 2, bleedMm: 0, corner: 'ROUND', cornerRadiusMm: 3,
  borderMm: 1, borderHex: '#000000', cutPosition: 'OUTER',
  cutLine: 'NONE', spotName: 'CutContour', lineStyle: 'SOLID', lineWidthPt: 0.25,
  frame: true, frameBorderMm: 0.25, frameHex: '#b0b8c4', frameRadiusMm: 5, frameCut: false,
  registrationMarks: false, pricePerSqm: null,
  media: 'ROLL', paper: 'A4', orientation: 'PORTRAIT', edgeMm: ROLL_EDGE_MM,
  cutter: 'GENERIC', flatten: true, pagePerFile: false, separateCutFile: false })
// the office printer (VC-ADR-076): the same sticker layout as the shop's roll, on A4, with the edge office printers leave
const OFFICE_PROFILE = Object.freeze({ ...DEFAULT_PROFILE, id: 'office-a4', name: 'พิมพ์เอง A4', media: 'SHEET', paper: 'A4', orientation: 'PORTRAIT',
  rollWidthMm: 210, maxLengthMm: 297, edgeMm: 8 })
// owner 2026-12-02 (design A): the Police Region 6 badge at the top left of every sticker (HEADER, default) or none
export const LOGO_PLACEMENTS = Object.freeze(['HEADER', 'NONE'])
export const STICKER_PRINT_DEFAULTS = Object.freeze({ sizes: Object.freeze([5, 8, 10]), profiles: Object.freeze([DEFAULT_PROFILE, OFFICE_PROFILE]), defaultProfileId: DEFAULT_PROFILE.id, logo: 'HEADER' })
export const PROFILE_KEYS = Object.freeze(Object.keys(DEFAULT_PROFILE))

const ID = /^[a-z0-9][a-z0-9-]{0,23}$/
const SPOT = /^[A-Za-z][A-Za-z0-9_ -]{0,31}$/
const HEX = /^#[0-9a-f]{6}$/i
const onStep = (n, step) => Math.abs(Math.round(n / step) * step - n) < 1e-9
export const inRange = (key, n) => {
  const [lo, hi, step] = PROFILE_RANGES[key]
  return typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi && onStep(n, step)
}
const text = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max && !/^[=+@-]/.test(v.trim())
const NUMBER_FIELDS = ['marginMm', 'paddingMm', 'bleedMm', 'cornerRadiusMm', 'lineWidthPt', 'borderMm', 'frameBorderMm', 'frameRadiusMm']

// field-level checks for the form (the server checks again)
export function profileProblems(p) {
  const bad = []
  if (!p || typeof p !== 'object') return ['profile']
  if (!ID.test(String(p.id || ''))) bad.push('id')
  if (!text(p.name, 40)) bad.push('name')
  const sheet = p.media === 'SHEET'
  if (!MEDIA.includes(p.media)) bad.push('media')
  if (sheet && !PAPER_NAMES.includes(p.paper)) bad.push('paper')
  const custom = sheet && p.paper === CUSTOM_PAPER
  if (custom) for (const k of ['rollWidthMm', 'maxLengthMm']) { const [lo, hi, step] = CUSTOM_SHEET_RANGES[k]; if (!(typeof p[k] === 'number' && p[k] >= lo && p[k] <= hi && onStep(p[k], step))) bad.push(k) }
  if (!ORIENTATIONS.includes(p.orientation)) bad.push('orientation')
  // a sheet's width × length is its paper's (set by the server), a roll's is checked
  if (!sheet) for (const k of ['rollWidthMm', 'maxLengthMm']) if (!inRange(k, p[k])) bad.push(k)
  for (const k of [...NUMBER_FIELDS, 'edgeMm']) if (!inRange(k, p[k])) bad.push(k)
  if (p.pricePerSqm !== null && !inRange('pricePerSqm', p.pricePerSqm)) bad.push('pricePerSqm')
  if (!CORNERS.includes(p.corner) || (p.corner === 'SQUARE' && p.cornerRadiusMm !== 0)) bad.push('corner')
  if (!CUT_LINES.includes(p.cutLine)) bad.push('cutLine')
  if (!SPOT.test(String(p.spotName || '').trim())) bad.push('spotName')
  if (!LINE_STYLES.includes(p.lineStyle)) bad.push('lineStyle')
  if (!CUT_POSITIONS.includes(p.cutPosition)) bad.push('cutPosition')
  for (const k of ['borderHex', 'frameHex']) if (!HEX.test(String(p[k] || ''))) bad.push(k)
  if (!CUTTERS.includes(p.cutter)) bad.push('cutter')
  for (const k of ['frame', 'frameCut', 'registrationMarks', 'flatten', 'pagePerFile', 'separateCutFile']) if (typeof p[k] !== 'boolean') bad.push(k)
  if (p.frameCut === true && p.frame === false) bad.push('frameCut')
  return bad
}
export const validSizes = (sizes) => Array.isArray(sizes) && sizes.length >= 1 && sizes.length <= SIZES_MAX && new Set(sizes).size === sizes.length
  && sizes.every((s) => Number.isSafeInteger(s) && s >= SIZE_RANGE[0] && s <= SIZE_RANGE[1])

// a v1 profile (gapMm; no border / frame / padding) → v2, printing as before; a v2 one (no media …) → a ROLL with the
// 5 mm edge (= backend upgradeProfile)
const V3_KEYS = ['media', 'paper', 'orientation', 'edgeMm'], OUTPUT_KEYS = ['cutter', 'flatten', 'pagePerFile', 'separateCutFile']
export function upgradeProfile(p) {
  if (!p || typeof p !== 'object') return p
  let out = p
  if (Object.prototype.hasOwnProperty.call(out, 'gapMm')) {
    const { gapMm, ...rest } = out
    out = { ...DEFAULT_PROFILE, ...rest, marginMm: gapMm, paddingMm: 0, borderMm: 0, frame: false, frameCut: false }
  }
  if (V3_KEYS.every((k) => !Object.prototype.hasOwnProperty.call(out, k))) out = { ...out, media: 'ROLL', paper: 'A4', orientation: 'PORTRAIT', edgeMm: ROLL_EDGE_MM }
  if (OUTPUT_KEYS.every((k) => !Object.prototype.hasOwnProperty.call(out, k))) out = { ...out, cutter: 'GENERIC', flatten: true, pagePerFile: false, separateCutFile: false }
  return out
}
// a sheet profile's width × length = its paper (the server sets them the same way on save)
export const withPaperSize = (p) => {
  if (p.media !== 'SHEET' || !PAPERS[p.paper]) return p
  const [w, h] = paperMm(p.paper, p.orientation)
  return { ...p, rollWidthMm: w, maxLengthMm: h }
}
// server value → the setting; anything else (older backend) → the defaults (the print page still works)
export function toStickerPrint(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return STICKER_PRINT_DEFAULTS
  const profiles = Array.isArray(value.profiles) ? value.profiles.map((p) => upgradeProfile(p)).map((p) => (p && typeof p === 'object' ? withPaperSize(p) : p)).filter((p) => !profileProblems(p).length) : []
  if (!validSizes(value.sizes) || !profiles.length) return STICKER_PRINT_DEFAULTS
  const pick = (p) => Object.freeze(Object.fromEntries(PROFILE_KEYS.map((k) => [k, k.endsWith('Hex') ? p[k].toLowerCase() : p[k]])))
  return Object.freeze({
    sizes: Object.freeze([...value.sizes].sort((a, b) => a - b)),
    profiles: Object.freeze(profiles.map(pick)),
    defaultProfileId: profiles.some((p) => p.id === value.defaultProfileId) ? value.defaultProfileId : profiles[0].id,
    logo: LOGO_PLACEMENTS.includes(value.logo) ? value.logo : 'HEADER', // an older backend has no logo field → HEADER
  })
}
// the value system.config.update takes
export const stickerPrintPayload = (s) => ({
  sizes: [...s.sizes], defaultProfileId: s.defaultProfileId, logo: LOGO_PLACEMENTS.includes(s.logo) ? s.logo : 'HEADER',
  profiles: s.profiles.map((p) => Object.fromEntries(PROFILE_KEYS.map((k) => [k, withPaperSize(p)[k]]))),
})
// a cutter preset applied to a profile: its fields, and which preset it came from
export const applyCutter = (p, cutter) => ({ ...p, ...(CUTTER_PRESETS[cutter] || {}), cutter: CUTTERS.includes(cutter) ? cutter : p.cutter })
export const newProfileId = (taken) => { let n = taken.length + 1; while (taken.includes(`shop-${n}`)) n++; return `shop-${n}` }
