# บรีฟ v2: แยก 2 use case — ล้างข้อมูลทดสอบ (UC-ADMIN-04) และ Init ระบบก่อนใช้งานจริง (UC-ADMIN-05)

**สถานะ:** ร่างเพื่อขออนุมัติ — ยังไม่เขียนโค้ด · 29 พ.ย. 2569 · v2 หลังรีวิวอิสระ (ผลรีวิวในข้อ 11)
owner: "ยืนยันว่าจะทำเป็น 2 use case … วิเคราะห์วางแผนออกแบบและเขียนซีเควนซ์ไดอะแกรม จากนั้นรีวิว บรีฟงานและข้อเสนอแนะ"

## 1. ปัญหาตอนนี้
- ปุ่มรีเซ็ตตัวเดียว (`system.reset.*`, `backend/core/src/use-cases/system-reset.mjs`) ใช้ทั้ง "ล้างข้อมูลทดสอบ" และ "เริ่มระบบจริง"
  ต่างกันแค่ตัวเลือก `keepUsers` — ติ๊กพลาดครั้งเดียวลบบัญชีทั้งหมด และอยู่รวมใน UC-ADMIN-03
- นิยาม init ของ owner (25 พ.ย.: "init database คงไว้แต่ ตารางที่เป็น master") มีแค่ในสคริปต์รันในเครื่อง
  `backend/gas/scripts/purge-synthetic-residue.mjs --init` (SA key บนเครื่อง ไม่มี workflow ไม่มีการสำรอง)
- ไม่มีอะไรกันไม่ให้ปุ่มรีเซ็ตถูกใช้หลังเริ่มใช้งานจริง นอกจากสวิตช์ `P6VC_SYSTEM_RESET`
  ซึ่ง deploy ทุกครั้งตั้งกลับจาก repo variable (`deploy-vehicle-core.yml:100`) — ปิดด้วยมือแล้วถูกเปิดกลับได้
- DEV และข้อมูลจริงอยู่ใน Firestore `(default)` เดียวกัน

## 2. ข้อเสนอ

| | UC-ADMIN-04 ล้างข้อมูลทดสอบ | UC-ADMIN-05 Init ระบบก่อนใช้งานจริง |
|---|---|---|
| ผู้กระทำ | SYSTEM_ADMIN (ปุ่มในหน้าเว็บ) | owner ผ่าน GitHub Actions — **ไม่มีปุ่มในหน้าเว็บ** |
| ทางเข้า | `system.reset.preview/execute` (มีแล้ว, paged 0.9.76) | Cloud Run Job `system-init` (PREVIEW = อ่านอย่างเดียว / APPLY) |
| เก็บไว้ | master + ผู้ใช้/หน่วยงานทั้งหมด | master + admin ตัวจริง 1 บัญชี (ระบุ user id) + หน่วยงานของ admin **รวมสายบังคับบัญชาขึ้นไป** + หน่วยงานจริง |
| ลบเพิ่ม | — | บัญชีทดสอบ, หน่วยงานทดสอบ (`P6VC*`, `CR probe*`), แถวค้างใน `vc_settings` (เช่น `system_reset_progress`) |
| สำรองก่อน | ไม่บังคับ | **บังคับ** — job ปฏิเสธ APPLY ถ้าไม่ได้รับ URI ของ export ที่สำเร็จ |
| ยืนยัน | `RESET P6VC` + รหัสผ่าน | `INIT_P6VC_ONCE` + admin user id + **digest ของชุดที่เก็บ** + run label ใหม่ |
| ระหว่างทำ | — | ล็อก `system_init_in_progress` → `system.reset.*` ปฏิเสธ |
| หลังทำ | สวิตช์ยังเปิด | marker `system_initialized` (มี URI สำรอง) + ปิดสวิตช์ทันทีด้วย `gcloud run services update` |
| ทำซ้ำ | ได้ (เฉพาะก่อน init) | ไม่ได้ — marker กัน |

**กฎถาวรหลัง init:** มี marker หรือ lock → `system.reset.*` ตอบ `OPERATION_DISABLED` ทันทีที่ต้นฟังก์ชัน
(ทั้ง preview และ execute รวมถึง execute ที่กำลัง "ทำต่อ") แม้สวิตช์ถูกเปิดกลับ

