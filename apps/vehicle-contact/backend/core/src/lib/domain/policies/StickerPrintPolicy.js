// VC-ADR-070 (owner 2026-12-01: the print shop prints on a 120 cm roll and die-cuts by a magenta line; "เรื่องเหล่านี้ คุณและ
// ทีมงานควรออกแบบ ให้ systemadmin ตั้งค่าได้"): how stickers are laid out for a print shop is a SETTING, not code.
// vc_settings key 'sticker_print' (JSON), set by a system admin, audited:
//   sizes            the sticker sizes offered (cm = the CUT size, whole numbers 4–15, 1–4 of them; every ACTIVE person type's
//                    size must be one)
//   profiles         1–10 print-shop profiles (one per shop / material)
//   defaultProfileId the profile the print page opens with
//   logo             (owner 2026-12-02, design A approved) HEADER = the Police Region 6 badge at the top left of every sticker,
//                    beside the plate (default) | NONE. Optional on input: a stored row or an older web app without it → HEADER.
// Profile v2 (owner 2026-12-01, the shop's sample: "สติกเกอร์ต้องมีขอบสีดำหนาประมาณ 1 มม. ... แต่ละดวงจะอยู่ในเส้นกรอบ (frame)
// ... margin (3 มม.), padding (2 มม.)", brief approved "อนุมัติตามที่เสนอ"):
//   roll       rollWidthMm, maxLengthMm (length per file)
//   sticker    corner SQUARE | ROUND + cornerRadiusMm (of the artwork); borderMm = a printed border OUTSIDE the artwork in
//              borderHex (0 = none) — the shop die-cuts along it (owner: "เส้นที่จะไดคัท คือ เส้นขอบสีดำยื่นเกินออกมาประมาณ 1 มม.";
//              the pink line in the shop's sample is only Illustrator's path view); bleedMm (colour past the artwork, only
//              without a border)
//   cut line   optional: cutLine NONE (default: the shop traces the black border) | MAGENTA | SPOT (+ spotName, e.g.
//              CutContour); lineStyle SOLID | DASHED; lineWidthPt; cutPosition OUTER | CENTER of the black border
//   frame      a CSS-like box round each sticker (owner: "เฟรมก็มี border size border color padding margin border radius"):
//              frame on/off; frameBorderMm (counts in the box), frameHex, frameRadiusMm; paddingMm (frame's inner edge → the
//              sticker's black border); marginMm (frame → frame); frameCut (the cutter also follows the frame)
//   other      registrationMarks; pricePerSqm (optional)
// Profile v3 (VC-ADR-076, owner 2026-12-02 "ไม่ว่าจะพิมพ์ที่ไหน ควรออกมาเหมือนกัน", "บางร้าน ... มีขนาด A0-A4", brief approved
// "อนุมัติทั้งหมด"): ONE layout for every medium — the shop's roll, the shop's sheets and the office printer:
//   media      ROLL (rollWidthMm × up to maxLengthMm per file) | SHEET (a paper A0–A5, PORTRAIT | LANDSCAPE: every page the
//              paper size; rollWidthMm / maxLengthMm are then the paper's width / height, set here — not typed)
//   edgeMm     the clear edge round each file / page (the cutter's margin, or what an office printer cannot print)
// A v2 profile (no media) reads as ROLL with the edge it always had (5 mm) — it prints exactly as before.
// Pure: no store, no clock. A stored v1 row (gapMm, no border / frame) is upgraded on read; an unreadable one reads as the defaults.
export const STICKER_PRINT_KEY = 'sticker_print';
export const SIZE_RANGE = Object.freeze([4, 15]); // cm; 4 cm still leaves the QR ≈ 2 cm (scannable)
export const SIZES_MAX = 4, PROFILES_MAX = 10;
// NONE = no cut path in the file: the shop cuts along the printed black border (owner 2026-12-01: "เส้นที่จะไดคัท คือ เส้นขอบสีดำ")
export const CUT_LINES = Object.freeze(['NONE', 'MAGENTA', 'SPOT']);
export const LINE_STYLES = Object.freeze(['SOLID', 'DASHED']);
export const CORNERS = Object.freeze(['SQUARE', 'ROUND']);
// where an (optional) cut path runs on the black border, which lies OUTSIDE the artwork
export const CUT_POSITIONS = Object.freeze(['OUTER', 'CENTER']);
export const LOGO_PLACEMENTS = Object.freeze(['HEADER', 'NONE']);
export const MEDIA = Object.freeze(['ROLL', 'SHEET']);
export const ORIENTATIONS = Object.freeze(['PORTRAIT', 'LANDSCAPE']);
// ISO 216 paper sizes, mm (portrait: width × height)
export const PAPERS = Object.freeze({A0: Object.freeze([841, 1189]), A1: Object.freeze([594, 841]), A2: Object.freeze([420, 594]),
  A3: Object.freeze([297, 420]), A4: Object.freeze([210, 297]), A5: Object.freeze([148, 210]),
  // digital presses (e.g. Konica Minolta AccurioPress, owner 2026-12-02): SRA3 and 13 × 19 in (SRA3+)
  SRA3: Object.freeze([320, 450]), SRA3PLUS: Object.freeze([330, 483])});
