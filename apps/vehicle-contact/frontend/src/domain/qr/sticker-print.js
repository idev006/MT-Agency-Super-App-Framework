// VC-ADR-070 (owner 2026-12-01 "เรื่องเหล่านี้ ... ให้ systemadmin ตั้งค่าได้"): the print-shop profiles + the sticker sizes
// offered. The server owns the rule (backend StickerPrintPolicy.js) and checks every save; this mirrors its ranges and
// defaults for the settings form and the print page (tests/sticker-print.test.js fails on drift).
export const STICKER_PRINT_KEY = 'sticker_print'
export const SIZE_RANGE = Object.freeze([4, 15])
export const SIZES_MAX = 4
export const PROFILES_MAX = 10
export const CUT_LINES = Object.freeze(['MAGENTA', 'SPOT'])
export const LINE_STYLES = Object.freeze(['SOLID', 'DASHED'])
export const CORNERS = Object.freeze(['SQUARE', 'ROUND'])
export const PROFILE_RANGES = Object.freeze({
  rollWidthMm: [300, 1600, 1], maxLengthMm: [200, 5000, 1], gapMm: [1, 20, 0.5], bleedMm: [0, 5, 0.5],
  cornerRadiusMm: [0, 10, 0.5], lineWidthPt: [0.1, 2, 0.05], pricePerSqm: [0, 100000, 0.01],
})
const DEFAULT_PROFILE = Object.freeze({ id: 'roll-120', name: 'ม้วน 120 ซม.', rollWidthMm: 1200, maxLengthMm: 1000, gapMm: 3, bleedMm: 2,
  corner: 'ROUND', cornerRadiusMm: 3, cutLine: 'MAGENTA', spotName: 'CutContour', lineStyle: 'SOLID', lineWidthPt: 0.25,
  registrationMarks: false, pricePerSqm: null })
export const STICKER_PRINT_DEFAULTS = Object.freeze({ sizes: Object.freeze([5, 8, 10]), profiles: Object.freeze([DEFAULT_PROFILE]), defaultProfileId: DEFAULT_PROFILE.id })
export const PROFILE_KEYS = Object.freeze(Object.keys(DEFAULT_PROFILE))

const ID = /^[a-z0-9][a-z0-9-]{0,23}$/
const SPOT = /^[A-Za-z][A-Za-z0-9_ -]{0,31}$/
const onStep = (n, step) => Math.abs(Math.round(n / step) * step - n) < 1e-9
export const inRange = (key, n) => {
  const [lo, hi, step] = PROFILE_RANGES[key]
  return typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi && onStep(n, step)
}
const text = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max && !/^[=+@-]/.test(v.trim())

// field-level checks for the form (the server checks again)
export function profileProblems(p) {
  const bad = []
  if (!p || typeof p !== 'object') return ['profile']
  if (!ID.test(String(p.id || ''))) bad.push('id')
  if (!text(p.name, 40)) bad.push('name')
  for (const k of ['rollWidthMm', 'maxLengthMm', 'gapMm', 'bleedMm', 'cornerRadiusMm', 'lineWidthPt']) if (!inRange(k, p[k])) bad.push(k)
  if (p.pricePerSqm !== null && !inRange('pricePerSqm', p.pricePerSqm)) bad.push('pricePerSqm')
  if (!CORNERS.includes(p.corner) || (p.corner === 'SQUARE' && p.cornerRadiusMm !== 0)) bad.push('corner')
  if (!CUT_LINES.includes(p.cutLine)) bad.push('cutLine')
  if (!SPOT.test(String(p.spotName || '').trim())) bad.push('spotName')
  if (!LINE_STYLES.includes(p.lineStyle)) bad.push('lineStyle')
  if (typeof p.registrationMarks !== 'boolean') bad.push('registrationMarks')
  return bad
}
export const validSizes = (sizes) => Array.isArray(sizes) && sizes.length >= 1 && sizes.length <= SIZES_MAX && new Set(sizes).size === sizes.length
  && sizes.every((s) => Number.isSafeInteger(s) && s >= SIZE_RANGE[0] && s <= SIZE_RANGE[1])

// server value → the setting; anything else (older backend) → the defaults (the print page still works)
export function toStickerPrint(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return STICKER_PRINT_DEFAULTS
  const profiles = Array.isArray(value.profiles) ? value.profiles.filter((p) => !profileProblems(p).length) : []
  if (!validSizes(value.sizes) || !profiles.length) return STICKER_PRINT_DEFAULTS
  const pick = (p) => Object.freeze(Object.fromEntries(PROFILE_KEYS.map((k) => [k, p[k]])))
  return Object.freeze({
    sizes: Object.freeze([...value.sizes].sort((a, b) => a - b)),
    profiles: Object.freeze(profiles.map(pick)),
    defaultProfileId: profiles.some((p) => p.id === value.defaultProfileId) ? value.defaultProfileId : profiles[0].id,
  })
}
// the value system.config.update takes
export const stickerPrintPayload = (s) => ({
  sizes: [...s.sizes], defaultProfileId: s.defaultProfileId,
  profiles: s.profiles.map((p) => Object.fromEntries(PROFILE_KEYS.map((k) => [k, p[k]]))),
})
export const newProfileId = (taken) => { let n = taken.length + 1; while (taken.includes(`shop-${n}`)) n++; return `shop-${n}` }