### ลำดับ PR (แต่ละ PR ขอ OK แยก)
- **PR 1 — เอกสาร:** UC-ADMIN-04 (ย้าย `system.reset.*` ออกจาก UC-ADMIN-03) + UC-ADMIN-05 พร้อม spec + sequence;
  validator รองรับ use case แบบ job ด้วยฟิลด์ `jobs` (owner ยืนยันให้เป็น 2 use case — ไม่ใช่แค่ ADR/runbook)
- **PR 2 — core:** guard ต้นฟังก์ชัน reset (marker + lock); job `system-init` (พอร์ตกฎ `classifyInit` เดิม + สายบังคับบัญชา
  ของหน่วยงาน admin; ลบเป็นชุดแบบวนธรรมดา — job ไม่มีขีดจำกัด 60 วินาที จึงไม่ต้องใช้กลไก "ทำต่อ"); Drive `trashAll` วนจน `more:false`;
  เทสต์ครบ
- **PR 3 — workflow + การตั้งค่า GCP:** `system-init-job.yml` (typed approval → export → ตรวจ SUCCESSFUL → APPLY พร้อม URI →
  ปิดสวิตช์ → PREVIEW ซ้ำเป็นการอ่านกลับ); bucket ส่วนตัว + อายุไฟล์ + สิทธิ์ IAM; timeout 1,800 s / 60 นาที
- **(ตัดสินแยก)** ฐานข้อมูลทดสอบแยก — ดูข้อ 7.4

## 3. Sequence — UC-ADMIN-04 ล้างข้อมูลทดสอบ

```mermaid
sequenceDiagram
  autonumber
  actor Admin as SYSTEM_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Reset as use-cases/system-reset.mjs
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive)
  Admin->>FE: ตั้งค่าระบบ → ล้างข้อมูลทดสอบ
  FE->>Core: system.reset.preview(keepUsers=true, keepCampaigns)
  Core->>Core: Session check, require system.reset, switch P6VC_SYSTEM_RESET on
  Reset->>DB: Read marker system_initialized and lock system_init_in_progress
  alt Initialized or init running
    Core-->>FE: OPERATION_DISABLED (never touches live data)
  else DEV, not initialized
    Reset->>DB: ONE round of COUNTs per table
    Core-->>FE: Counts to delete / keep, plan digest, phrase
    Admin->>FE: Type RESET P6VC + password
    loop Until the plan is done (about 35 s per call)
      FE->>Core: system.reset.execute(phrase, password, digest)
      Reset->>DB: Check marker and lock again (also when resuming)
      Reset->>DB: Delete chunks of 400 (keep master, users, organizations, own session)
      Reset->>DB: Save progress in vc_settings
      Core-->>FE: deleted so far, more true or false
    end
    Reset->>Bridge: trashAll (Drive trash, 30-day undo)
    Reset->>DB: ONE SYSTEM_RESET audit row
    Core-->>FE: Deleted counts, Drive status
  end
```

## 4. Sequence — UC-ADMIN-05 Init ระบบก่อนใช้งานจริง

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Owner (GitHub Actions)
  participant WF as system-init-job.yml
  participant GCS as Cloud Storage backup (private, set lifetime)
  participant Job as Cloud Run Job system-init
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive)
  participant Run as Cloud Run p6vc-core
  Owner->>WF: Run PREVIEW (admin user id)
  WF->>Job: Execute PREVIEW (read only)
  Job->>DB: Read marker, users, organizations, vc_settings keys, COUNTs
  alt Already initialized
    Job-->>Owner: SYSTEM_ALREADY_INITIALIZED
  else Admin id not an ACTIVE SYSTEM_ADMIN
    Job-->>Owner: INIT_ADMIN_INVALID
  else Plan ready
    Job-->>Owner: Counts, organizations kept / deleted by name (warns on a kept org whose parent goes), settings keys, keep-set digest
  end
  Owner->>Owner: Review the dry run, accept the audit-trail loss (the export is the record)
  Owner->>WF: Run APPLY (INIT_P6VC_ONCE, admin user id, keep-set digest, new run label)
  WF->>WF: Check typed approval and inputs
  WF->>GCS: gcloud firestore export (whole database)
  WF->>WF: Wait for the export operation, require SUCCESSFUL
  alt Export not successful
    WF-->>Owner: STOP, nothing deleted
  else Export successful
    WF->>Job: Execute APPLY with the backup URI
    Job->>DB: Claim lock system_init_in_progress (refuse if marker or another lock)
    Job->>DB: Re-plan, keep-set digest must equal the preview, label never used
    loop Chunks of 400 until every planned table is empty of non-kept rows
      Job->>DB: Delete (keep master, the admin + its roles and identities, its organization chain, real organizations)
    end
    loop Until Drive reports more false
      Job->>Bridge: trashAll photos (Drive trash)
    end
    Job->>DB: Marker system_initialized (backup URI, label, admin) + ONE SYSTEM_INIT audit row, release lock
    Job-->>WF: Report counts only
    WF->>Run: gcloud run services update P6VC_SYSTEM_RESET=DISABLED (no redeploy)
    WF->>Job: Execute PREVIEW again as the read-back
    Job-->>Owner: Initialized, nothing left to delete, backup URI
  end
