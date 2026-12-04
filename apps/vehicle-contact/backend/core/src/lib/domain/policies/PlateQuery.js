// Vehicle search by what the officer remembers (owner 2026-12-04 "Approve as proposed", BRIEF_SMART_VEHICLE_SEARCH_20261204):
// "กท", "1234", "กท 1234", "1กท 1234", "กท 1234 กรุงเทพ", "1234 โคราช", Thai digits, dots and dashes. ONE parser for the core
// and the web app (pure, no imports; the province list is passed in, so the web app gives its own copy of the same list).
//   platePartsOf(plateNormalized) → {plate_series, plate_letters, plate_number} — the fields a partial search filters on
//   parsePlateQuery(text, provinces) → {series, letters, number, province, provinceText, provinceChoices, valid, reason}
export const MIN_NUMBER_DIGITS = 3; // a number alone must have 3+ digits ("12" alone matches too many vehicles)

const THAI_DIGITS = /[๐-๙]/g;
const LETTERS = /^(?:[ก-ฮ]{1,3}|[A-Z]{1,4})$/u; // Thai consonants only (a vowel or tone mark = a word, not a series)
const PARTS = /^(\d{0,2})([ก-ฮ]{1,3}|[A-Z]{1,4})(\d{1,8})$/u;

// NFKC, Thai digits → 0-9, upper case; dots, commas, slashes, underscores and dashes → space; one space between words
export function normalizeSearchText(value) {
  return String(value ?? '').normalize('NFKC').replace(THAI_DIGITS, d => String(d.charCodeAt(0) - 0x0E50))
    .toUpperCase().replace(/[​-‍]/g, '').replace(/[.,/_\-ฯ]/g, ' ').replace(/\s+/g, ' ').trim();
}

// the parts of a stored plate (plate_normalized has no spaces): "1กท1234" → series 1กท, letters กท, number 1234
export function platePartsOf(plateNormalized) {
  const m = PARTS.exec(String(plateNormalized || ''));
  return m ? {plate_series: m[1] + m[2], plate_letters: m[2], plate_number: m[3]} : {plate_series: '', plate_letters: '', plate_number: ''};
}

// names people use that are not the start of / inside the official name
const ALIASES = Object.freeze({'กทม': '10', 'บางกอก': '10', 'โคราช': '30', 'ปากน้ำ': '11', 'เมืองคอน': '80'});
const squash = s => normalizeSearchText(s).replace(/\s/g, '').replace(/^(?:จังหวัด|จ)(?=.)/, '');

// province text → {code} | {choices: [[code, label]…]} | {} (nothing matched). Exact name / alias first, then a unique
// start of a name, then a unique part of a name ("อยุธยา" → พระนครศรีอยุธยา).
export function resolveProvince(text, provinces) {
  const t = squash(text);
  if (!t) return {};
  const list = provinces.map(([code, label]) => [String(code), String(label), squash(label)]);
  const exact = list.find(p => p[2] === t || p[0] === t);
  if (exact) return {code: exact[0]};
  if (ALIASES[t] && list.some(p => p[0] === ALIASES[t])) return {code: ALIASES[t]};
  for (const hit of [list.filter(p => p[2].startsWith(t)), list.filter(p => t.length >= 3 && p[2].includes(t))]) {
    if (hit.length === 1) return {code: hit[0][0]};
    if (hit.length > 1) return {choices: hit.map(p => [p[0], p[1]])};
  }
  return {};
}

export function parsePlateQuery(text, provinces = []) {
  // a space wherever digits meet letters: "กท1234กรุงเทพ" → "กท 1234 กรุงเทพ", "1กท1234" → "1 กท 1234"
  const tokens = normalizeSearchText(text).replace(/(\d)(\D)/g, '$1 $2').replace(/(\D)(\d)/g, '$1 $2').split(' ').filter(Boolean);
  const out = {series: '', letters: '', number: '', province: '', provinceText: '', provinceChoices: [], valid: false, reason: ''};
  const used = new Set();
  const li = tokens.findIndex(t => LETTERS.test(t));
  const letterAt = li >= 0 && (li === 0 || /^\d{1,2}$/.test(tokens[li - 1]) && li === 1) ? li : -1;
  if (letterAt >= 0) {
    out.letters = tokens[letterAt]; used.add(letterAt);
    if (letterAt === 1) { out.series = tokens[0] + out.letters; used.add(0); }
  }
  const ni = tokens.findIndex((t, i) => !used.has(i) && /^\d+$/.test(t) && i > letterAt);
  if (ni >= 0 && tokens[ni].length <= 8) { out.number = tokens[ni]; used.add(ni); }
  out.provinceText = tokens.filter((_, i) => !used.has(i)).join(' ');
  if (out.provinceText) {
    const p = resolveProvince(out.provinceText, provinces);
    if (p.code) out.province = p.code; else if (p.choices) out.provinceChoices = p.choices;
  }
  if (!out.letters && out.number.length < MIN_NUMBER_DIGITS) out.reason = 'SEARCH_TOO_SHORT';
  else if (out.provinceText && !out.province) out.reason = out.provinceChoices.length ? 'PROVINCE_AMBIGUOUS' : 'PROVINCE_NOT_RECOGNIZED';
  out.valid = !out.reason;
  return out;
}
