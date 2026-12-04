// UC-ADMIN-13 (VC-ADR-090, owner 2026-12-04): who opened ONE vehicle — a cover with the plate / range / reference / counts
// by kind / the people who opened it most, then every row newest first: when, who, their unit, how, the result, the IP
// whole with IPv4 / IPv6. The layout (A4 landscape, Pridi, footer, embedded JSON) is report-layout.mjs.
import {LOOKUP_LABEL, ipText, resultLabel, thaiDateTime} from '../../lib/domain/policies/ActivityLabels.js';
import {counts, finish, heading, openReport, pairs, paragraph, signatures, table} from './report-layout.mjs';
import {IP_NOTE, policyText, rangeText} from './activity-report-pdf.mjs';

const STATUS = {ACTIVE: 'ใช้งาน', CANCELLED: 'ยกเลิกแล้ว', PENDING: 'รออนุมัติ'};
// [header, x, width, align, wrap]
const COLS = [['ลำดับ', 40, 32, 'right'], ['วันเวลา', 78, 92], ['ผู้ใช้', 174, 150], ['หน่วยงาน', 328, 120], ['รายการ', 452, 92],
  ['ผล', 546, 58], ['IP (IPv4 / IPv6)', 608, 194, 'left', true]];

// model: {reportId, title, generatedAt, maker, vehicle {plate, province, records [{status, createdAt}]}, range, reference,
//   policy, summary [[label, n]], users [[label, n]], moreUsers, userCount, total,
//   rows [{eventId, at, action, result, ip, username, displayName, org}]} → {bytes, pages}
export async function renderVehicleAccessReport(m) {
  const plate = `${m.vehicle.plate} ${m.vehicle.province}`;
  const report = openReport({title: `${m.title} ${m.reportId}`, subject: plate, generatedAt: m.generatedAt}), {doc} = report;
  heading(doc, m.title);
  pairs(doc, [['เลขที่รายงาน', m.reportId], ['ทะเบียนรถ', plate],
    ['ข้อมูลรถในระบบ', m.vehicle.records.map(r => `${STATUS[r.status] || r.status || '-'}${r.createdAt ? ` (บันทึก ${thaiDateTime(r.createdAt, {time: false})})` : ''}`).join(', ')],
    ['ช่วงเวลา', rangeText(m.range)], ['หนังสือ / เลขอ้างอิง', m.reference || '-'],
    ['ผู้ออกรายงาน', `${m.maker.username}  (${m.maker.displayName || '-'})`], ['ออกรายงานเมื่อ', thaiDateTime(m.generatedAt)]]);
  counts(doc, 'สรุปจำนวนครั้งตามวิธีที่เปิดดู', m.summary, m.total);
  counts(doc, `ผู้ที่เปิดดู ${m.userCount.toLocaleString('en-US')} คน (เรียงจากมากไปน้อย)`,
    [...m.users, ...(m.moreUsers ? [[`และอีก ${m.moreUsers.toLocaleString('en-US')} คน (ดูในตาราง)`, '']] : [])], null);
  paragraph(doc, 'รายงานนี้สร้างจากบันทึกของระบบโดยอัตโนมัติ แสดงทุกครั้งที่มีผู้ใช้ค้นทะเบียนพบ สแกน QR เปิดรายละเอียด อ่านเบอร์ผู้ติดต่อ หรือดูรูปของรถคันนี้ '
    + 'ในช่วงเวลาที่ระบุ เรียงจากใหม่ไปเก่า การค้นแบบพิมพ์ไม่ครบแสดงเป็นรายการหลายคันและไม่ได้ระบุคันใด จะนับเมื่อผู้ใช้เปิดรถคันนี้จากรายการ '
    + 'การค้นทะเบียนที่ไม่พบไม่ผูกกับรถคันใด จึงไม่อยู่ในรายงานนี้ รายการที่เก่ากว่าระยะเวลาที่ระบบเก็บได้ถูกลบตามนโยบายแล้ว '
    + `(ระยะเวลาที่เก็บ: ${policyText(m.policy)}) ` + IP_NOTE + ' ตรวจว่าไฟล์นี้ไม่ถูกแก้ไขได้โดยนำไฟล์ไปตรวจในระบบ รายการทั้งหมดแนบอยู่ในไฟล์นี้เป็นไฟล์ JSON ด้วย');
  await table(doc, COLS, m.rows, (r, i) => [String(i + 1), thaiDateTime(r.at), `${r.username}${r.displayName ? ` (${r.displayName})` : ''}`,
    r.org || '-', LOOKUP_LABEL[r.action] || r.action, resultLabel(r.result), ipText(r.ip) || '-']);
  signatures(doc, m.maker);
  return finish(report, {json: {reportId: m.reportId, title: m.title, vehicle: {plate: m.vehicle.plate, province: m.vehicle.province}, range: m.range, rows: m.rows},
    jsonName: `${m.reportId}.json`, footer: `เลขที่รายงาน ${m.reportId}  ·  ทะเบียน ${plate}`});
}
