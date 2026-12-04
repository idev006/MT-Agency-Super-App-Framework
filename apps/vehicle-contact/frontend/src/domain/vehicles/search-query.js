// VC-ADR-087 PR 2: the web side of the smart vehicle search (owner 2026-12-04 "Approve as proposed",
// BRIEF_SMART_VEHICLE_SEARCH_20261204). The SAME parser as the core (one source, imported, not copied) with the web's
// province list (drift-tested against the core's seed in tests/vehicle-card-r3.test.js).
//   understandQuery(text, pickedProvince) → what the box understood + the criteria to send:
//     letters + number + province → {plate, province, query}: the exact plate lookup first (not counted as a partial
//                                   search), the partial search only when that finds nothing ("กท 1234" may be "1กท1234")
//     anything less                → {query}: the partial search (a list when several match)
import { MIN_NUMBER_DIGITS, parsePlateQuery } from '../../../../backend/core/src/lib/domain/policies/PlateQuery.js'
import { PROVINCES, provinceLabel } from '../reference/provinces.js'

const PROVINCE_LIST = Object.freeze(PROVINCES.map(({ code, label }) => [code, label]))

export const QUERY_ERROR_TEXT = Object.freeze({
  SEARCH_TOO_SHORT: `พิมพ์หมวดอักษร (เช่น กท) หรือเลขทะเบียนอย่างน้อย ${MIN_NUMBER_DIGITS} หลัก`,
  PROVINCE_AMBIGUOUS: 'ชื่อจังหวัดที่พิมพ์ตรงกับหลายจังหวัด แตะเลือกจังหวัดที่ใช่',
  PROVINCE_NOT_RECOGNIZED: 'ไม่รู้จักชื่อจังหวัดที่พิมพ์ ตรวจตัวสะกด หรือเลือกจังหวัดจากช่องจังหวัด',
  INVALID_QUERY: 'คำค้นยาวเกินไป พิมพ์เฉพาะทะเบียนและจังหวัด',
  // the core counts partial searches per user per hour (setting vehicle_search.partialPerHour); a full plate + province is not counted
  RATE_LIMITED: 'ค้นแบบพิมพ์ไม่ครบถี่เกินไปในชั่วโมงนี้ พิมพ์ทะเบียนเต็มพร้อมจังหวัดเพื่อค้นต่อได้ทันที หรือรอสักครู่',
})

export function understandQuery(text, pickedProvince = '') {
  const raw = String(text ?? '')
  if (raw.length > 80) return { valid: false, reason: 'INVALID_QUERY', choices: [], summary: '', criteria: null, plateText: '' }
  const q = parsePlateQuery(raw, PROVINCE_LIST)
  const picked = PROVINCES.some((p) => p.code === pickedProvince) ? pickedProvince : ''
  const province = q.province || (q.provinceText ? '' : picked)
  const head = q.series || q.letters
  const plateText = [head, q.number].filter(Boolean).join(' ')
  const choices = q.provinceChoices.map(([code, label]) => ({ code, label }))
  const summary = q.valid || q.reason === 'PROVINCE_AMBIGUOUS'
    ? [head && `หมวด ${head}`, q.number && `เลข ${q.number}`, province ? provinceLabel(province) : q.provinceText ? '' : 'ทุกจังหวัด']
      .filter(Boolean).join(' · ')
    : ''
  if (!q.valid) return { valid: false, reason: q.reason, choices, summary, criteria: null, plateText }
  const query = [plateText, province && provinceLabel(province)].filter(Boolean).join(' ')
  const criteria = q.letters && q.number && province ? { plate: `${head}${q.number}`, province, query } : { query }
  return { valid: true, reason: '', choices, summary, criteria, plateText }
}