// CUSTOM: a sheet of any size the shop gives (a press's long sheet, e.g. 330 × 1300 mm) — width × length typed, in these ranges
export const CUSTOM_PAPER = 'CUSTOM';
export const PAPER_NAMES = Object.freeze([...Object.keys(PAPERS), CUSTOM_PAPER]);
export const CUSTOM_SHEET_RANGES = Object.freeze({rollWidthMm: [100, 1600, 1], maxLengthMm: [100, 5000, 1]});
export const paperMm = (paper, orientation) => { if (!PAPERS[paper]) return [NaN, NaN]; const [w, h] = PAPERS[paper]; return orientation === 'LANDSCAPE' ? [h, w] : [w, h]; };
export const ROLL_EDGE_MM = 5; // the edge a roll file always had (v2)
// VC-ADR-076 (owner 2026-12-02 "เตรียมไว้ดีกว่า จะได้ไม่ต้อง build บ่อยๆ"): the shop's cutter software. A preset only FILLS the
// fields below in the form (the admin can still change each one); the profile keeps which one it came from. Names checked in
// the makers' manuals (Roland VersaWorks: "CutContour", case-sensitive; Mimaki RasterLink: prefix "CutContour", one page per
// print & cut job; Summa GoSign: "Thru-cut" / "Kiss-cut"; Onyx / Flexi / Graphtec RIPs: "CutContour" by default) — confirm
// with each shop's test print. Registration marks: off (the cutter software adds its own). flatten: the face + picture as ONE
// opaque image (no transparency in the PDF — some RIPs refuse it).
// DIGITAL_PRESS: a sheet press (e.g. Konica Minolta AccurioPress C84hc) + a separate cutter — the cut path goes in its OWN file
// (separateCutFile), so the press never prints the cut colour (its alternate is 100 % magenta).
export const CUTTERS = Object.freeze(['GENERIC', 'ROLAND', 'MIMAKI', 'SUMMA', 'GRAPHTEC', 'FLEXI', 'DIGITAL_PRESS']);
export const CUTTER_PRESETS = Object.freeze({
  GENERIC: Object.freeze({cutLine: 'NONE', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false}),
  ROLAND: Object.freeze({cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false}),
  MIMAKI: Object.freeze({cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: true, separateCutFile: false}),
  SUMMA: Object.freeze({cutLine: 'SPOT', spotName: 'Kiss-cut', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false}),
  GRAPHTEC: Object.freeze({cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false}),
  FLEXI: Object.freeze({cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: false}),
  DIGITAL_PRESS: Object.freeze({cutLine: 'SPOT', spotName: 'CutContour', registrationMarks: false, flatten: true, pagePerFile: false, separateCutFile: true})
});
// [min, max, step] — mm unless named otherwise
export const PROFILE_RANGES = Object.freeze({
  rollWidthMm: [300, 1600, 1], maxLengthMm: [200, 5000, 1], marginMm: [0, 20, 0.5], paddingMm: [0, 10, 0.5], bleedMm: [0, 5, 0.5],
  cornerRadiusMm: [0, 10, 0.5], lineWidthPt: [0.1, 2, 0.05], borderMm: [0, 3, 0.25], frameBorderMm: [0, 3, 0.05], frameRadiusMm: [0, 20, 0.5],
  pricePerSqm: [0, 100000, 0.01], edgeMm: [3, 20, 0.5]
});
const DEFAULT_PROFILE = Object.freeze({id: 'roll-120', name: 'ม้วน 120 ซม.', rollWidthMm: 1200, maxLengthMm: 1000,
  marginMm: 3, paddingMm: 2, bleedMm: 0, corner: 'ROUND', cornerRadiusMm: 3,
  borderMm: 1, borderHex: '#000000', cutPosition: 'OUTER',
  cutLine: 'NONE', spotName: 'CutContour', lineStyle: 'SOLID', lineWidthPt: 0.25,
  frame: true, frameBorderMm: 0.25, frameHex: '#b0b8c4', frameRadiusMm: 5, frameCut: false,
  registrationMarks: false, pricePerSqm: null,
  media: 'ROLL', paper: 'A4', orientation: 'PORTRAIT', edgeMm: ROLL_EDGE_MM,
  cutter: 'GENERIC', flatten: true, pagePerFile: false, separateCutFile: false});
