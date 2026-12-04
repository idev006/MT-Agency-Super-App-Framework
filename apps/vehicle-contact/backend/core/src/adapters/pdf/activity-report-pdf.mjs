// UC-ADMIN-13 PR 2 (VC-ADR-090): one user's activity report — a cover with who / which question / range / reference /
// counts / what the system keeps, then every row newest first (the IP whole, with IPv4 / IPv6), a signature block.
// The layout (A4 landscape, Pridi, footer, embedded JSON) is report-layout.mjs.
import {KIND_LABEL, actionLabel, ipText, rangeEdgeText, resultLabel, thaiDateTime} from '../../lib/domain/policies/ActivityLabels.js';
import {counts, finish, heading, keptText, openReport, pairs, paragraph, signatures, table} from './report-layout.mjs';

// [header, x, width, align, wrap]
const COLS = [['ลำดับ', 40, 32, 'right'], ['วันเวลา', 78, 92], ['ประเภท', 174, 70], ['รายการ', 248, 120], ['ทะเบียน / คำค้น', 372, 170],
  ['ผล', 546, 58], ['IP (IPv4 / IPv6)', 608, 194, 'left', true]];
const POLICY_LINES = [['LOOKUP', 'ค้น / เปิดดูรถ'], ['CONTACT', 'อ่านเบอร์ผู้ติดต่อ'], ['PHOTO', 'ดูรูป'], ['CHANGE', 'แก้ไข / อนุมัติ'], ['LOGIN', 'เข้าสู่ระบบ']];
export const rangeText = r => `${r.from ? rangeEdgeText(r.from) : 'รายการแรกที่ระบบยังเก็บไว้'} ถึง ${r.to ? rangeEdgeText(r.to) : 'เวลาที่ออกรายงาน'}`;
export const policyText = policy => POLICY_LINES.map(([k, label]) => `${label} ${keptText(policy[k])}`).join('  ·  ');
export const IP_NOTE = 'IP คือที่อยู่ที่เครื่องของผู้ใช้ใช้เชื่อมต่อเข้าระบบ ณ เวลานั้น แสดงตามที่บันทึกจริงและระบุว่าเป็น IPv4 หรือ IPv6 '
  + '(เครือข่ายมือถือส่วนใหญ่ใช้ IPv6) ผู้ให้บริการเครือข่ายตรวจหาผู้ใช้บริการได้จาก IP พร้อมวันเวลา';

// model: {reportId, title, kinds, generatedAt, maker {username, displayName}, subject {username, displayName, org, roles[],
//   status, createdAt}, range {from, to}, reference, policy (readLogPolicy), summary [[label, n]], total,
//   rows [{kind, at, action, result, plate, province, query, ip, eventId}]} → {bytes: Buffer, pages}
export async function renderActivityReport(m) {
  const title = m.title || 'รายงานประวัติการใช้งานระบบของผู้ใช้';
  const report = openReport({title: `${title} ${m.reportId}`, subject: m.subject.username, generatedAt: m.generatedAt}), {doc} = report;
  heading(doc, title);
  pairs(doc, [['เลขที่รายงาน', m.reportId], ['ผู้ใช้', `${m.subject.username}  (${m.subject.displayName || '-'})`],
    ['หน่วยงาน', m.subject.org || '-'], ['บทบาท', m.subject.roles.join(', ') || '-'], ['สถานะบัญชี', m.subject.status || '-'],
    ['สร้างบัญชีเมื่อ', thaiDateTime(m.subject.createdAt) || '-'], ['ประเภทรายการ', (m.kinds || []).map(k => KIND_LABEL[k] || k).join(', ') || 'ทั้งหมด'],
    ['ช่วงเวลา', rangeText(m.range)], ['หนังสือ / เลขอ้างอิง', m.reference || '-'],
    ['ผู้ออกรายงาน', `${m.maker.username}  (${m.maker.displayName || '-'})`], ['ออกรายงานเมื่อ', thaiDateTime(m.generatedAt)]]);
  counts(doc, 'สรุปจำนวนรายการ', m.summary, m.total);
  doc.moveDown(0.4).font('bold').fontSize(10.5).text('ระยะเวลาที่ระบบเก็บประวัติ (ตั้งค่าโดยผู้ดูแลระบบ)', 40);
  paragraph(doc, policyText(m.policy));
  paragraph(doc, 'รายงานนี้สร้างจากบันทึกของระบบโดยอัตโนมัติ แสดงทุกรายการของผู้ใช้ในประเภทและช่วงเวลาที่ระบุ เรียงจากใหม่ไปเก่า '
    + 'รายการที่เก่ากว่าระยะเวลาที่ระบบเก็บได้ถูกลบตามนโยบายแล้ว จึงไม่อยู่ในรายงาน ไม่มีเบอร์โทรศัพท์ รหัสผ่าน หรือข้อมูลยืนยันตัวตนในรายงาน '
    + IP_NOTE + ' ตรวจว่าไฟล์นี้ไม่ถูกแก้ไขได้โดยนำไฟล์ไปตรวจในระบบ (ผู้ใช้ → ประวัติการใช้งาน → ตรวจไฟล์รายงาน) '
    + 'รายการทั้งหมดแนบอยู่ในไฟล์นี้เป็นไฟล์ JSON ด้วย');
  await table(doc, COLS, m.rows, (r, i) => [String(i + 1), thaiDateTime(r.at), KIND_LABEL[r.kind] || r.kind, actionLabel(r),
    r.query ? `“${r.query}”` : [r.plate, r.province].filter(Boolean).join(' '), resultLabel(r.result), ipText(r.ip) || '-']);
  signatures(doc, m.maker);
  return finish(report, {json: {reportId: m.reportId, title, user: m.subject.username, kinds: m.kinds || [], range: m.range, rows: m.rows},
    jsonName: `${m.reportId}.json`, footer: `เลขที่รายงาน ${m.reportId}  ·  ผู้ใช้ ${m.subject.username}`});
}
