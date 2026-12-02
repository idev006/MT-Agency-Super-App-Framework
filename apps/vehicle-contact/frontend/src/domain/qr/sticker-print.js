// VC-ADR-070 (owner 2026-12-01 "เรื่องเหล่านี้ ... ให้ systemadmin ตั้งค่าได้"): the print-shop profiles + the sticker sizes
// offered. The server owns the rule (backend StickerPrintPolicy.js) and checks every save; this mirrors its ranges and
// defaults for the settings form and the print page (tests/sticker-print.test.js fails on drift). Profile v2: printed border,
// frame, padding, margin, cut position (the shop's sample, owner "อนุมัติตามที่เสนอ").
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
export const PROFILE_RANGES = Object.freeze({
  rollWidthMm: [300, 1600, 1], maxLengthMm: [200, 5000, 1], marginMm: [0, 20, 0.5], paddingMm: [0, 10, 0.5], bleedMm: [0, 5, 0.5],
  cornerRadiusMm: [0, 10, 0.5], lineWidthPt: [0.1, 2, 0.05], borderMm: [0, 3, 0.25], frameBorderMm: [0, 3, 0.05], frameRadiusMm: [0, 20, 0.5],
  pricePerSqm: [0, 100000, 0.01],
})
const DEFAULT_PROFILE = Object.freeze({ id: 'roll-120', name: 'ม้วน 120 ซม.', rollWidthMm: 1200, maxLengthMm: 1000,
  marginMm: 3, paddingMm: 2, bleedMm: 0, corner: 'ROUND', cornerRadiusMm: 3,
  borderMm: 1, borderHex: '#000000', cutPosition: 'OUTER',
  cutLine: 'NONE', spotName: 'CutContour', lineStyle: 'SOLID', lineWidthPt: 0.25,
  frame: true, frameBorderMm: 0.25, frameHex: '#b0b8c4', frameRadiusMm: 5, frameCut: false,
  registrationMarks: false, pricePerSqm: null })
// owner 2026-12-02 (design A): the Police Region 6 badge at the top left of every sticker (HEADER, default) or none
export const LOGO_PLACEMENTS = Object.freeze(['HEADER', 'NONE'])
export const STICKER_PRINT_DEFAULTS = Object.freeze({ sizes: Object.freeze([5, 8, 10]), profiles: Object.freeze([DEFAULT_PROFILE]), defaultProfileId: DEFAULT_PROFILE.id, logo: 'HEADER' })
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
const NUMBER_FIELDS = ['rollWidthMm', 'maxLengthMm', 'marginMm', 'paddingMm', 'bleedMm', 'cornerRadiusMm', 'lineWidthPt', 'borderMm', 'frameBorderMm', 'frameRadiusMm']

// field-level checks for the form (the server checks again)
export function profileProblems(p) {
  const bad = []
  if (!p || typeof p !== 'object') return ['profile']
  if (!ID.test(String(p.id || ''))) bad.push('id')
  if (!text(p.name, 40)) bad.push('name')
  for (const k of NUMBER_FIELDS) if (!inRange(k, p[k])) bad.push(k)
  if (p.pricePerSqm !== null && !inRange('pricePerSqm', p.pricePerSqm)) bad.push('pricePerSqm')
  if (!CORNERS.includes(p.corner) || (p.corner === 'SQUARE' && p.cornerRadiusMm !== 0)) bad.push('corner')
  if (!CUT_LINES.includes(p.cutLine)) bad.push('cutLine')
  if (!SPOT.test(String(p.spotName || '').trim())) bad.push('spotName')
  if (!LINE_STYLES.includes(p.lineStyle)) bad.push('lineStyle')
  if (!CUT_POSITIONS.includes(p.cutPosition)) bad.push('cutPosition')
  for (const k of ['borderHex', 'frameHex']) if (!HEX.test(String(p[k] || ''))) bad.push(k)
  for (const k of ['frame', 'frameCut', 'registrationMarks']) if (typeof p[k] !== 'boolean') bad.push(k)
  if (p.frameCut === true && p.frame === false) bad.push('frameCut')
  return bad
}
export const validSizes = (sizes) => Array.isArray(sizes) && sizes.length >= 1 && sizes.length <= SIZES_MAX && new Set(sizes).size === sizes.length
  && sizes.every((s) => Number.isSafeInteger(s) && s >= SIZE_RANGE[0] && s <= SIZE_RANGE[1])

// a v1 profile (gapMm; no border / frame / padding) → v2, printing as before (= backend upgradeProfile)
export function upgradeProfile(p) {
  if (!p || typeof p !== 'object' || !Object.prototype.hasOwnProperty.call(p, 'gapMm')) return p
  const { gapMm, ...rest } = p
  return { ...DEFAULT_PROFILE, ...rest, marginMm: gapMm, paddingMm: 0, borderMm: 0, frame: false, frameCut: false }
}
// server value → the setting; anything else (older backend) → the defaults (the print page still works)
export function toStickerPrint(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return STICKER_PRINT_DEFAULTS
  const profiles = Array.isArray(value.profiles) ? value.profiles.map(upgradeProfile).filter((p) => !profileProblems(p).length) : []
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
  profiles: s.profiles.map((p) => Object.fromEntries(PROFILE_KEYS.map((k) => [k, p[k]]))),
})
export const newProfileId = (taken) => { let n = taken.length + 1; while (taken.includes(`shop-${n}`)) n++; return `shop-${n}` }