// the office printer (VC-ADR-076): the same sticker layout as the shop's roll, on A4, with the edge office printers leave
const OFFICE_PROFILE = Object.freeze({...DEFAULT_PROFILE, id: 'office-a4', name: 'พิมพ์เอง A4', media: 'SHEET', paper: 'A4', orientation: 'PORTRAIT',
  rollWidthMm: 210, maxLengthMm: 297, edgeMm: 8});
export const STICKER_PRINT_DEFAULTS = Object.freeze({sizes: Object.freeze([5, 8, 10]), profiles: Object.freeze([DEFAULT_PROFILE, OFFICE_PROFILE]), defaultProfileId: DEFAULT_PROFILE.id, logo: 'HEADER'});
export const PROFILE_KEYS = Object.freeze(Object.keys(DEFAULT_PROFILE));

const ID = /^[a-z0-9][a-z0-9-]{0,23}$/;
const SPOT = /^[A-Za-z][A-Za-z0-9_ -]{0,31}$/;
const HEX = /^#[0-9a-f]{6}$/;
const bad = () => { throw new Error('INVALID_SETTING_VALUE'); };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (o, keys) => { if (!isObj(o) || Object.keys(o).length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(o, k))) bad(); };
const onStep = (n, step) => Math.abs(Math.round(n / step) * step - n) < 1e-9;
const num = (v, [lo, hi, step]) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi && onStep(v, step) ? v : bad());
const oneOf = (v, list) => (list.includes(v) ? v : bad());
const bool = v => (typeof v === 'boolean' ? v : bad());
const hex = v => (typeof v === 'string' && HEX.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : bad());
const text = (v, max) => { const s = typeof v === 'string' ? v.trim() : ''; return s && s.length <= max && !/^[=+@-]/.test(s) ? s : bad(); };

