# บรีฟ: สำรองข้อมูลทุกคืนแบบไม่มีค่าใช้จ่าย — ฉบับที่ 2 (ไฟล์ข้อความ .jsonl)

**วันที่:** 2026-12-03 · **ที่มา:** owner "ผมเป็นคนจ่ายตัง ไม่มีคนสนับสนุน ไม่อยากจ่ายอิกแล้ว" → "เขียนบรีฟ" → "อนุมัติ เริ่ม PR 1" (#468) → "ให้แนวการแบคอัพ โดยใช้ textfile … restore … ได้ง่ายๆ โดย systemadmin" → **"ก. .jsonl อย่างเดียว ก่อน — ออกแบบ workflow และ review จากนั้นเขียน seq diagram ตรวจสอบ และดำเนินการตามแผน"** · แทนข้อ B1 ใน [GO_LIVE_CHECKLIST.md](../GO_LIVE_CHECKLIST.md) · ADR: VC-ADR-078

**เปลี่ยนจากฉบับที่ 1:** ไฟล์สำรองเป็น **ไฟล์ข้อความ `.jsonl` ไม่บีบอัด** (เปิดด้วย Notepad / ดูใน Drive ได้) แทน `.json.gz` · การกู้คืนเป็น **หน้าเว็บของ systemadmin** (ดูชุด → เทียบ → กู้บางแถว) + **job กู้ทั้งระบบ** แทนสคริปต์บนเครื่องอย่างเดียว · ไม่ทำ CSV (owner เลือก ก.)

## ปัญหาตอนนี้
- ไม่มีการสำรองประจำ: สำรองเกิดเฉพาะตอนกด Init (`adapters/outbound/gateways/firestore-export.mjs` → bucket กรุงเทพฯ ซึ่งไม่ฟรี)
- PITR / scheduled backup ของ Firestore คิดเงิน → owner ไม่รับ
- ข้อมูลทั้งหมดอยู่ใน Firestore `(default)` 23 ตาราง — ลบผิด / โค้ดเขียนข้อมูลเสีย ตอนนี้กู้ได้แค่จุด Init ล่าสุด
- งานกลางคืนลบรถที่ยกเลิกและอนุมัติแล้วถาวร (VC-ADR-073 PR 3) — ถ้าลบผิดไม่มีทางย้อน

## Workflow (ภาพรวม)

```
03:30 ทุกคืน (GitHub cron ฟรี) → Cloud Run Job p6vc-housekeeping
  ① BACKUP   นับแถว → อ่านทีละตาราง → เขียน .jsonl ลง Drive → เขียน manifest (ท้ายสุด) → ทิ้งชุดเก่า (เก็บ 14)
  ② งานล้างเดิม  คำขอหมดอายุ → ตัดคำขอ → ลบรถที่อนุมัติ (เฉพาะคืนที่ ① สำเร็จ) → ล้างรูป
  ③ รายงาน   JOB {...ตัวนับ} ; ① ล้ม → อีเมลแจ้ง owner (mailOwner ฟรี)

systemadmin (หน้าเว็บ "สำรองและกู้คืน", PR 3–4)
  ดูชุดสำรอง → ตรวจชุด (sha256 + จำนวนแถว) → เทียบกับตอนนี้ (ไม่เขียน) → กู้บางแถว (+ audit)
กู้ทั้งระบบ (PR 5, job) — ยืนยัน 4 ชั้นแบบ Init + สำรองสภาพปัจจุบันก่อนเสมอ
```

### รูปแบบไฟล์ (สัญญา `p6vc-backup-jsonl-v1`)
- โฟลเดอร์ Drive ส่วนตัว `VEHICLE_BACKUP_FOLDER_ID` (ไม่อยู่ใต้โฟลเดอร์รูป — PR 1 บังคับแล้ว)
- ต่อคืน 1 ชุด = วันที่ตามเวลาไทย `YYYYMMDD`:
  - `p6vc-YYYYMMDD-<table>-NN.jsonl` — 1 บรรทัด = 1 แถว: `{"id":"<doc id>","data":{…ทุก field ตามที่เก็บ…}}` · ข้อความ UTF-8 (ภาษาไทยอ่านได้ตรง ๆ) · แบ่งไฟล์ทุก ~4 MB (`-01`, `-02`, …) เพราะคำขอเข้า bridge ≤ 8 MB และ base64 ใหญ่ขึ้น 1/3
  - ค่าเวลาแบบ timestamp ของ Firestore → `{"$date":"2026-12-03T20:30:00.000Z"}` (กู้กลับเป็นชนิดเดิมได้) · ชนิดอื่นที่ไม่รู้จัก → ไม่เขียนชุดนั้นและแจ้ง (`BACKUP_UNENCODABLE`) ไม่เดาแปลง
  - ตารางว่าง → ไม่มีไฟล์ (manifest บอก 0 แถว)
  - `p6vc-YYYYMMDD-manifest.json` — **เขียนท้ายสุด**: รูปแบบ, เวลาเริ่ม/จบ, เวอร์ชัน backend, ต่อตาราง {จำนวนแถว, ไฟล์ [{ชื่อ, แถว, ไบต์, sha256}]}, ตารางที่ไม่สำรอง · **ชุดที่ไม่มี manifest = ไม่สมบูรณ์** ห้ามใช้กู้
- เก็บแบบดิบ (รวม `_seq`, `expire_at`) เพื่อให้กู้แล้วลำดับและ TTL เหมือนเดิม
- **สำรอง 19 ตาราง:** ทุกตารางใน schema (`DATABASE_SCHEMA`) ยกเว้น 4 ตารางชั่วคราว — ตารางใหม่ในอนาคตถูกสำรองเองโดยไม่ต้องแก้รายการ (SSOT = schema)
- **ไม่สำรอง:** `vc_sessions` (โทเคนเข้าระบบ), `vc_rate_limits`, `vc_idempotency`, `vc_photo_staging`
- ไฟล์รูปรถไม่ได้สำรองซ้ำ (อยู่ใน Drive เดียวกันอยู่แล้ว; ไฟล์ที่ถูกทิ้งอยู่ในถังขยะ 30 วัน)

## Sequence diagrams

### ① สำรองทุกคืน (PR 2)
```mermaid
sequenceDiagram
  autonumber
  participant GH as GitHub cron 03:30
  participant JOB as Cloud Run Job (core)
  participant FS as Firestore
  participant BR as GAS bridge (owner)
  participant DR as Drive โฟลเดอร์สำรอง
  GH->>JOB: execute p6vc-housekeeping
  JOB->>FS: COUNT ทุกตารางที่สำรอง (≈1 read / 1,000 แถว)
  alt รวม > 30,000 แถว หรือโหมด DRY_RUN
    JOB-->>JOB: ไม่อ่าน ไม่เขียน — รายงานตัวนับ (เกินเพดาน = PARTIAL + เมลแจ้ง)
  else
    loop ทีละตาราง, ทีละหน้า 500 แถว (เรียงตาม doc id)
      JOB->>FS: scan(table, after id)
      FS-->>JOB: เอกสารดิบ
      JOB-->>JOB: เข้ารหัสเป็นบรรทัด JSONL, sha256, ตัดไฟล์ทุก ~4 MB
      JOB->>BR: backupPut(p6vc-YYYYMMDD-table-NN.jsonl) [HMAC]
      BR->>DR: createFile (PRIVATE) แล้วทิ้งไฟล์ชื่อซ้ำเดิม
    end
    JOB->>BR: backupPut(p6vc-YYYYMMDD-manifest.json)  ← ท้ายสุด
    JOB->>BR: backupList
    JOB-->>JOB: เลือกชุดที่เก่ากว่า 14 ชุดสมบูรณ์ล่าสุด
    JOB->>BR: backupTrash(ไฟล์ของชุดเก่า) → ถังขยะ Drive
  end
  opt ขั้นสำรองล้ม
    JOB->>BR: mailOwner("P6VC backup FAILED", รหัส + ตัวนับเท่านั้น)
  end
  JOB-->>JOB: งานล้างเดิม (ลบรถที่อนุมัติ = เฉพาะเมื่อสำรองคืนนี้ PASS)
  JOB-->>GH: JOB {backup:{…}, …} exit 0/1
```

### ② systemadmin เทียบและกู้บางแถว (PR 3–4, ยังไม่ทำ)
```mermaid
sequenceDiagram
  autonumber
  actor SA as systemadmin
  participant WEB as หน้าเว็บ "สำรองและกู้คืน"
  participant API as core /api/frontend
  participant BR as GAS bridge
  participant FS as Firestore
  SA->>WEB: เปิดหน้า
  WEB->>API: system.backup.list
  API->>BR: backupList
  BR-->>API: ไฟล์ + manifest ล่าสุด
  API-->>WEB: ชุดสำรอง (วันที่, จำนวนแถว/ตาราง, สมบูรณ์?)
  SA->>WEB: เลือกชุด + ตาราง/ค้นทะเบียน → "เทียบ"
  WEB->>API: system.backup.compare (อ่านอย่างเดียว)
  API->>BR: backupRead (ไฟล์ของตารางนั้น) → ตรวจ sha256 กับ manifest
  API->>FS: อ่านแถวปัจจุบันที่ id ตรงกัน
  API-->>WEB: หายไป / ต่างจากตอนนี้ / เหมือนเดิม
  SA->>WEB: เลือกแถว → "กู้" + รหัสผ่าน (ยืนยันซ้ำ)
  WEB->>API: system.backup.restoreRows
  API->>FS: เขียนแถว + แถวที่ผูกกัน (ผู้ติดต่อ, QR, รูป) ใน transaction + vc_change_audit
  API-->>WEB: กู้แล้ว N แถว (audit id)
```

### ③ กู้ทั้งระบบ (PR 5, ยังไม่ทำ)
```mermaid
sequenceDiagram
  autonumber
  actor SA as systemadmin
  participant API as core
  participant JOB as Cloud Run Job restore
  participant BR as GAS bridge
  participant FS as Firestore
  SA->>API: preview(ชุด) → พิมพ์ข้อความยืนยัน → รหัสผ่าน → รหัสทางอีเมล
  API->>JOB: start(run id ใช้ครั้งเดียว)
  JOB->>JOB: ขั้น ① สำรองสภาพปัจจุบันก่อน (ต้อง PASS)
  JOB->>BR: backupRead ทุกไฟล์ของชุด → ตรวจ sha256 ทั้งหมดก่อนเขียน
  JOB->>FS: เขียนแทนทีละตาราง (ไม่แตะ 4 ตารางชั่วคราว) → นับแถวเทียบ manifest
  JOB-->>API: รายงาน (ตัวนับ) + เมลแจ้ง owner
```

## Review (ตรวจแบบก่อนลงมือ)
| # | ความเสี่ยงที่พบ | แก้ในแบบ |
|---|---|---|
| R1 | อ่านทีละตาราง ไม่ใช่ภาพเดียวกันทั้งฐาน (ไม่มี PITR) | รันตี 3:30 ช่วงเงียบ; ขั้นเทียบ/กู้ตรวจแถวที่ผูกกัน; snapshot แบบ readTime เลื่อนไว้ (ทางเลือกที่ยังไม่ทำ) |
| R2 | ชุดเขียนไม่ครบ (bridge ล้มกลางทาง) | manifest เขียนท้ายสุด; ไม่มี manifest = ไม่สมบูรณ์ ห้ามกู้และไม่นับเป็น 1 ใน 14 ชุด |
| R3 | ลบรถถาวรในคืนที่สำรองล้ม | ขั้นลบรถที่อนุมัติรันเฉพาะเมื่อสำรองคืนนั้น PASS (คืนอื่นนับอย่างเดียว) |
| R4 | โควตาอ่านฟรี 50,000/วัน | COUNT ก่อน (ถูกมาก); รวม > 30,000 แถว → ไม่อ่าน ไม่เขียน + เมลแจ้ง |
| R5 | retry แล้วไฟล์ซ้ำ | `backupPut` ทิ้งไฟล์ชื่อซ้ำเดิมเอง (PR 1); http-client ไม่ retry put (ไม่ idempotent) |
| R6 | ตารางใหญ่เกินคำขอ bridge | ตัดไฟล์ทุก ~4 MB (base64 ≈ 5.3 MB < เพดาน 7 MB ของ PR 1) |
| R7 | ไฟล์มีข้อมูลส่วนบุคคล + hash รหัสผ่าน | ไม่สำรอง session; Drive ส่วนตัวไม่แชร์ (PR 1 ตั้ง PRIVATE); แจ้งฝ่ายกฎหมาย (ROPA / PDPA ข้อ 12); ไม่เข้ารหัส (owner รับแล้ว) |
| R8 | ชนิดข้อมูลเพี้ยนตอนกู้ (ปัญหาของ CSV) | JSONL เก็บชนิดครบ; timestamp ติดป้าย `$date`; ชนิดแปลก → ล้มดัง ๆ ไม่เดา |
| R9 | ตารางใหม่ถูกลืม | รายการสำรอง = schema ลบ 4 ตารางชั่วคราว (เทสต์ BK-03 ล็อกไว้) |
| R10 | โหมด DRY_RUN ของ job | นับอย่างเดียว ไม่อ่านเอกสาร ไม่เขียน Drive |
| R11 | เวลา job (task-timeout 900 s) | 30,000 แถว อ่าน < 1 นาที; put ไฟล์ละ ~2–5 s × ~20 ไฟล์ |
| R12 | โฟลเดอร์ยังไม่ตั้ง (ก่อน owner ตั้ง Script Property) | `BACKUP_NOT_CONFIGURED` → สำรอง PARTIAL + เมลแจ้ง; งานล้างอื่นรันต่อ; ลบรถถาวรรอ (R3) |
| R13 | ข้อมูลรั่วใน log / อีเมล | รายงานและอีเมลมีแค่รหัสข้อผิดพลาด + ตัวนับ ไม่มีข้อมูลแถว |

## ข้อเสนอ (แบ่ง PR)
- **PR 1 — bridge ops (ทำแล้ว #468):** `backupPut` / `backupList` / `backupTrash`, โฟลเดอร์แยก, PRIVATE
- **PR 2 — ขั้นสำรองในงานกลางคืน (ทำรอบนี้):**
  - PR 1 รับนามสกุล `.jsonl` (mime `application/x-ndjson`) เพิ่ม
  - store: `scanRaw(table, {after, limit})` อ่านเอกสารดิบเรียงตาม doc id (Firestore SDK)
  - `lib/domain/policies/BackupPolicy.js` — รายการตาราง (จาก schema), ชื่อไฟล์, เข้ารหัส/ถอดรหัส JSONL, เลือกชุดที่จะทิ้ง (ฟังก์ชันล้วน ใช้ร่วมกับฝั่งกู้)
  - `use-cases/nightly-backup.mjs` — ขั้นตอนตาม diagram ①
  - `facade/jobs.mjs` — รันสำรองก่อนงานล้าง; ลบรถถาวรเฉพาะเมื่อสำรอง PASS
- **PR 3 — ดู/ตรวจ/เทียบ (อ่านอย่างเดียว):** bridge `backupRead`; operations `system.backup.list` / `system.backup.compare` (systemadmin); หน้าเว็บ "สำรองและกู้คืน" ส่วนดูและเทียบ; ซ้อมกู้ = ตรวจ sha256 + นับแถวของชุดล่าสุด (ข้อ B2)
- **PR 4 — กู้บางแถว:** `system.backup.restoreRows` + แถวที่ผูกกัน + audit + ยืนยันรหัสผ่าน
- **PR 5 — กู้ทั้งระบบ:** job + ยืนยัน 4 ชั้น + สำรองก่อนเขียนทับ
- PR 3–5 แต่ละ PR ขอ OK ก่อนเริ่ม (เพิ่ม operation / หน้าเว็บ / เขียนข้อมูลจริง)

## สิ่งที่ไม่เปลี่ยน
- API / response ของทุก operation: ไม่เปลี่ยน (PR 2)
- โครงสร้างข้อมูล Firestore และ index: ไม่เปลี่ยน (PR 2 อ่านอย่างเดียว)
- หน้าเว็บ: ไม่เปลี่ยน (PR 2)
- งานล้างคำขอ / ล้างรูป: ไม่เปลี่ยน ลำดับเดิม
- export ไป bucket ตอนกด Init: ไม่เปลี่ยน
- secret: ไม่สร้างใหม่, ไม่แตะ pepper

## พฤติกรรมที่เปลี่ยน
- ทุกคืนมีไฟล์ `.jsonl` ชุดใหม่ในโฟลเดอร์ Drive ของ owner; ชุดที่เก่ากว่า 14 ชุดสมบูรณ์ล่าสุดย้ายไปถังขยะ Drive
- สำรองล้ม → owner ได้อีเมล และงาน JOB รายงาน PARTIAL (GitHub run แดง)
- **ลบรถที่ยกเลิกและอนุมัติแล้วถาวร จะทำเฉพาะคืนที่สำรองสำเร็จ** (คืนอื่นนับอย่างเดียว แล้วทำคืนถัดไป)
- พื้นที่ Drive: ตอนนี้ < 1 MB/ชุด; ที่ 5,000 คันราว 10–40 MB/ชุด (ไม่บีบอัด) × 14 ≈ ≤ 600 MB จาก 15 GB ฟรี

## เทสต์
- เดิมต้องผ่านไม่แก้: `npm run check` (gas), `npm test` (core), `check-file-size`, `gen-system-maps --check`
- ใหม่ (PR 2): **BK-02d** `.jsonl` ผ่าน, mime ndjson · **BK-03** ตารางที่สำรอง = schema − 4 ตารางชั่วคราว · **BK-04** manifest จำนวนแถว + sha256 ตรงกับไฟล์จริง; ถอดรหัส JSONL ได้เอกสารเดิม (รวม `$date`, ภาษาไทย, ซ้อนหลายชั้น) · **BK-04b** ตัดไฟล์เมื่อเกินขนาด · **BK-05** เก็บ 14 ชุดสมบูรณ์ ชุดเก่ากว่าไปถังขยะ; ชุดไม่สมบูรณ์ไม่นับ; น้อยกว่า 14 ไม่ทิ้งอะไร · **BK-06** เกินเพดานอ่าน → ไม่อ่าน ไม่เขียน + เมล · **BK-07** put ล้มกลางทาง → ไม่มี manifest, PARTIAL, เมล, งานล้างอื่นยังรัน, ลบรถถาวรถูกข้าม · **BK-08** DRY_RUN ไม่อ่านเอกสาร ไม่เขียน · **BK-09** ชนิดแปลก → `BACKUP_UNENCODABLE`
- live หลัง deploy: สั่ง job ด้วยมือ 1 ครั้ง → เห็นชุดไฟล์ + manifest ใน Drive → จำนวนแถวใน manifest ตรงกับ Firestore COUNT

## deploy (PR 1 + PR 2 พร้อมกัน — ยังไม่ทำจนกว่า owner ตั้งโฟลเดอร์)
1. owner สร้างโฟลเดอร์ Drive ส่วนตัว (ไม่อยู่ในโฟลเดอร์รูป) → ใส่ ID ลง Script Property `VEHICLE_BACKUP_FOLDER_ID`
2. ไม่มี index ใหม่
3. GAS bridge → core image → Cloud Run Jobs (`deploy-vehicle-jobs.yml`, โหมดเดิม) ตาม deploy chain
4. merge ไม่ deploy เอง (ยกเว้นหน้าเว็บ ซึ่ง PR 2 ไม่แตะ)
- ย้อนกลับ: revert + redeploy; ไฟล์ใน Drive ลบเองได้ ไม่กระทบระบบ

## ทางเลือกที่ยังไม่ทำ
- CSV คั่นด้วย `|` สำหรับเปิดใน Excel — owner เลือก ก. ก่อน; เพิ่มทีหลังได้โดยไม่แตะไฟล์กู้คืน
- snapshot ทั้งฐาน ณ เวลาเดียว (read-only transaction + readTime) — จำกัดเวลา transaction; พิจารณาถ้าข้อมูลโตจนอ่านนาน
- บีบอัด gzip — ข้อมูลยังเล็ก และ owner ต้องการเปิดดูได้
- Firestore PITR / scheduled backup / export รายคืนไป bucket — มีค่าใช้จ่าย
- เข้ารหัสไฟล์สำรอง — ต้องมี secret ใหม่ และกุญแจหาย = ไฟล์ใช้ไม่ได้; ทบทวนถ้าฝ่ายกฎหมายกำหนด

## สิ่งที่ owner ต้องทำ
- (ตอน deploy) สร้างโฟลเดอร์ Drive ส่วนตัว + ตั้ง Script Property `VEHICLE_BACKUP_FOLDER_ID`
- อนุมัติ PR 3 (ดู/เทียบ) เมื่อ PR 2 เสร็จ
