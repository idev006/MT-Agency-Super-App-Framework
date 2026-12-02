# P6 Vehicle Contact — Policy / Workflow / SOP Review

**Last updated (git):** 2026-11-16 · **Current state:** [CURRENT_DELIVERY_STATUS.md](CURRENT_DELIVERY_STATUS.md)

**3 Nov 2026 — Draft for command and field review**

> **2026-12-02:** step-by-step SOPs per event for the current system (public registration, review, status enquiry) are in [sop/README.md](sop/README.md); this file stays the policy draft.

## Core policy
รถทุกคันที่เข้าพื้นที่ต้องมีผู้รับผิดชอบหรือผู้ประสานงานที่ติดต่อได้. มี QR ให้สแกน; ไม่มี QR ให้ค้นทะเบียนซึ่งต้องมีข้อมูลบันทึกไว้ก่อน. สติกเกอร์ไม่ใช่สิทธิ์เข้าออก.

## Roles
Policy owner: อนุมัติเกณฑ์; Project owner: ดูแลทะเบียน; Unit coordinator: ตรวจข้อมูล/ติดตาม; QR issuer: ออกหรือเพิกถอน; Gate guard: ลงทะเบียนรถไม่มี QR และคืนบัตร; Patrol guard: สแกน ค้นและติดต่อ; IT: ควบคุมสิทธิ์; Legal/DPO: ตรวจฐานกฎหมายและ ROPA.

## Operational flow
A. **Register:** ผู้ใช้รถส่งข้อมูล → ผู้ประสานงานตรวจ → ออก QR และสีตามเกณฑ์ → ทดสอบสแกน → ติดรถ.
B. **Entry with QR:** รปภ. ตรวจตามหลักเกณฑ์; สแกนเมื่อจำเป็น; QR ไม่ตรงทะเบียนให้ค้นทะเบียนและส่งเจ้าภาพ.
C. **Entry without QR:** แยกผู้มาติดต่อออกจากบุคลากรที่ต้องติด QR; บันทึกทะเบียน จังหวัด ผู้ประสานงาน → ออกบัตรผ่านที่มีเลขกำกับ. บุคลากรประจำที่ยังไม่มี QR ต้องบันทึกสาเหตุและระยะเวลาแก้ไข.
D. **Vehicle obstructing:** รปภ. สแกน QR หรือค้นทะเบียน/จังหวัด → ยืนยันรถ → เห็นช่องทางติดต่อเฉพาะผู้มีสิทธิ์ → โทร → ติดตามการเคลื่อนย้าย. หากค้นไม่พบให้ประสานจุดเข้า; หากโทรไม่ติดให้ประสานผู้ติดต่อสำรอง/ผู้รับผิดชอบพื้นที่.
E. **Exit:** รถใช้บัตรชั่วคราวคืนบัตรและปิดรายการ. บัตรสูญหายบันทึกเหตุและส่งต่อ; ห้ามเรียกค่าปรับโดยไม่มีอำนาจ.
F. **Maintenance:** แก้เบอร์ เปลี่ยนรถ เพิกถอน QR ที่ผิด/สูญหาย ออกใหม่และติดตามข้อมูลหมดอายุ.

## Event exceptions
| เหตุการณ์ | ขั้นตอนแรก | ผู้รับช่วง |
|---|---|---|
| QR เสีย | ค้นทะเบียน | ผู้ออก QR |
| QR ไม่ตรงคัน | ตรวจทะเบียน/จังหวัดและหยุดใช้ QR นั้น | หน่วยเจ้าภาพ |
| ผู้มาติดต่อไม่มี QR | ลงทะเบียนและออกบัตร | รปภ. จุดออก |
| รถประจำไม่ติด QR | สอบเหตุ ให้ขั้นตอนชั่วคราวที่ได้รับอนุมัติ | ผู้ประสานงานหน่วย |
| ทะเบียนค้นไม่พบ/ซ้ำ | ตรวจจังหวัด/รายการเข้าที่ยังเปิด | รปภ. จุดเข้า/เจ้าภาพ |
| โทรไม่ติด | ช่องทางสำรองและส่งต่อ | ผู้รับผิดชอบพื้นที่ |
| ระบบล่ม | SOP กระดาษและประสานหน้างาน | IT/เจ้าภาพ |
| รถฉุกเฉิน | อำนวยความปลอดภัยและภารกิจตามอำนาจ | ผู้รับผิดชอบพื้นที่ |

