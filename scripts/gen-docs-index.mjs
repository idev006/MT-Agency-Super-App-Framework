import fs from 'node:fs';
import path from 'node:path';
import {execSync} from 'node:child_process';

const dir = 'apps/vehicle-contact/docs';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.md') && f !== 'DOCS_INDEX.md').sort();

function gitDate(f) {
  try { return execSync(`git log -1 --format=%ad --date=short -- "${dir}/${f}"`, {encoding:'utf8'}).trim() || '—'; }
  catch { return '—'; }
}
function cat(f) {
  const n = f.replace(/\.md$/,'');
  if (/^(CURRENT_DELIVERY_STATUS|PROJECT_HANDOVER|DECISION_LOG|HANDOFF_|AGILE_KANBAN|DOCS_INDEX)/.test(n)) return 'Navigation / current';
  if (/RUNBOOK/.test(n)) return 'Runbook';
  if (/(EVIDENCE|INCIDENT|REHEARSAL)/.test(n)) return 'Evidence';
  if (/(PROPOSAL|BRIEFING|DOSSIER)/.test(n)) return 'Proposal / decision input';
  if (/(STANDARD|PATTERNS|BLUEPRINT|ARCHITECTURE|CODE_MAP|_SSOT|GOVERNANCE|CHARTER|SENIOR_|_ROLE)/.test(n)) return 'Standard / architecture';
  if (/(PLAN|ROADMAP|WORKPACKAGE|BACKLOG|KANBAN|RACI|WORKFLOW|_SOP)/.test(n)) return 'Plan / process';
  if (/(PRD|PRODUCT_REQUIREMENTS|APPROVED_REQUIREMENTS|REQUIREMENTS|TRACEABILITY|DATA_MODEL|ER_DIAGRAM|SCHEMA)/.test(n)) return 'Requirements / design';
  if (/(PDPA|SECURITY|LEGAL|CONSENT|PRIVACY|RETENTION|LAWFUL)/.test(n)) return 'Compliance';
  if (/(FRONTEND|BACKEND|TEST|API_|QUALITY|PERFORMANCE|_COST|UPSKILL|RESEARCH)/.test(n)) return 'Engineering reference';
  return 'Reference';
}
const rows = files.map(f => {
  const text = fs.readFileSync(path.join(dir, f), 'utf8');
  const lines = text.split(/\r?\n/);
  const title = (lines.find(l => l.startsWith('# ')) || '# ' + f).replace(/^#\s*/, '').trim();
  const dates = [...text.matchAll(/20\d{2}-\d{2}-\d{2}/g)].map(m => m[0]);
  const fnDate = (f.match(/20\d{2}-\d{2}-\d{2}/) || [])[0] || null;
  const declared = dates.length ? dates.sort().at(-1) : fnDate;
  const statusLine = lines.find(l => /^\*\*Status/.test(l) || /^Status:/.test(l) || /\*\*Status:\*\*/.test(l)) || '';
  const status = statusLine
    .replace(/^\*\*Status:?\*\*\s*/, '').replace(/^Status:\s*/, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[\[\]]/g, '').replace(/\]\(/g, ' ')
    .split(/[|·]/)[0].trim().slice(0, 90);
  const safeTitle = title
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[\[\]]/g, '')
    .replace(/\|/g, '/')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .slice(0, 110);
  return {f, title: safeTitle, category: cat(f), git: gitDate(f), declared, status, hasDate: !!declared};
});
rows.sort((a,b) => (b.git||'').localeCompare(a.git||'') || a.f.localeCompare(b.f));

const readFirst = [
  ['HANDOFF_NEXT_SESSION_20261128.md','ส่งต่องานแชทถัดไป (2026-11-28): สถานะ, PR ที่เปิด, งานถัดไป N1b PR 3, สิ่งที่รอ owner'],
  ['CURRENT_DELIVERY_STATUS.md','ความจริงปัจจุบัน: อะไรรันอยู่ เวอร์ชัน หลักฐานล่าสุด งานที่กำลังทำ — จุดกลับมาทำงาน'],
  ['PROJECT_HANDOVER.md','prompt สำหรับ AI ตัวต่อไป, กฎ owner, ผังโค้ด, วิธีย้าย operation ไป core, deploy + proof, next actions'],
  ['ROADMAP.md','ลำดับงานที่เหลือ (issue ละข้อ) + สถานะ'],
  ['KANBAN_BOARD.md','บอร์ด Kanban: กำลังทำ / รอ owner / ถัดไป / เสร็จล่าสุด (สร้างจาก issue ด้วย scripts/gen-kanban.mjs)'],
  ['NODE_CORE_FINISH_PLAN.md','แผน VC-ADR-051: backend ทั้งหมดเป็น native async Node (N1a–N4) + blueprint diagrams'],
  ['DECISION_LOG.md','VC-ADR ทั้งหมด + หลักฐาน deploy แต่ละรอบ (คอลัมน์สถานะ)'],
  ['generated/DATA_ACCESS_MAP.md','(generated, CI-checked) โมดูลไหนอ่าน/เขียนตารางไหน'],
  ['generated/CHANGE_CHECKLIST.md','(generated, CI-checked) ไฟล์ที่ต้องแตะเมื่อเพิ่ม operation + สิ่งที่ต้อง deploy'],
  ['CLOUD_RUN_RELEASE_AND_ROLLBACK_RUNBOOK.md','ขั้นตอน release / rollback ของ Cloud Run'],
  ['MAINTENANCE_RUNBOOK.md','คู่มือดูแลระบบสำหรับผู้ดูแลที่ไม่ใช่สายเทคนิค: ระบบทำอะไรเอง, เห็นคำเตือนแล้วทำอะไร (VC-ADR-089)'],
  ['SECURITY_ASSESSMENT_20261204.md','ผลประเมินความปลอดภัย + วิธีรัน live security probe ซ้ำ (VC-ADR-088)'],
];
const missingReadFirst = readFirst.filter(([f]) => !fs.existsSync(path.join(dir,f)));