function parseProfile(input) {
  // a v2 profile (an older web app) → v3; a v1 one (gapMm) is only upgraded from a STORED row (readStickerPrint), never as input
  const p = isObj(input) && Object.prototype.hasOwnProperty.call(input, 'gapMm') ? input : upgradeProfile(input);
  exactKeys(p, PROFILE_KEYS);
  const r = PROFILE_RANGES;
  const media = oneOf(p.media, MEDIA), paper = oneOf(p.paper, PAPER_NAMES), orientation = oneOf(p.orientation, ORIENTATIONS);
  const custom = media === 'SHEET' && paper === CUSTOM_PAPER;
  const [sheetW, sheetH] = custom ? [num(p.rollWidthMm, CUSTOM_SHEET_RANGES.rollWidthMm), num(p.maxLengthMm, CUSTOM_SHEET_RANGES.maxLengthMm)] : paperMm(paper, orientation);
  const out = {
    id: typeof p.id === 'string' && ID.test(p.id) ? p.id : bad(), name: text(p.name, 40),
    // a sheet's width / length ARE the paper's (whatever was sent; CUSTOM: typed, CUSTOM_SHEET_RANGES); a roll's are typed and checked
    rollWidthMm: media === 'SHEET' ? sheetW : num(p.rollWidthMm, r.rollWidthMm), maxLengthMm: media === 'SHEET' ? sheetH : num(p.maxLengthMm, r.maxLengthMm),
    marginMm: num(p.marginMm, r.marginMm), paddingMm: num(p.paddingMm, r.paddingMm), bleedMm: num(p.bleedMm, r.bleedMm),
    corner: oneOf(p.corner, CORNERS), cornerRadiusMm: num(p.cornerRadiusMm, r.cornerRadiusMm),
    borderMm: num(p.borderMm, r.borderMm), borderHex: hex(p.borderHex), cutPosition: oneOf(p.cutPosition, CUT_POSITIONS),
    cutLine: oneOf(p.cutLine, CUT_LINES), spotName: typeof p.spotName === 'string' && SPOT.test(p.spotName.trim()) ? p.spotName.trim() : bad(),
    lineStyle: oneOf(p.lineStyle, LINE_STYLES), lineWidthPt: num(p.lineWidthPt, r.lineWidthPt),
    frame: bool(p.frame), frameBorderMm: num(p.frameBorderMm, r.frameBorderMm), frameHex: hex(p.frameHex), frameRadiusMm: num(p.frameRadiusMm, r.frameRadiusMm),
    frameCut: bool(p.frameCut),
    registrationMarks: bool(p.registrationMarks),
    pricePerSqm: p.pricePerSqm === null ? null : num(p.pricePerSqm, r.pricePerSqm),
    media, paper, orientation, edgeMm: num(p.edgeMm, r.edgeMm),
    cutter: oneOf(p.cutter, CUTTERS), flatten: bool(p.flatten), pagePerFile: bool(p.pagePerFile), separateCutFile: bool(p.separateCutFile)
  };
  if (out.corner === 'SQUARE' && out.cornerRadiusMm !== 0) bad(); // a square corner has no radius
  if (out.frameCut && !out.frame) bad(); // the cutter cannot follow a frame that is not there
  return Object.freeze(out);
}

