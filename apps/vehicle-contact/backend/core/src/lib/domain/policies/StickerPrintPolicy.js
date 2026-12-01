// VC-ADR-070 (owner 2026-12-01: the print shop prints on a 120 cm roll and die-cuts by a magenta line; "เรื่องเหล่านี้ คุณและ
// ทีมงานควรออกแบบ ให้ systemadmin ตั้งค่าได้"): how stickers are laid out for a print shop is a SETTING, not code.
// vc_settings key 'sticker_print' (JSON), set by a system admin, audited:
//   sizes            the sticker sizes offered (cm, whole numbers 4–15, 1–4 of them; every ACTIVE person type's size must be one)
//   profiles         1–10 print-shop profiles (one per shop / material): roll width, length per file, gap, bleed, corners,
//                    cut line (plain 100% magenta, or a named spot colour such as CutContour), solid / dashed, line width,
//                    registration marks, price per m² (optional)
//   defaultProfileId the profile the print page opens with
// Pure: no store, no clock. An unreadable stored value reads as the defaults.
export const STICKER_PRINT_KEY = 'sticker_print';
export const SIZE_RANGE = Object.freeze([4, 15]); // cm; 4 cm still leaves the QR ≈ 2 cm (scannable)
export const SIZES_MAX = 4, PROFILES_MAX = 10;
export const CUT_LINES = Object.freeze(['MAGENTA', 'SPOT']);
export const LINE_STYLES = Object.freeze(['SOLID', 'DASHED']);
export const CORNERS = Object.freeze(['SQUARE', 'ROUND']);
// [min, max, step] — mm unless named otherwise
export const PROFILE_RANGES = Object.freeze({
  rollWidthMm: [300, 1600, 1], maxLengthMm: [200, 5000, 1], gapMm: [1, 20, 0.5], bleedMm: [0, 5, 0.5],
  cornerRadiusMm: [0, 10, 0.5], lineWidthPt: [0.1, 2, 0.05], pricePerSqm: [0, 100000, 0.01]
});
const ID = /^[a-z0-9][a-z0-9-]{0,23}$/;
const SPOT = /^[A-Za-z][A-Za-z0-9_ -]{0,31}$/;
const DEFAULT_PROFILE = Object.freeze({id: 'roll-120', name: 'ม้วน 120 ซม.', rollWidthMm: 1200, maxLengthMm: 1000, gapMm: 3, bleedMm: 2,
  corner: 'ROUND', cornerRadiusMm: 3, cutLine: 'MAGENTA', spotName: 'CutContour', lineStyle: 'SOLID', lineWidthPt: 0.25,
  registrationMarks: false, pricePerSqm: null});
export const STICKER_PRINT_DEFAULTS = Object.freeze({sizes: Object.freeze([5, 8, 10]), profiles: Object.freeze([DEFAULT_PROFILE]), defaultProfileId: DEFAULT_PROFILE.id});

const bad = () => { throw new Error('INVALID_SETTING_VALUE'); };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (o, keys) => { if (!isObj(o) || Object.keys(o).length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(o, k))) bad(); };
const onStep = (n, step) => Math.abs(Math.round(n / step) * step - n) < 1e-9;
const num = (v, [lo, hi, step]) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi && onStep(v, step) ? v : bad());
const oneOf = (v, list) => (list.includes(v) ? v : bad());
const text = (v, max) => { const s = typeof v === 'string' ? v.trim() : ''; return s && s.length <= max && !/^[=+@-]/.test(s) ? s : bad(); };

const PROFILE_KEYS = Object.keys(DEFAULT_PROFILE);
function parseProfile(p) {
  exactKeys(p, PROFILE_KEYS);
  const r = PROFILE_RANGES;
  const out = {
    id: typeof p.id === 'string' && ID.test(p.id) ? p.id : bad(), name: text(p.name, 40),
    rollWidthMm: num(p.rollWidthMm, r.rollWidthMm), maxLengthMm: num(p.maxLengthMm, r.maxLengthMm), gapMm: num(p.gapMm, r.gapMm),
    bleedMm: num(p.bleedMm, r.bleedMm), corner: oneOf(p.corner, CORNERS), cornerRadiusMm: num(p.cornerRadiusMm, r.cornerRadiusMm),
    cutLine: oneOf(p.cutLine, CUT_LINES), spotName: typeof p.spotName === 'string' && SPOT.test(p.spotName.trim()) ? p.spotName.trim() : bad(),
    lineStyle: oneOf(p.lineStyle, LINE_STYLES), lineWidthPt: num(p.lineWidthPt, r.lineWidthPt),
    registrationMarks: typeof p.registrationMarks === 'boolean' ? p.registrationMarks : bad(),
    pricePerSqm: p.pricePerSqm === null ? null : num(p.pricePerSqm, r.pricePerSqm)
  };
  if (out.corner === 'SQUARE' && out.cornerRadiusMm !== 0) bad(); // a square corner has no radius
  return Object.freeze(out);
}

// admin input / stored JSON → the setting (strict: exactly these keys). usedSizes = the sizes ACTIVE person types use.
export function parseStickerPrint(value, usedSizes = []) {
  let v = value;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { bad(); } }
  exactKeys(v, ['sizes', 'profiles', 'defaultProfileId']);
  const [lo, hi] = SIZE_RANGE;
  if (!Array.isArray(v.sizes) || !v.sizes.length || v.sizes.length > SIZES_MAX
    || v.sizes.some(s => !Number.isSafeInteger(s) || s < lo || s > hi) || new Set(v.sizes).size !== v.sizes.length) bad();
  if (usedSizes.some(s => !v.sizes.includes(s))) bad(); // a size a person type uses cannot be removed
  if (!Array.isArray(v.profiles) || !v.profiles.length || v.profiles.length > PROFILES_MAX) bad();
  const profiles = v.profiles.map(parseProfile);
  if (new Set(profiles.map(p => p.id)).size !== profiles.length) bad();
  if (!profiles.some(p => p.id === v.defaultProfileId)) bad();
  return Object.freeze({sizes: Object.freeze([...v.sizes].sort((a, b) => a - b)), profiles: Object.freeze(profiles), defaultProfileId: v.defaultProfileId});
}
// stored row → the setting; missing or unreadable → the defaults
export function readStickerPrint(row) { try { return row && row.value ? parseStickerPrint(row.value) : STICKER_PRINT_DEFAULTS; } catch { return STICKER_PRINT_DEFAULTS; } }
// one line for the audit row (no personal data in a print setting)
export const stickerPrintSummary = s => `sizes=${s.sizes.join('/')};default=${s.defaultProfileId};` + s.profiles.map(p =>
  `${p.id}:${p.rollWidthMm}x${p.maxLengthMm},gap=${p.gapMm},bleed=${p.bleedMm},${p.corner === 'ROUND' ? 'r=' + p.cornerRadiusMm : 'square'},`
  + `${p.cutLine === 'SPOT' ? 'spot=' + p.spotName : 'magenta'},${p.lineStyle.toLowerCase()} ${p.lineWidthPt}pt${p.registrationMarks ? ',marks' : ''}`).join(';');
