# รีวิวโครงสร้างฐานข้อมูล (Firestore `(default)`) — 30 พ.ย. 2569

**owner:** "จงรีวิว โครงสร้างของฐานข้อมูล"

**แหล่งที่ตรวจ:**
- schema: [SchemaRepository.js](../../backend/core/src/lib/domain/ports/SchemaRepository.js) — 25 ตาราง
- index: [firestore-indexes.v1.json](../../contracts/firestore-indexes.v1.json) — 38 index
- TTL / ไม่ทำดัชนี: [firestore-field-config.v1.json](../../contracts/firestore-field-config.v1.json)
- ใครอ่าน/เขียนตารางไหน: [DATA_ACCESS_MAP.md](../generated/DATA_ACCESS_MAP.md)
- โค้ดที่เกี่ยวข้อง

**สถานะ:** รีวิวเท่านั้น — ยังไม่แก้อะไร

## 1. ภาพรวม 25 ตาราง

| กลุ่ม | ตาราง | หมายเหตุ |
|---|---|---|
| รถ | `vc_vehicles`, `vc_vehicle_contacts`, `vc_vehicle_photos`, `vc_qr_tokens` | รถมี `version` กันเขียนทับกัน; 12 composite index (หน้าค้น/กรองรถ) |
| คำขอ | `vc_registration_requests`, `vc_change_requests`, `vc_campaigns`, `vc_photo_staging` | ใบสมัครเก็บเป็น JSON ก้อนเดียว (`application_json`) |
| ผู้ใช้/สิทธิ์ | `vc_users`, `vc_user_roles`, `vc_user_permissions`, `vc_user_identities`, `vc_sessions`, `vc_roles`, `vc_role_permissions` | สิทธิ์ของบทบาทอยู่ในโค้ด (`ROLE_PERMISSIONS`) ไม่ใช่ในตาราง |
| หน่วยงาน | `vc_organizations` | มี `parent_id` (สายบังคับบัญชา) |
| ข้อมูลหลัก | `vc_reference_values`, `vc_settings` | จังหวัด ยี่ห้อ สี ค่าตั้งระบบ |
| ประวัติ | `vc_lookup_audit`, `vc_change_audit`, `vc_security_events` | มี TTL (`expire_at`) ลบเองตามระยะเก็บ |
| ระบบ | `vc_idempotency`, `vc_operation_journal`, `vc_retention_jobs`, `vc_migration_journal` | กันส่งซ้ำ, กู้งานค้าง, งานลบตามระยะเวลา |

## 2. สิ่งที่ดีแล้ว (คงไว้)
- **ไม่เก็บ token เป็นตัวจริง:** token ของ session, แคมเปญ และ QR เก็บเป็น digest สำหรับตรวจสอบ; รหัสผ่านเป็น hash + pepper ([VC-ADR-048](../DECISION_LOG.md))
- **ช่องข้อความยาวและช่องลับไม่ทำดัชนี** (10 ช่อง เช่น `password_hash`, `application_json`, `access_json`) → ถูกและเร็วกว่า
- **ประวัติ 6 ตารางมี TTL** — Firestore ลบเองตามวันหมดอายุ ไม่ต้องมีงานลบ ไม่มีค่าอ่าน
- **ข้อมูลผู้ใช้น้อยที่สุด:** ไม่มีอีเมล / เบอร์ / เลขบัตรของเจ้าหน้าที่ (ตรงหลัก PDPA เก็บเท่าที่จำเป็น)
- **กันเขียนทับกัน:** รถและรูปมี `version`; คำขอที่ทำซ้ำได้มี `vc_idempotency`
- **การลบตามระยะเวลา:** ลบรถพร้อมผู้ติดต่อ รูป QR คำขอ แต่เก็บประวัติไว้เป็นหลักฐาน ([photos-retention-audit.mjs:94](../../backend/core/src/use-cases/photos-retention-audit.mjs))

## 3. ข้อค้นพบ