## Policy updates
สีสติกเกอร์แดง พล.ต.ต.ขึ้นไป; น้ำเงิน พ.ต.ต.–พ.ต.อ.; เขียว ร.ต.ต.–ร.ต.อ.; เหลือง ส.ต.ต.–ด.ต.; ม่วงผู้พักอาศัยร่วมและชมพูประชาชนทั่วไป **สมัครใจ ไม่บังคับมี QR**. กลุ่มประจำทั่วไปใช้ 5×5 ซม.; พล.ต.ต.ขึ้นไป 8×8 ซม. ขนาด/สีไม่ให้สิทธิ์พิเศษโดยอัตโนมัติ. การเก็บค่าธรรมเนียมสมัครใจยังทำไม่ได้จนกว่ามีอำนาจตามกฎหมายและอนุมัติจริง.

## Privacy and quality gates
ก่อนเก็บข้อมูลจริงต้องตรวจฐานกฎหมายรายกิจกรรม, ROPA, Privacy Notice, Consent เฉพาะจำเป็น, อายุเก็บข้อมูล, สิทธิ์ผู้ดูเบอร์และขั้นตอนเหตุรั่วไหล. QR เป็น opaque identifier ไม่บรรจุ PII. ต้องทดสอบทุกเหตุการณ์กับ รปภ. จริงและผู้มีอำนาจรับรองก่อนใช้.

**Draft only.** No legal, DPO, field or executive sign-off is implied.

## Phase scope correction — 3 Nov 2026 (latest user direction)
**PHASE 1: NO CARD EXCHANGE.** The first rollout will **not** exchange, issue, retrieve or track temporary gate passes for vehicles lacking QR stickers. This supersedes earlier Phase-1 wording about numbered passes and pass-return workflows. Prior pass-exchange procedures in this document are preserved for **future-phase planning only**, not Phase-1 SOP.

**Phase-1 operational proposal:** pre-register regular staff vehicles; issue QR where required; guards use QR scan or plate/province lookup when a contact is needed. Co-residents and general public are not obliged to acquire QR. For no-QR/no-record cases, guards follow an approved human coordination/escalation procedure (gate officer / relevant unit / site duty supervisor); do not invent a contact or pretend that lookup always succeeds. A lightweight contact note may be evaluated separately subject to policy approval, minimization and PDPA review; **do not implement mandatory pass exchange or an unapproved visitor-tracking system**.

**PHASE 2 (future optional):** temporary visitor pass exchange, full visit lifecycle/entry-exit tracking, and return/lost-pass SOP can be reconsidered after Phase-1 evaluation and command approval.

**Presentation rule:** posters, executive reports, SOP diagrams and budget for current approval must show Phase 1 only, with Phase 2 clearly marked as future optional. No gate card icons or mandatory pass process in Phase-1 workflow. Keep the policy aspiration 'all vehicles contactable' distinct from field-tested coverage.

## Phase-1 implementation clarification — optional future module (3 Nov 2026)
Latest instruction: **Visitor pass exchange may be designed and developed in advance, but MUST remain disabled in Phase 1.** Therefore the previous “Phase 1: no card exchange” decision applies to **operations/activation**, not a blanket prohibition on engineering work.
- Phase-1 enabled: approved regular vehicle registration, QR issuance, authorized QR scanning, and plate/province contact lookup.
- Future-ready but Phase-1 **OFF**: visitor pass issuance/exchange, return/lost-pass workflow, and entry/exit visit lifecycle. Implementation may be prepared or tested with synthetic data in isolated non-production environments.
- Use modular design plus server-side feature authorization; an invisible UI button is insufficient. Do not auto-collect visitor/pass data in Phase 1, expose disabled APIs, or require guard pass-exchange steps.
- Activation in a later phase requires separate command approval, operating SOP, guard training, security and PDPA review, field acceptance and explicit enablement. Future-phase designs should not be presented as current operations.
- Posters pending approval: show **Phase 1 current workflow without card exchange**; optionally place a clearly labeled future-capability note in roadmap only.