```

## 5. สิ่งที่ไม่เปลี่ยน
- API 64 operation: **ไม่เปลี่ยน** (UC-04 ใช้ `system.reset.*` เดิม; UC-05 เป็น job ไม่มี API)
- schema, index, ข้อมูล master: **ไม่เปลี่ยน** (marker/lock เป็นแถวใน `vc_settings`)
- หน้าเว็บ: **ไม่เปลี่ยน**
- UC-04 ก่อน init: **ไม่เปลี่ยน** — ACTOR-SYSTEM-RESET, N1A-09/10/11 ต้องผ่านเหมือนเดิม

## 6. พฤติกรรมที่เปลี่ยน (ต้องได้ OK)
- เมื่อมี marker หรือ lock: `system.reset.*` ตอบ `OPERATION_DISABLED` ถาวร
- job ใหม่ที่ลบข้อมูลถาวร (ต้องพิมพ์ยืนยัน + export สำเร็จก่อน)
- bucket Cloud Storage ใหม่สำหรับไฟล์สำรอง (ค่าใช้จ่ายน้อยมาก) + สิทธิ์ IAM สำหรับ export
- init ลบ `vc_change_audit` ทั้งหมด แม้นโยบาย log กำหนดให้ประวัติการแก้ไขเก็บอย่างน้อย 365 วัน (`LogPolicy.js:23`)
  — ประวัติช่วงทดสอบจะอยู่ในไฟล์ export แทน

## 7. ประเด็นที่ owner ต้องตัดสิน (ก่อน APPLY — ไม่ต้องตอบตอนนี้ทั้งหมด)
1. **ประวัติการแก้ไขช่วงทดสอบ** ยอมให้ลบได้ (เก็บไว้ในไฟล์สำรองแทน) — เสนอ: ยอม
2. **แคมเปญ** ลบทั้งหมด (เสนอ) หรือเก็บไว้
3. **อายุไฟล์สำรอง** — เสนอ 90 วันแล้วลบอัตโนมัติ (มีรหัสผ่านแบบแฮชและข้อมูลติดต่อทดสอบ)
4. **live test หลัง go-live** — ต้องมีฐานข้อมูลทดสอบแยก มิฉะนั้นต้องหยุด live test (ไม่ให้ข้อมูลทดสอบปนข้อมูลจริง)
5. **หน่วยงานจริง** ตัดตามชื่อทดสอบ + เก็บสายบังคับบัญชาของ admin — owner ตรวจรายชื่อใน PREVIEW ก่อน APPLY

## 8. เทสต์
- คงเดิม: ACTOR-SYSTEM-RESET, N1A-09/10/11, core 183, spec 914, web 318, E2E 31
- ใหม่: RESET-G1 marker → preview/execute/execute-ที่ทำต่อ = OPERATION_DISABLED · RESET-G2 lock → เหมือนกัน ·
  INIT-01 PREVIEW ไม่เขียนเลย · INIT-02 APPLY ไม่มี backup URI → ปฏิเสธ · INIT-03 digest ของชุดที่เก็บไม่ตรง → ปฏิเสธ ·
  INIT-04 เก็บเฉพาะ master + admin (บทบาท/identity) + สายหน่วยงาน + หน่วยงานจริง · INIT-05 รันซ้ำ → SYSTEM_ALREADY_INITIALIZED ·
  INIT-06 Drive วนจนครบ · INIT-07 label ซ้ำ → ปฏิเสธ
- live: PREVIEW บน DEV (อ่านอย่างเดียว); APPLY จริงเฉพาะวัน go-live

## 9. deploy
- PR 1 docs: merge → Pages อัตโนมัติ
- PR 2 core: deploy chain (GAS bridge → pin → core → jobs) + live full test
- PR 3 workflow: merge อย่างเดียว ไม่รัน; การตั้งค่า bucket/IAM ทำครั้งเดียวพร้อม PR นี้ (ผมทำผ่าน Console) — รัน APPLY จริงเฉพาะเมื่อ owner สั่ง
- ย้อนกลับ: PR 2 revert + redeploy; การ init เองย้อนได้ด้วย import ไฟล์สำรอง (รูปใน Drive กู้ได้ภายใน 30 วันเท่านั้น)

## 10. ทางเลือกที่ยังไม่ทำ
- ปุ่ม init ในหน้าเว็บ — ไม่ทำ (งานครั้งเดียวที่ลบบัญชีทั้งหมด)
- engine ลบกลางใช้ร่วมกันระหว่าง UC-04/05 — ไม่ทำ (job ไม่มีขีดจำกัดเวลา ใช้ loop ธรรมดาพอ)
- เปิด PITR ถาวร — เลื่อนไปพร้อมการตัดสิน backup ก่อนข้อมูลจริง (VC-ADR-058)

## 11. ผลรีวิวอิสระ (v1 → v2) — สิ่งที่แก้
| # | ข้อพบ | แก้ใน v2 |
|---|---|---|
| 1 | ปิดสวิตช์ด้วย repo variable ทำจาก workflow ไม่ได้ และ deploy ครั้งถัดไปเปิดกลับ | ปิดด้วย `gcloud run services update` + owner ลบ repo variable เอง; marker คือตัวกันถาวร |
| 2 | ตรวจ marker เฉพาะตอนวางแผน ถูกข้ามได้ตอน "ทำต่อ" | ตรวจที่ต้นฟังก์ชันทุกครั้ง |
| 3 | digest จากจำนวนแถว — ระหว่าง preview กับ apply มี log ใหม่เกิดเสมอ → stale ทุกครั้ง | digest จากชุดที่เก็บ (admin id, หน่วยงานที่เก็บ, key ของ settings) |
| 4 | กฎหน่วยงานตามชื่อไม่ดู parent | เก็บสายบังคับบัญชาของหน่วยงาน admin + เตือนใน preview |
| 5 | `vc_settings` เก็บทั้งตาราง แถวค้างจากช่วงทดสอบรอด | ลบแถวค้าง + แสดง key ใน preview |
| 6 | Drive `trashAll` หยุดที่ 25 วินาที (`DrivePhotos.js:37`) | วนจน `more:false` |
| 7 | job ไม่ได้ต่อ media bridge, timeout สั้นไป | ต่อ bridge, timeout 1,800 s / 60 นาที |
| 8 | export ต้องมี bucket + IAM และตรวจสถานะ SUCCESSFUL | ใส่ใน PR 3 |
| 9 | guard การสำรองอยู่แค่ใน workflow — รัน job ตรงข้ามได้ | job ปฏิเสธ APPLY ถ้าไม่มี backup URI |
| 10 | ไม่มีอะไรกัน UC-04 ระหว่าง init | lock `system_init_in_progress` |
| 11 | ลบประวัติการแก้ไขขัดกับนโยบาย log 365 วัน | ให้ owner ยอมรับ (ข้อ 7.1) โดยมีไฟล์สำรองเป็นหลักฐาน |
| — | ผู้รีวิวเสนอให้ init เป็น ADR + runbook แทน use case | **ไม่ทำตาม** — owner ยืนยัน 2 use case; ขยาย validator ให้รองรับ use case แบบ job (เล็ก) |