| # | ระดับ | พบอะไร (หลักฐาน) | ข้อเสนอ | ค่าใช้จ่าย |
|---|---|---|---|---|
| D1 | **สูง (PDPA)** | **ใบสมัครที่ถูกปฏิเสธ** เก็บชื่อ เบอร์ และรายละเอียดผู้สมัครใน `application_json` ไปตลอด — การลบตามระยะเวลาลบเฉพาะคำขอที่ผูกกับรถที่ถูกลบ ([photos-retention-audit.mjs:94](../../backend/core/src/use-cases/photos-retention-audit.mjs)); ใบที่ไม่เคยเป็นรถไม่มีงานลบ | กำหนดระยะเก็บใบสมัครที่ปฏิเสธ (เช่น 90 วัน) แล้วใช้ TTL ลบเอง — **ต้องให้นักกฎหมายกำหนดระยะ** | ลดพื้นที่ |
| D2 | กลาง (ค่าใช้จ่าย) | ตารางประวัติที่มีแถวมากที่สุด (`vc_lookup_audit`) **ทำดัชนีทุกช่องอัตโนมัติ** (Firestore ทำให้ทุกช่องที่ไม่ได้ยกเว้น) — `correlation_id`, `result`, `actor_id`, `created_at` ไม่เคยใช้ค้น (ค้นด้วย `vehicle_id` + `_seq` และนับด้วย `lookup_source`) | เพิ่มช่องที่ไม่ใช้ค้นใน indexExemptions → เขียนประวัติ 1 แถว อัปเดตดัชนีน้อยลง ~4 รายการ | ลดค่าเขียน/พื้นที่ประวัติ |
| D3 | กลาง (ค่าใช้จ่าย) | index คู่ ขึ้น/ลง ของช่องเดียวกัน 3 คู่ (`vc_users status+_seq`, `vc_lookup_audit vehicle_id+_seq`, `vc_change_audit entity_id+_seq`) — ทุกการเขียนต้องอัปเดตทั้งคู่; คำค้นแบบ `list` ใช้ขาขึ้น แบบ `newest` ใช้ขาลง ([FirestoreStore.js:27,31](../../backend/core/src/lib/infrastructure/persistence/firestore/FirestoreStore.js)) จึง**อาจใช้ทั้งคู่จริง** | **ต้องตรวจทุกคำค้นของ 3 ตารางนี้** — ลบเฉพาะ index ที่พิสูจน์ได้ว่าไม่มีคำค้นใช้ (ลบ index ไม่กระทบข้อมูล; ถ้าลบผิด คำค้นนั้นจะล้ม จึงต้องมีเทสต์จริงก่อน) | ลดค่าเขียน |
| D4 | ต่ำ (ความเข้าใจ) | ตารางที่ไม่มีโค้ดใดอ่าน/เขียน: `vc_roles`, `vc_role_permissions` (สิทธิ์อยู่ในโค้ด), `vc_migration_journal` | ลบออกจาก schema และ ER diagram (ไม่มีข้อมูลให้ลบ) เพื่อไม่ให้คนเข้าใจผิดว่า \"ตารางว่าง = ข้อมูลหาย\" | 0 |
| D5 | ต่ำ (ความปลอดภัย) | เก็บตัวจริงคู่กับ digest: `vc_qr_tokens.qr_token` (พิมพ์ QR ซ้ำ, VC-ADR-032), `vc_campaigns.campaign_token` (แชร์ลิงก์ซ้ำ) — คนอ่านฐานข้อมูลได้จะได้ลิงก์ไปด้วย | **คงไว้** (QR ติดอยู่บนรถอยู่แล้ว ลิงก์แคมเปญหมดอายุ/เพิกถอนได้); บันทึกเป็นความเสี่ยงที่ยอมรับใน DPIA | 0 |
| D6 | ต่ำ (ความปลอดภัย) | `vc_vehicle_contacts.phone_e164` ทำดัชนีอัตโนมัติ แต่ไม่มีคำค้นด้วยเบอร์ | เพิ่มใน indexExemptions (เบอร์ไม่อยู่ในดัชนีเลย) | ลดเล็กน้อย |
| D7 | ต่ำ (ความเข้าใจ) | ชื่อช่องไม่ตรงกัน: `vc_users.org_id` กับ `organization_id` ในตารางอื่น | **ไม่แก้** (ต้องย้ายข้อมูล เสี่ยงกว่าประโยชน์) — ระบุใน schema | 0 |
| D8 | ข้อสังเกต (งาน A) | ไม่มี IP / user id ในประวัติล็อกอิน; ไม่มี index ค้นประวัติตาม \"ผู้ใช้\" (เช่น เจ้าหน้าที่ X ดูรถคันไหนบ้าง) | IP + user id = PR A (บรีฟ v4 หัวข้อ 12); **ไม่เพิ่ม index ตามผู้ใช้** (ตารางนี้เขียนบ่อย) — ถ้ามีหนังสือขอข้อมูลจากเจ้าหน้าที่ ใช้งานอ่านอย่างเดียวแบบสแกนครั้งคราว (นานๆ ครั้ง ถูกกว่า index ถาวร) | 0 |
| D9 | ข้อสังเกต | วันเวลาเก็บเป็นข้อความ ISO (`created_at`) ส่วน TTL ใช้ `expire_at` แบบ timestamp แยก | คงไว้ — สม่ำเสมอทั้งระบบ | 0 |

## 4. ข้อเสนอรวม (ถ้าอนุมัติ จะใส่เป็น PR แยก หรือรวมกับ PR A ซึ่งแก้ field config อยู่แล้ว)
1. **D2 + D6** (ยกเว้นดัชนีช่องที่ไม่ใช้ค้น) — รวมกับ PR A ได้ เพราะแก้ไฟล์เดียวกัน (`firestore-field-config.v1.json`) และ deploy ก่อน backend เหมือนกัน
2. **D3** ตรวจและลบ index ที่ไม่ใช้ — PR เล็กแยก (ต้องพิสูจน์ด้วยโค้ดว่าไม่มีคำค้นใช้)
3. **D4** ลบตารางที่ไม่ใช้ออกจาก schema/เอกสาร — PR เอกสารเล็ก → **ทำแล้ว (PR C2, VC-ADR-067)**; D2/D6 → PR A (VC-ADR-064), D1 → PR A2 (VC-ADR-065), D3 → PR C1 (VC-ADR-066)
4. **D1** ระยะเก็บใบสมัครที่ถูกปฏิเสธ — รอนักกฎหมายกำหนดระยะ แล้วค่อยทำ (TTL)
5. **D5, D7, D9** — คงไว้ บันทึกเหตุผล