// admin input / stored JSON → the setting (strict: exactly these keys). usedSizes = the sizes ACTIVE person types use.
export function parseStickerPrint(value, usedSizes = []) {
  let v = value;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { bad(); } }
  if (isObj(v) && !Object.prototype.hasOwnProperty.call(v, 'logo')) v = {...v, logo: 'HEADER'}; // a row / web app before the logo
  exactKeys(v, ['sizes', 'profiles', 'defaultProfileId', 'logo']);
  const logo = oneOf(v.logo, LOGO_PLACEMENTS);
  const [lo, hi] = SIZE_RANGE;
  if (!Array.isArray(v.sizes) || !v.sizes.length || v.sizes.length > SIZES_MAX
    || v.sizes.some(s => !Number.isSafeInteger(s) || s < lo || s > hi) || new Set(v.sizes).size !== v.sizes.length) bad();
  if (usedSizes.some(s => !v.sizes.includes(s))) bad(); // a size a person type uses cannot be removed
  if (!Array.isArray(v.profiles) || !v.profiles.length || v.profiles.length > PROFILES_MAX) bad();
  const profiles = v.profiles.map(parseProfile);
  if (new Set(profiles.map(p => p.id)).size !== profiles.length) bad();
  if (!profiles.some(p => p.id === v.defaultProfileId)) bad();
  return Object.freeze({sizes: Object.freeze([...v.sizes].sort((a, b) => a - b)), profiles: Object.freeze(profiles), defaultProfileId: v.defaultProfileId, logo});
}
// a v1 profile (gapMm; no border, frame or padding) → v2: the same cut spacing, no border, no frame — prints as before;
// a v2 profile (no media) → v3: a ROLL with the 5 mm edge it always had — prints exactly as before
const V3_KEYS = ['media', 'paper', 'orientation', 'edgeMm'], OUTPUT_KEYS = ['cutter', 'flatten', 'pagePerFile', 'separateCutFile'];
export function upgradeProfile(p) {
  if (!isObj(p)) return p;
  let out = p;
  if (Object.prototype.hasOwnProperty.call(out, 'gapMm')) {
    const {gapMm, ...rest} = out;
    out = {...DEFAULT_PROFILE, ...rest, marginMm: gapMm, paddingMm: 0, borderMm: 0, frame: false, frameCut: false};
  }
  if (V3_KEYS.every(k => !Object.prototype.hasOwnProperty.call(out, k))) out = {...out, media: 'ROLL', paper: 'A4', orientation: 'PORTRAIT', edgeMm: ROLL_EDGE_MM};
  // a v3 profile from before the cutter keys (BE 0.9.108 / FE 0.9.55) → GENERIC, one opaque image per face, one file
  if (OUTPUT_KEYS.every(k => !Object.prototype.hasOwnProperty.call(out, k))) out = {...out, cutter: 'GENERIC', flatten: true, pagePerFile: false, separateCutFile: false};
  return out;
}
// stored row → the setting; a v1 row is upgraded; missing or unreadable → the defaults
export function readStickerPrint(row) {
  try {
    if (!row || !row.value) return STICKER_PRINT_DEFAULTS;
    const v = JSON.parse(row.value);
    return parseStickerPrint(isObj(v) && Array.isArray(v.profiles) ? {...v, profiles: v.profiles.map(upgradeProfile)} : v);
  } catch { return STICKER_PRINT_DEFAULTS; }
}
// one line for the audit row (no personal data in a print setting). only = the profile ids to list (the ones a save changed —
// the audit row keeps 400 characters, two default profiles alone would fill it); omitted = all
export const stickerPrintSummary = (s, only = null) => `sizes=${s.sizes.join('/')};default=${s.defaultProfileId};logo=${(s.logo || 'HEADER').toLowerCase()};` + s.profiles.filter(p => !only || only.has(p.id)).map(p =>
  `${p.id}:${p.media === 'SHEET' ? `${p.paper}${p.orientation === 'LANDSCAPE' && p.paper !== CUSTOM_PAPER ? '-land' : ''}` : 'roll'} ${p.rollWidthMm}x${p.maxLengthMm},edge=${p.edgeMm},margin=${p.marginMm},pad=${p.paddingMm},${p.corner === 'ROUND' ? 'r=' + p.cornerRadiusMm : 'square'},`
  + `border=${p.borderMm}${p.borderMm ? p.borderHex : ''},`
  + (p.cutLine === 'NONE' ? 'cutpath=none' : `cut=${p.cutPosition.toLowerCase()},${p.cutLine === 'SPOT' ? 'spot=' + p.spotName : 'magenta'},${p.lineStyle.toLowerCase()} ${p.lineWidthPt}pt`)
  + `${p.frame ? `,frame=${p.frameBorderMm}/r${p.frameRadiusMm}` + (p.frameCut ? '+cut' : '') : ''}${p.bleedMm ? ',bleed=' + p.bleedMm : ''}${p.registrationMarks ? ',marks' : ''},${p.cutter.toLowerCase()}${p.flatten ? ',flat' : ''}${p.pagePerFile ? ',1page' : ''}${p.separateCutFile ? ',cutfile' : ''}`).join(';');
// the ids of the profiles a save adds, removes or changes
export const changedProfileIds = (before, next) => { const b = new Map(before.profiles.map(p => [p.id, JSON.stringify(p)])), n = new Map(next.profiles.map(p => [p.id, JSON.stringify(p)]));
  return new Set([...b.keys(), ...n.keys()].filter(id => b.get(id) !== n.get(id))); };
