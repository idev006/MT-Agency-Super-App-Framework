// The shared layout of the legal-request reports (UC-ADMIN-13, VC-ADR-090): A4 landscape (a whole IPv6 address fits on a
// row), the app's own Pridi font (OFL, frontend/public/fonts — the image copies that folder), a cover of key / value pairs
// and counts, a table of every row (a cell is cut with "…" except a wrapping column — the IP — which is never shortened),
// a signature block, "หน้า x/y" + the report id on every page, and the rows attached as an exact JSON file (Thai text pulled
// out of a PDF loses its mark order). Same model in → same bytes out (dates fixed from the model).
import PDFDocument from 'pdfkit';
import {readFileSync} from 'node:fs';

const FONTS = new URL('../../../../../frontend/public/fonts/', import.meta.url);
let fonts = null;
const fontsOf = () => (fonts ||= {body: readFileSync(new URL('Pridi-SemiBold.ttf', FONTS)), bold: readFileSync(new URL('Pridi-Bold.ttf', FONTS))});

export const LEFT = 40, RIGHT = 802, TOP = 36, BOTTOM = 548, FOOT_Y = 566, LINE_H = 12.5;
const WIDTH = RIGHT - LEFT;

export function fit(doc, text, width) { // cut a cell to its column (Thai has no spaces to wrap on)
  let s = String(text || '');
  if (doc.widthOfString(s) <= width) return s;
  while (s.length > 1 && doc.widthOfString(s + '…') > width) s = s.slice(0, -1);
  return s + '…';
}
// split a cell into lines that fit, breaking after a space, ':' or '.' — every character kept (an IP is never shortened)
export function wrapLines(doc, text, width) {
  const parts = String(text || '').match(/[^\s:.]*[\s:.]?/g).filter(Boolean), lines = [];
  let line = '';
  for (const part of parts) {
    if (line && doc.widthOfString(line + part) > width) { lines.push(line.trimEnd()); line = ''; }
    line += part;
  }
  if (line || !lines.length) lines.push(line.trimEnd());
  return lines;
}

export function openReport({title, subject, generatedAt}) {
  const at = new Date(generatedAt), f = fontsOf();
  const doc = new PDFDocument({size: 'A4', layout: 'landscape', margin: LEFT, bufferPages: true, autoFirstPage: true, compress: true,
    info: {Title: title, Author: 'P6 Vehicle Contact', Subject: subject, Producer: 'p6vc-core', Creator: 'p6vc-core', CreationDate: at, ModDate: at}});
  const chunks = [], done = new Promise((resolve, reject) => { doc.on('end', resolve); doc.on('error', reject); });
  doc.on('data', c => chunks.push(c));
  doc.registerFont('body', f.body); doc.registerFont('bold', f.bold);
  doc.y = TOP;
  return {doc, at, bytes: async () => { await done; return Buffer.concat(chunks); }};
}

export function heading(doc, title) {
  doc.font('bold').fontSize(16).text(title, LEFT, TOP, {width: WIDTH, align: 'center'});
  doc.font('body').fontSize(11).text('ระบบข้อมูลติดต่อยานพาหนะ ตำรวจภูธรภาค 6', {width: WIDTH, align: 'center'});
  doc.moveDown(0.6);
}
export function pairs(doc, list) {
  doc.fontSize(10.5);
  for (const [k, v] of list) {
    const y = doc.y;
    doc.font('bold').text(k, LEFT, y, {width: 130, lineBreak: false});
    doc.font('body').text(fit(doc, v, WIDTH - 140), LEFT + 140, y, {lineBreak: false});
    doc.y = y + 16;
  }
}
export function counts(doc, title, lines, total, totalLabel = 'รวมทั้งหมด') {
  doc.moveDown(0.5).font('bold').fontSize(10.5).text(title, LEFT);
  for (const [label, n] of [...lines, ...(total === null ? [] : [[totalLabel, total]])]) {
    const y = doc.y, last = total !== null && label === totalLabel;
    doc.font(last ? 'bold' : 'body').text(fit(doc, label, 420), LEFT + 20, y, {width: 430, lineBreak: false})
      .text(n === '' ? '' : Number(n).toLocaleString('en-US'), LEFT + 450, y, {width: 80, align: 'right', lineBreak: false});
    doc.y = y + 14;
  }
}
export function paragraph(doc, text, size = 9.5) {
  doc.moveDown(0.5).font('body').fontSize(size).text(text, LEFT, doc.y, {width: WIDTH});
}

