// UC-ADMIN-13 PR 2 (VC-ADR-090): one user's activity report as an A4 Thai PDF — a cover with who / range / reference /
// counts / what the system keeps, then every row newest first, a signature block, "หน้า x/y" + the report id on every
// page, and the same rows as an embedded JSON file (Thai text pulled out of a PDF loses its mark order; the JSON is exact).
// Same model in → same bytes out (dates fixed from the model), so a SHA-256 of the file identifies it.
// The font is the app's own Pridi (OFL, frontend/public/fonts — the image copies that folder, VC-ADR-090 PR 2).
import PDFDocument from 'pdfkit';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {KIND_LABEL, actionLabel, resultLabel, thaiDateTime} from '../../lib/domain/policies/ActivityLabels.js';

const FONTS = new URL('../../../../../frontend/public/fonts/', import.meta.url);
let fonts = null;
const fontsOf = () => (fonts ||= {body: readFileSync(new URL('Pridi-SemiBold.ttf', FONTS)), bold: readFileSync(new URL('Pridi-Bold.ttf', FONTS))});

const LEFT = 40, RIGHT = 555, FOOT_Y = 808, BOTTOM = 790, ROW_H = 13;
// the detail table: [header, x, width, align]
const COLS = [['ลำดับ', 40, 30, 'right'], ['วันเวลา', 76, 86], ['ประเภท', 164, 56], ['รายการ', 222, 100], ['ทะเบียน / คำค้น', 324, 102],
  ['ผล', 428, 58], ['IP', 488, 67]];
const POLICY_LINES = [['LOOKUP', 'ค้น / เปิดดูรถ'], ['CONTACT', 'อ่านเบอร์ผู้ติดต่อ'], ['PHOTO', 'ดูรูป'], ['CHANGE', 'แก้ไข / อนุมัติ'], ['LOGIN', 'เข้าสู่ระบบ']];

function fit(doc, text, width) { // cut a cell to its column (Thai has no spaces to wrap on)
  let s = String(text || '');
  if (doc.widthOfString(s) <= width) return s;
  while (s.length > 1 && doc.widthOfString(s + '…') > width) s = s.slice(0, -1);
  return s + '…';
}
const keptText = p => p && p.enabled === false ? 'ไม่บันทึก' : p && p.days === 0 ? 'ตลอดไป' : `${p ? p.days : '-'} วัน`;
const rangeText = r => `${r.from ? thaiDateTime(r.from, {time: false}) : 'รายการแรกที่ระบบยังเก็บไว้'} ถึง ${r.to ? thaiDateTime(r.to, {time: false}) : 'เวลาที่ออกรายงาน'}`;

function cover(doc, m) {
  doc.font('bold').fontSize(16).text('รายงานประวัติการใช้งานระบบของผู้ใช้', LEFT, 40, {width: RIGHT - LEFT, align: 'center'});
  doc.font('body').fontSize(11).text('ระบบข้อมูลติดต่อยานพาหนะ ตำรวจภูธรภาค 6', {width: RIGHT - LEFT, align: 'center'});
  doc.moveDown(0.8);
  const pairs = [['เลขที่รายงาน', m.reportId], ['ผู้ใช้', `${m.subject.username}  (${m.subject.displayName || '-'})`],
    ['หน่วยงาน', m.subject.org || '-'], ['บทบาท', m.subject.roles.join(', ') || '-'], ['สถานะบัญชี', m.subject.status || '-'],
    ['สร้างบัญชีเมื่อ', thaiDateTime(m.subject.createdAt) || '-'], ['ช่วงเวลา', rangeText(m.range)], ['หนังสือ / เลขอ้างอิง', m.reference || '-'],
    ['ผู้ออกรายงาน', `${m.maker.username}  (${m.maker.displayName || '-'})`], ['ออกรายงานเมื่อ', thaiDateTime(m.generatedAt)]];
  doc.fontSize(10.5);
  for (const [k, v] of pairs) { const y = doc.y; doc.font('bold').text(k, LEFT, y, {width: 120, lineBreak: false}); doc.font('body').text(fit(doc, v, RIGHT - 170), 170, y, {lineBreak: false}); doc.y = y + 17; }
  doc.moveDown(0.6).font('bold').text('สรุปจำนวนรายการ', LEFT);
  doc.font('body');
  for (const [label, n] of [...m.summary, ['รวมทั้งหมด', m.total]]) {
    const y = doc.y, last = label === 'รวมทั้งหมด';
    doc.font(last ? 'bold' : 'body').text(label, 60, y, {width: 250, lineBreak: false}).text(n.toLocaleString('en-US'), 310, y, {width: 80, align: 'right', lineBreak: false});
    doc.y = y + 15;
  }
  doc.moveDown(0.6).font('bold').text('ระยะเวลาที่ระบบเก็บประวัติ (ตั้งค่าโดยผู้ดูแลระบบ)', LEFT);
  doc.font('body').fontSize(9.5).text(POLICY_LINES.map(([k, label]) => `${label} ${keptText(m.policy[k])}`).join('  ·  '), LEFT, doc.y, {width: RIGHT - LEFT});
  doc.moveDown(0.6).text('รายงานนี้สร้างจากบันทึกของระบบโดยอัตโนมัติ แสดงทุกรายการของผู้ใช้ในช่วงเวลาที่ระบุ เรียงจากใหม่ไปเก่า '
    + 'รายการที่เก่ากว่าระยะเวลาที่ระบบเก็บได้ถูกลบตามนโยบายแล้ว จึงไม่อยู่ในรายงาน ไม่มีเบอร์โทรศัพท์ รหัสผ่าน หรือข้อมูลยืนยันตัวตนในรายงาน '
    + 'ตรวจว่าไฟล์นี้ไม่ถูกแก้ไขได้โดยนำค่า SHA-256 ของไฟล์ไปตรวจในระบบ (ผู้ดูแลระบบ → ตรวจรายงาน) '
    + 'รายการทั้งหมดแนบอยู่ในไฟล์นี้เป็นไฟล์ JSON ด้วย', LEFT, doc.y, {width: RIGHT - LEFT});
}

