// UAT 2026-12-01 F4: a rejection needs a reason CODE (backend RejectReasons.js owns the list; tests/uat-findings-web.test.js
// fails on drift). Codes only — the reviewer never types names or numbers into a reason.
export const REJECT_REASONS = Object.freeze([
  Object.freeze({ code: 'PHOTO_UNCLEAR', label: 'ภาพไม่ชัดหรือไม่ครบ' }),
  Object.freeze({ code: 'PLATE_MISMATCH', label: 'ทะเบียนไม่ตรงกับภาพหรือเอกสาร' }),
  Object.freeze({ code: 'INCOMPLETE', label: 'ข้อมูลไม่ครบหรือไม่ถูกต้อง' }),
  Object.freeze({ code: 'DUPLICATE', label: 'ซ้ำกับรายการที่มีอยู่แล้ว' }),
  Object.freeze({ code: 'NOT_ELIGIBLE', label: 'ไม่อยู่ในเกณฑ์ที่รับลงทะเบียน' }),
  Object.freeze({ code: 'OTHER', label: 'อื่น ๆ' }),
])
export const rejectReasonLabel = (code) => REJECT_REASONS.find((r) => r.code === code)?.label || ''
export const validRejectReason = (code) => REJECT_REASONS.some((r) => r.code === code)