// columns: [header, x, width, align?, wrap?] — cells(row, i) → the cell texts in column order
const YIELD_EVERY = 200; // pdfkit is synchronous: give other requests on this instance a turn while a long table is drawn
const breath = () => new Promise(resolve => setImmediate(resolve));
function tableHeader(doc, columns) {
  doc.font('bold').fontSize(8.5);
  const y = doc.y;
  for (const [h, x, w, align] of columns) doc.text(h, x, y, {width: w, align: align || 'left', lineBreak: false});
  doc.moveTo(LEFT, y + LINE_H).lineTo(RIGHT, y + LINE_H).lineWidth(0.5).stroke();
  doc.font('body').y = y + LINE_H + 3;
}
export async function table(doc, columns, rows, cells, empty = 'ไม่มีรายการในช่วงเวลานี้') {
  doc.addPage(); doc.y = TOP; tableHeader(doc, columns);
  for (let i = 0; i < rows.length; i++) {
    if (i % YIELD_EVERY === YIELD_EVERY - 1) await breath();
    const texts = cells(rows[i], i);
    const lines = columns.map(([, , w, , wrap], k) => (wrap ? wrapLines(doc, texts[k], w - 2) : [fit(doc, texts[k], w - 2)]));
    const height = Math.max(...lines.map(l => l.length)) * LINE_H;
    if (doc.y + height > BOTTOM) { doc.addPage(); doc.y = TOP; tableHeader(doc, columns); }
    const y = doc.y;
    columns.forEach(([, x, w, align], k) => lines[k].forEach((t, n) => doc.text(t, x, y + n * LINE_H, {width: w, align: align || 'left', lineBreak: false})));
    doc.y = y + height;
  }
  if (!rows.length) doc.text(empty, LEFT, doc.y);
}

export function signatures(doc, maker) {
  if (doc.y + 120 > BOTTOM) { doc.addPage(); doc.y = TOP + 20; } else doc.y += 26;
  doc.font('body').fontSize(10.5);
  const y = doc.y;
  [[LEFT + 40, 'ผู้ออกรายงาน', maker.displayName], [LEFT + 420, 'ผู้ตรวจสอบ / ผู้รับรอง', '']].forEach(([x, role, name]) => {
    doc.text('ลงชื่อ ..........................................', x, y, {lineBreak: false});
    doc.text(`( ${name || '..........................................'} )`, x + 24, y + 22, {lineBreak: false});
    doc.text(`${role}  ตำแหน่ง ..............................`, x, y + 44, {lineBreak: false});
    doc.text('วันที่ ........ / ........ / ............', x, y + 66, {lineBreak: false});
  });
}

// attach the JSON, write the footer on every page, end → {bytes, pages}
export async function finish(report, {json, jsonName, footer}) {
  const {doc, at} = report;
  doc.file(Buffer.from(JSON.stringify(json, null, 1)), {name: jsonName, type: 'application/json', description: 'ทุกรายการในรายงาน',
    creationDate: at, modifiedDate: at});
  const {count} = doc.bufferedPageRange();
  for (let p = 0; p < count; p++) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0; // the footer sits under the text area; no automatic new page
    doc.font('body').fontSize(8).text(`หน้า ${p + 1}/${count}  ·  ${footer}`, LEFT, FOOT_Y, {width: WIDTH, align: 'center', lineBreak: false});
  }
  doc.end();
  return {bytes: await report.bytes(), pages: count};
}

export const keptText = p => (p && p.enabled === false ? 'ไม่บันทึก' : p && p.days === 0 ? 'ตลอดไป' : `${p ? p.days : '-'} วัน`);
