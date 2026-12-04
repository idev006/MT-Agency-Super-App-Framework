// UC-ADMIN-13 (VC-ADR-090): Thai words for one user's activity rows — ONE place for the PDF report (core) and the web
// screen (PR 3 imports it). Pure; an unknown code is shown as the code itself (never hidden).
export const KIND_LABEL = Object.freeze({LOOKUP: 'เปิดดูข้อมูลรถ', CHANGE: 'แก้ไข / อนุมัติ', LOGIN: 'เข้าสู่ระบบ'});

export const LOOKUP_LABEL = Object.freeze({
  PLATE: 'ค้นทะเบียน', QR: 'สแกน QR', DETAIL: 'เปิดรายละเอียดรถ', CONTACT: 'อ่านเบอร์ผู้ติดต่อ', PHOTO: 'ดูรูปรถ',
  SEARCH: 'ค้นแบบพิมพ์ไม่ครบ',
});

export const RESULT_LABEL = Object.freeze({
  FOUND: 'พบ', NOT_FOUND: 'ไม่พบ', SUCCESS: 'สำเร็จ', FAILED: 'ไม่สำเร็จ', QR_REVOKED: 'QR ถูกเพิกถอน',
  VEHICLE_NOT_ACTIVE: 'รถไม่อยู่ในสถานะใช้งาน',
});

export const CHANGE_LABEL = Object.freeze({
  REGISTRATION_SUBMITTED: 'ส่งคำขอลงทะเบียน', REGISTRATION_APPROVED: 'อนุมัติการลงทะเบียน', REGISTRATION_REJECTED: 'ไม่อนุมัติการลงทะเบียน',
  REGISTRATION_PHOTO_VIEWED: 'ดูรูปคำขอลงทะเบียน', VEHICLE_UPDATED: 'แก้ไขข้อมูลยานพาหนะ', VEHICLE_CANCELLED: 'ยกเลิกยานพาหนะ',
  CONTACT_UPDATED: 'แก้ไขผู้ประสานงาน', PHOTO_REPLACED: 'เปลี่ยนรูปประกอบ', CHANGE_REQUEST_SUBMITTED: 'ส่งคำขอเปลี่ยนแปลง',
  CHANGE_REQUEST_APPROVED: 'อนุมัติคำขอเปลี่ยนแปลง', CHANGE_REQUEST_REJECTED: 'ไม่อนุมัติคำขอเปลี่ยนแปลง', QR_ISSUED: 'ออก QR',
  QR_REPLACED: 'เปลี่ยน QR', QR_REVOKED: 'เพิกถอน QR', QR_EXPORTED: 'ส่งออกไฟล์พิมพ์ QR', USER_CREATED: 'สร้างผู้ใช้',
  USER_UPDATED: 'แก้ไขผู้ใช้', USER_SUSPENDED: 'ระงับผู้ใช้', USER_REACTIVATED: 'เปิดใช้ผู้ใช้อีกครั้ง', PASSWORD_RESET: 'ตั้งรหัสผ่านใหม่',
  PASSWORD_CHANGED: 'เปลี่ยนรหัสผ่าน', ROLES_ASSIGNED: 'กำหนดบทบาท', SETTINGS_UPDATED: 'แก้ไขการตั้งค่าระบบ',
  USER_ACTIVITY_VIEWED: 'ดูประวัติการใช้งานของผู้ใช้', USER_ACTIVITY_REPORTED: 'ออกรายงานประวัติการใช้งาน',
  MAINTENANCE_SCHEDULED: 'ตั้งเวลาปิดปรับปรุงระบบ', MAINTENANCE_CLEARED: 'ยกเลิกการปิดปรับปรุงระบบ',
});

// the summary lines of the report, in this order (each row counts in exactly one)
export const SUMMARY_LINES = Object.freeze([
  ['LOGIN_SUCCESS', 'เข้าสู่ระบบสำเร็จ'], ['LOGIN_FAILED', 'เข้าสู่ระบบไม่สำเร็จ'], ['PLATE_FOUND', 'ค้นทะเบียน — พบ'],
  ['PLATE_NOT_FOUND', 'ค้นทะเบียน — ไม่พบ'], ['SEARCH', 'ค้นแบบพิมพ์ไม่ครบ'], ['QR_FOUND', 'สแกน QR — พบ'],
  ['QR_NOT_USABLE', 'สแกน QR — ใช้ไม่ได้'], ['DETAIL', 'เปิดรายละเอียดรถ'], ['CONTACT', 'อ่านเบอร์ผู้ติดต่อ'], ['PHOTO', 'ดูรูปรถ'],
  ['CHANGE', 'แก้ไข / อนุมัติ'], ['OTHER', 'อื่น ๆ'],
]);

export function summaryKeyOf(row) {
  if (row.kind === 'LOGIN') return row.result === 'SUCCESS' ? 'LOGIN_SUCCESS' : 'LOGIN_FAILED';
  if (row.kind === 'CHANGE') return 'CHANGE';
  if (row.action === 'PLATE') return row.result === 'FOUND' ? 'PLATE_FOUND' : 'PLATE_NOT_FOUND';
  if (row.action === 'QR') return row.result === 'FOUND' ? 'QR_FOUND' : 'QR_NOT_USABLE';
  return ['SEARCH', 'DETAIL', 'CONTACT', 'PHOTO'].includes(row.action) ? row.action : 'OTHER';
}

export function actionLabel(row) {
  if (row.kind === 'LOGIN') return KIND_LABEL.LOGIN;
  if (row.kind === 'LOOKUP') return LOOKUP_LABEL[row.action] || row.action;
  return CHANGE_LABEL[row.action] || row.action;
}

export function resultLabel(result) {
  const m = /^MATCHES_(\d+)$/.exec(String(result || ''));
  return m ? `พบ ${m[1]} คัน` : RESULT_LABEL[result] || String(result || '');
}

// Thai date / time in Bangkok (UTC+7, no daylight saving), Buddhist year — own formatter so the report bytes never
// depend on the ICU data of the machine: "4 ธ.ค. 2569 20:39:29"
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const BANGKOK_MS = 7 * 3600 * 1000;
const two = n => String(n).padStart(2, '0');
export function thaiDateTime(iso, {time = true} = {}) {
  const ms = Date.parse(String(iso || ''));
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + BANGKOK_MS);
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
  return time ? `${day} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}` : day;
}