function header(doc) {
  doc.font('bold').fontSize(8.5);
  const y = doc.y;
  for (const [h, x, w, align] of COLS) doc.text(h, x, y, {width: w, align: align || 'left', lineBreak: false});
  doc.moveTo(LEFT, y + ROW_H - 1).lineTo(RIGHT, y + ROW_H - 1).lineWidth(0.5).stroke();
  doc.font('body').y = y + ROW_H + 2;
}

const YIELD_EVERY = 200; // pdfkit is synchronous: give other requests on this instance a turn while a long table is drawn
const breath = () => new Promise(resolve => setImmediate(resolve));

async function table(doc, rows) {
  doc.addPage(); doc.y = 40; header(doc);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (i % YIELD_EVERY === YIELD_EVERY - 1) await breath();
    if (doc.y + ROW_H > BOTTOM) { doc.addPage(); doc.y = 40; header(doc); }
    const y = doc.y, target = r.query ? `“${r.query}”` : [r.plate, r.province].filter(Boolean).join(' ');
    const cells = [String(i + 1), thaiDateTime(r.at), KIND_LABEL[r.kind] || r.kind, actionLabel(r), target, resultLabel(r.result), r.ip];
    COLS.forEach(([, x, w, align], k) => doc.text(fit(doc, cells[k], w - 2), x, y, {width: w, align: align || 'left', lineBreak: false}));
    doc.y = y + ROW_H;
  }
  if (!rows.length) doc.text('ไม่มีรายการในช่วงเวลานี้', LEFT, doc.y);
}

function signatures(doc, m) {
  if (doc.y + 130 > BOTTOM) { doc.addPage(); doc.y = 60; } else doc.y += 30;
  doc.font('body').fontSize(10.5);
  const y = doc.y;
  [[LEFT + 10, 'ผู้ออกรายงาน', m.maker.displayName], [310, 'ผู้ตรวจสอบ / ผู้รับรอง', '']].forEach(([x, role, name]) => {
    doc.text('ลงชื่อ ..........................................', x, y, {lineBreak: false});
    doc.text(`( ${name || '..........................................'} )`, x + 24, y + 22, {lineBreak: false});
    doc.text(`${role}  ตำแหน่ง ..............................`, x, y + 44, {lineBreak: false});
    doc.text('วันที่ ........ / ........ / ............', x, y + 66, {lineBreak: false});
  });
}

// model: {reportId, generatedAt, maker {username, displayName}, subject {username, displayName, org, roles[], status, createdAt},
//   range {from, to}, reference, policy (readLogPolicy), summary [[label, n]], total, rows [{kind, at, action, result, plate,
//   province, query, ip, eventId}]} → {bytes: Buffer, pages}
export async function renderActivityReport(m) {
  const at = new Date(m.generatedAt), f = fontsOf();
  const doc = new PDFDocument({size: 'A4', margin: 40, bufferPages: true, autoFirstPage: true, compress: true,
    info: {Title: `รายงานประวัติการใช้งานระบบ ${m.reportId}`, Author: 'P6 Vehicle Contact', Subject: m.subject.username,
      Producer: 'p6vc-core', Creator: 'p6vc-core', CreationDate: at, ModDate: at}});
  const chunks = [], done = new Promise((resolve, reject) => { doc.on('end', resolve); doc.on('error', reject); });
  doc.on('data', c => chunks.push(c));
  doc.registerFont('body', f.body); doc.registerFont('bold', f.bold);
  cover(doc, m);
  await table(doc, m.rows);
  signatures(doc, m);
  doc.file(Buffer.from(JSON.stringify({reportId: m.reportId, user: m.subject.username, range: m.range, rows: m.rows}, null, 1)),
    {name: `${m.reportId}.json`, type: 'application/json', description: 'ทุกรายการในรายงาน', creationDate: at, modifiedDate: at});
  const {count} = doc.bufferedPageRange();
  for (let p = 0; p < count; p++) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0; // the footer sits under the text area; no automatic new page
    doc.font('body').fontSize(8).text(`หน้า ${p + 1}/${count}  ·  เลขที่รายงาน ${m.reportId}  ·  ผู้ใช้ ${m.subject.username}`, LEFT, FOOT_Y,
      {width: RIGHT - LEFT, align: 'center', lineBreak: false});
  }
  doc.end(); await done;
  return {bytes: Buffer.concat(chunks), pages: count};
}

// the ReportRenderer port (src/ports): the bytes leave as base64 with their SHA-256 (computed here, on exactly what is sent)
export const pdfReportRenderer = Object.freeze({
  async activityReport(model) {
    const {bytes, pages} = await renderActivityReport(model);
    return {base64: bytes.toString('base64'), size: bytes.length, pages, sha256: createHash('sha256').update(bytes).digest('hex')};
  },
});
