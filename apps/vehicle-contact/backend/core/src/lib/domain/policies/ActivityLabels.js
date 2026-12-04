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

// every action code the core writes to vc_change_audit (RPT-07 scans the source for new ones); an unknown code shows as itself
export const CHANGE_LABEL = Object.freeze({
  REGISTRATION_APPROVED: 'อนุมัติการลงทะเบียน',
  REGISTRATION_REJECTED: 'ไม่อนุมัติการลงทะเบียน',
  REGISTRATION_EXPIRED: 'คำขอลงทะเบียนหมดอายุ',
  REGISTRATION_TRIMMED: 'ตัดข้อมูลคำขอที่หมดอายุ',
  REGISTRATION_PHOTO_VIEWED: 'ดูรูปคำขอลงทะเบียน',
  VEHICLE_UPDATED: 'แก้ไขข้อมูลยานพาหนะ',
  VEHICLE_CANCELLED: 'ยกเลิกยานพาหนะ',
  CONTACT_UPDATED: 'แก้ไขผู้ประสานงาน',
  PHOTO_REPLACED: 'เปลี่ยนรูปประกอบ',
  CHANGE_SUBMITTED: 'ส่งคำขอเปลี่ยนแปลง',
  CHANGE_APPROVE: 'อนุมัติคำขอเปลี่ยนแปลง',
  CHANGE_REJECT: 'ไม่อนุมัติคำขอเปลี่ยนแปลง',
  QR_ISSUED: 'ออก QR',
  QR_REPLACED: 'เปลี่ยน QR',
  QR_REVOKED: 'เพิกถอน QR',
  QR_EXPORTED: 'ส่งออกไฟล์พิมพ์ QR',
  QR_PRINTED: 'บันทึกว่าพิมพ์ QR แล้ว',
  USER_CREATED: 'สร้างผู้ใช้',
  USER_UPDATED: 'แก้ไขผู้ใช้',
  USER_SUSPENDED: 'ระงับผู้ใช้',
  USER_REACTIVATED: 'เปิดใช้ผู้ใช้อีกครั้ง',
  ROLES_CHANGED: 'เปลี่ยนบทบาทผู้ใช้',
  PASSWORD_RESET: 'ตั้งรหัสผ่านใหม่ให้ผู้ใช้',
  PASSWORD_CHANGED: 'เปลี่ยนรหัสผ่าน',
  OWNER_ACCOUNT_CREATED: 'เจ้าของรถเปิดบัญชี',
  ORG_CREATED: 'สร้างหน่วยงาน',
  ORG_UPDATED: 'แก้ไขหน่วยงาน',
  ORG_DISABLED: 'ปิดใช้หน่วยงาน',
  ORG_ENABLED: 'เปิดใช้หน่วยงาน',
  CAMPAIGN_CREATED: 'สร้างลิงก์ลงทะเบียน',
  CAMPAIGN_REVOKED: 'ยกเลิกลิงก์ลงทะเบียน',
  SETTINGS_UPDATED: 'แก้ไขการตั้งค่าระบบ',
  LOG_POLICY_UPDATED: 'แก้ไขการเก็บประวัติ',
  PHOTO_POLICY_UPDATED: 'แก้ไขการตั้งค่ารูป',
  PUBLIC_REGISTRATION_UPDATED: 'แก้ไขการลงทะเบียนสาธารณะ',
  REJECTED_RETENTION_UPDATED: 'แก้ไขการเก็บคำขอที่ไม่อนุมัติ',
  STICKER_CATEGORIES_UPDATED: 'แก้ไขประเภทสติกเกอร์',
  STICKER_PRINT_UPDATED: 'แก้ไขการตั้งค่าพิมพ์สติกเกอร์',
  VEHICLE_SEARCH_UPDATED: 'แก้ไขการตั้งค่าค้นหารถ',
  DATA_LIFECYCLE_UPDATED: 'แก้ไขอายุข้อมูล',
  LIFECYCLE_LIMITS_UPDATED: 'แก้ไขขีดจำกัดงานข้อมูล',
  MAINTENANCE_SCHEDULED: 'ตั้งเวลาปิดปรับปรุงระบบ',
  MAINTENANCE_CLEARED: 'ยกเลิกการปิดปรับปรุงระบบ',
  BACKUP_NOW_DONE: 'สำรองข้อมูลทันที',
  BACKUP_RESTORE_ALL: 'กู้ข้อมูลทั้งระบบ',
  BACKUP_RESTORE_CREATE: 'กู้แถวข้อมูล (สร้างคืน)',
  BACKUP_RESTORE_REPLACE: 'กู้แถวข้อมูล (เขียนทับ)',
  DATA_OWNER_EMAIL_CHANGED: 'เปลี่ยนอีเมลเจ้าของข้อมูล',
  DELETION_APPROVED: 'อนุมัติการลบข้อมูล',
  DELETION_COMPLETED: 'ลบข้อมูลตามรอบเก็บรักษาแล้ว',
  OWNER_PASSWORD_SET: 'เจ้าของรถตั้งรหัสผ่าน',
  OWNER_VEHICLE_LINKED: 'ผูกรถกับบัญชีเจ้าของ',
  SYSTEM_INIT: 'เริ่มระบบใหม่',
  SYSTEM_RESET: 'ล้างข้อมูลระบบ',
  LIFECYCLE_DONE: 'งานข้อมูลเสร็จ',
  USER_ACTIVITY_VIEWED: 'ดูประวัติการใช้งานของผู้ใช้',
  USER_ACTIVITY_REPORTED: 'ออกรายงานประวัติการใช้งาน',
  VEHICLE_ACCESS_REPORTED: 'ออกรายงานผู้เปิดดูข้อมูลรถ',
  EDITOR_ADMIN_PASSWORD_RESET: 'ตั้งรหัสผ่านผู้ดูแลใหม่',
  JOB_ADMIN_BOOTSTRAP: 'สร้างผู้ดูแลคนแรก',
  JOB_ADMIN_PASSWORD_RESET: 'ตั้งรหัสผ่านผู้ดูแลใหม่ (งานระบบ)',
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

// the IP exactly as recorded, with its kind (owner 2026-12-04: "แสดงตามจริง และบอกด้วยว่าเป็น IPv4 หรือ IPv6") — never shortened
// or converted: a phone on IPv6 has no IPv4 address in that connection, and its IPv6 + time is what a network can trace.
export function ipVersion(ip) {
  const s = String(ip || '').trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return 'IPv4';
  return s.includes(':') ? 'IPv6' : '';
}
export function ipText(ip) {
  const s = String(ip || '').trim(), v = ipVersion(s);
  return v ? `${v} ${s}` : s;
}

// what a report answers (UC-ADMIN-13, owner 2026-12-04): who opened this vehicle / what this user looked up / when this
// user signed in — the title names it
export const REPORT_TITLE = Object.freeze({
  ALL: 'รายงานประวัติการใช้งานระบบของผู้ใช้',
  LOOKUP: 'รายงานการค้นและเปิดดูข้อมูลรถของผู้ใช้',
  LOGIN: 'รายงานการเข้าสู่ระบบของผู้ใช้',
  CHANGE: 'รายงานการแก้ไข / อนุมัติของผู้ใช้',
  VEHICLE: 'รายงานผู้ค้นและเปิดดูข้อมูลรถ',
});
export const reportTitleOf = kinds => (kinds && kinds.length === 1 ? REPORT_TITLE[kinds[0]] || REPORT_TITLE.ALL : REPORT_TITLE.ALL);

// a report range edge: 'YYYY-MM-DD' (that whole Bangkok day) or 'YYYY-MM-DDTHH:mm' (that Bangkok minute)
const EDGE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
export function isRangeEdge(v) {
  const m = EDGE.exec(String(v || ''));
  if (!m) return false;
  const [y, mo, d, h = 0, mi = 0] = m.slice(1).filter(x => x !== undefined).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && t.getUTCHours() === h && t.getUTCMinutes() === mi;
}
// → the first (or, with end, the last) millisecond it covers; null when not given; NaN when malformed
export function rangeEdgeMs(v, end) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !isRangeEdge(v)) return NaN;
  const [day, time] = v.split('T');
  return Date.parse(`${day}T${time ? `${time}:${end ? '59.999' : '00.000'}` : end ? '23:59:59.999' : '00:00:00.000'}+07:00`);
}
export function rangeEdgeText(v) {
  if (!isRangeEdge(v)) return '';
  const [day, time] = v.split('T');
  return thaiDateTime(`${day}T12:00:00.000+07:00`, {time: false}) + (time ? ` เวลา ${time} น.` : '');
}
