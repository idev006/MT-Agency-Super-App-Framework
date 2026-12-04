// R3: shared presentation of vehicle facts (photo slots, phone numbers) for the vehicle card.
import { phoneE164, phoneHref, phoneText, thaiPhone } from '../../../../backend/core/src/lib/domain/policies/PhonePolicy.js'
export const PHOTO_SLOT_LABELS = Object.freeze({
  FRONT: 'ด้านหน้า', REAR: 'ด้านหลัง', LEFT: 'ด้านซ้าย', RIGHT: 'ด้านขวา', FRONT_ANGLE: 'มุมเฉียงหน้า',
})

export function photoSlotLabel(slot) {
  return PHOTO_SLOT_LABELS[slot] || 'ไม่ระบุตำแหน่ง'
}

// Phone numbers: ONE rule with the core (PhonePolicy.js, owner 2026-12-04): stored 0991546895, shown 09-9154-6895,
// typed any way. The API answers either the stored form or the older +66 form; both read the same here.
export const formatThaiPhone = (value) => phoneText(value)
// Only a Thai number becomes a tap-to-call link.
export const telHref = (value) => phoneHref(value)

// Primary contact first, then the original order.
export function orderContacts(contacts = []) {
  return [...contacts].sort((a, b) => Number(b.isPrimary === true) - Number(a.isPrimary === true))
}

// What the web app sends: the +66 form every backend version takes (0.9.134 also takes any typed form).
// '' when the input is not a Thai number.
export const toE164 = (input) => phoneE164(input)
// the stored form (0812345678), e.g. the owner account username
export const storedPhone = (input) => thaiPhone(input)

// Relationship labels (fixed reference catalog, mirrored from backend ReferenceSeedV1; drift-tested).
export const RELATIONSHIP_LABELS = Object.freeze({
  OWNER: 'เจ้าของรถ', LESSEE: 'ผู้เช่าซื้อหรือผู้เช่า', AUTHORIZED_USER: 'ผู้ได้รับอนุญาตให้ใช้รถ',
  DRIVER: 'ผู้ขับขี่', ORGANIZATION_REP: 'ผู้แทนหน่วยงาน', OTHER_REVIEW: 'อื่น ๆ — ต้องตรวจสอบ',
})
export const relationshipLabel = (code) => RELATIONSHIP_LABELS[code] || code || ''