const out = [];
out.push('# P6 Vehicle Contact — Docs Index');
out.push('');
out.push('**Document ID:** P6VC-DOCS-INDEX-001 | **Generated:** ' + (process.env.P6VC_DOCS_INDEX_DATE || new Date().toISOString().slice(0, 10)) + ' (Asia/Bangkok)');
out.push('**Purpose:** จุดเดียวที่บอกว่าเอกสารไหนคือ "ความจริงปัจจุบัน", เอกสารไหนเป็นหลักฐาน ณ วันที่, และเล่มไหนถูกแทนที่แล้ว — ลดความเสี่ยงเอกสารเก่าขัดกับสถานะจริง (handoff acceptance review PR #143)');
out.push('');
out.push('**กติกาการใช้ (ตาม [PROJECT_HANDOVER](PROJECT_HANDOVER.md) §2):** ลำดับความน่าเชื่อถือ = โค้ดจริงบน `main` + owner decision → `CURRENT_DELIVERY_STATUS.md` → แผนงาน → ADR/ข้อกำหนด → เอกสารหลักฐานตามวันที่. เอกสารหลักฐาน **พิสูจน์เฉพาะวันที่/ขอบเขตที่ระบุ**; ตัวเลขปัจจุบันชนะตัวเลขเก่าเสมอ');
out.push('');
out.push('> ตารางด้านล่าง **สร้างอัตโนมัติ** จาก H1 ของแต่ละไฟล์ + วันที่ commit ล่าสุด (git) + วันที่ที่ประกาศในเนื้อหา. อย่าแก้ด้วยมือ — สร้างใหม่ด้วย `node scripts/gen-docs-index.mjs` (repo root)');
out.push('');
out.push('## 1. อ่านก่อน (current-state authority)');
out.push('');
out.push('| เอกสาร | ใช้ทำอะไร |');
out.push('|---|---|');
for (const [f, why] of readFirst) out.push(`| [${f}](${f}) | ${why} |`);
out.push('');
out.push('## 2. เอกสารทั้งหมด (' + rows.length + ' ไฟล์)');
out.push('');
out.push('| เอกสาร | หมวด | อัปเดต (git) | วันที่ในไฟล์ | สถานะ / หมายเหตุ |');
out.push('|---|---|---|---|---|');
for (const r of rows) {
  const dt = r.hasDate ? r.declared : '**⚠ ไม่ระบุ**';
  out.push(`| [${r.f}](${r.f}) — ${r.title} | ${r.category} | ${r.git} | ${dt} | ${r.status || ''} |`);
}
out.push('');
out.push('## 3. กติกาความสด (freshness rules)');
out.push('');
out.push('- ทุกเอกสารควรมี **วันที่** (Last verified / Date / snapshot date) — `⚠ ไม่ระบุ` ในตารางคือกลุ่มที่ต้องเติมเมื่อแก้ครั้งถัดไป');
out.push('- เอกสารที่ถูกแทนที่ให้ติดป้าย **SUPERSEDED BY …** ที่หัวไฟล์ ไม่ลบ (เก็บประวัติตาม §2.5)');
out.push('- ตัวเลขที่ขึ้นกับเวลา (เช่น 97/97, 2,464 docs, V52) ให้ quote พร้อมวันที่/แหล่ง; ตัวเลขปัจจุบันอยู่ใน `CURRENT_DELIVERY_STATUS.md` เท่านั้น');
out.push('- Prompt สำหรับ AI ถัดไปมี **ชุดเดียว** ที่ [PROJECT_HANDOVER](PROJECT_HANDOVER.md) §1; handoff doc อ้างอิง ไม่ทำสำเนา');
out.push('');
if (missingReadFirst.length) console.log('WARN missing readFirst:', missingReadFirst);
fs.writeFileSync(path.join(dir, 'DOCS_INDEX.md'), out.join('\n'));
console.log('DOCS_INDEX.md written:', rows.length, 'docs');
const noDate = rows.filter(r=>!r.hasDate).map(r=>r.f);
console.log('no-date docs:', noDate.length, noDate.join(','));
