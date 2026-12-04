# UC-ADMIN-13 — One user's activity history (ประวัติการใช้งานรายบุคคล)
**Status:** BUILT; OFFLINE_VERIFIED; LIVE_PROOF_OPEN — PR 1 (backend 0.9.130) live 2026-12-04; PR 2 (PDF report) live 2026-12-04 (backend 0.9.131; Thai labels for every change code 0.9.132); the three questions + the whole IP live 2026-12-04 (backend 0.9.133); PR 3 (screen) live 2026-12-05 (FE 0.9.81, #527)
**Actor:** a SYSTEM_ADMIN (permission `audit.read`), in the web app (PR 3). Subject: any user account.

## 1. Authority and scope
- Decision VC-ADR-090; owner 2026-12-04: "ขอประวัติการใช้งาน ของ xxxx เช่น ล็อกการใช้งาน และ สืบค้นข้อมูลรถ แสกน QR รถ" → "ผมหมายถึง ระบบต้องรองรับ usecases แบบนั้น ของ role systemadmin" → "การเตรียมล็อก ต้องง่าย ครบถ้วน โดยทำเป็น pdf"; brief `docs/briefs/BRIEF_USER_ACTIVITY_HISTORY_20261204.md` — owner: "ทำบรีฟ UC-ADMIN-13 ต่อ".
- Operations: `audit.userActivity` (`VC-AUDIT-003`, PR 1); `audit.userActivityReport` (`VC-AUDIT-004`) and `audit.verifyActivityReport` (`VC-AUDIT-005`) (PR 2); `audit.vehicleAccessReport` (`VC-AUDIT-006`, 0.9.133).
- The questions a report answers (owner 2026-12-04): "1. ใครค้นรถคันนี้บ้าง ตามห้วงวันเวลาที่กำหนด 2. คนนี้ค้นรถอะไรบบ้าง ตามห้วงวันเวลาที่กำหนด 3. คนนี้เข้ามาในระบบเมื่อใดบ้าง ตามห้วงวันเวลาที่กำหนด *ip ขอเป็น ipv4" → 1 = `audit.vehicleAccessReport`, 2 = the user report with `kinds: [LOOKUP]`, 3 = with `kinds: [LOGIN]`. IP: most phones reach the system over IPv6, which has no IPv4 to convert to; owner: "ในรายงานจะแสดงตามจริง และบอกด้วยว่าเป็น IPv4 หรือ IPv6 ดีมาก เอาตามนั้น" — every IP is printed whole with its kind, never shortened. PR 3 the tab "ประวัติการใช้งาน".
- Not in scope: what is logged and for how long (LogPolicy, unchanged); the request of a government agency (BRIEF_LEGAL_LOG_REQUEST_20261204, later).
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
A session with `audit.read` (SYSTEM_ADMIN). `userId` of an existing account; optional `kinds` = some of `LOOKUP`, `CHANGE`, `LOGIN`; `page` + `pageSize` (1, 5, 10, 15, 25, 50, 100).
Report: `userId`; optional `kinds` (as above: the report then answers that one question and its title says so); optional `from` / `to` = Bangkok days `YYYY-MM-DD` or Bangkok minutes `YYYY-MM-DDTHH:mm` (0.9.133) (none = everything the system still keeps, up to the moment of the report); optional `reference` (the request letter, ≤ 200 characters). Check: `sha256` (64 hex) of a copy of the file. Vehicle report: `plate` + `province` (code, as the lookup takes them), optional `from` / `to` / `reference` as above.

## 3. Successful outcome / postconditions
- `{user: {userId, username, displayName, status}, kinds, items, total, page, pageSize, totalPages}`, newest first, from three trails:
  - `LOOKUP` — `vc_lookup_audit` rows whose `actor_id` is the user: plate / QR / detail / contact / photo lookups and partial searches (`action` = the lookup source, `result`, the vehicle's plate + province, or for a partial search the searched `query` = series|number|province).
  - `CHANGE` — `vc_change_audit` rows whose `actor_id` is the user (changes, approvals; plate + province when the entity is a vehicle).
  - `LOGIN` — `vc_security_events` rows of the user's username digest (the same digest the login writes): successful and failed sign-ins.
  - Every row: time, IP (empty for rows before VC-ADR-064). No phone number, password, token or digest.
- A `vc_change_audit` row `USER_ACTIVITY_VIEWED` (actor = the admin, entity = the user) for every call.
- Report (PR 2): `{reportId (UAR-yyyymmdd-xxxxxxxx), userId, username, from, to, reference, rows, pages, sha256, size, fileName, contentType, pdfBase64}`. The PDF (A4, Thai, Pridi): a cover — report id, the user (username, name, organization, roles, status, created), range, reference, who made it and when, the count per kind of row (numbers right-aligned), how long the log policy keeps each kind, what the report does not contain; then every row newest first (time in Bangkok, kind, action, plate + province or the searched text, result, IP); a signature block (maker, checker); "หน้า x/y · report id · user" on every page; the same rows attached as JSON (`<reportId>.json`, exact — Thai text copied out of a PDF loses its mark order). The same input gives the same bytes. `vc_change_audit` `USER_ACTIVITY_REPORTED` (actor = the admin, entity_type `activity_report`, entity_id = the SHA-256 of the bytes sent, details as JSON in redacted_summary; kept as a CHANGE log, 1,825 days by default).
- 0.9.133: the PDFs are A4 landscape; the IP column prints the whole address with "IPv4" / "IPv6" (a long one wraps, never cut) and the cover explains what an IP is. Vehicle report `{reportId (VAR-yyyymmdd-xxxxxxxx), title, plate, province, provinceName, from, to, reference, rows, users, pages, sha256, size, fileName, contentType, pdfBase64}`: every `vc_lookup_audit` row of every vehicle row under that plate + province (a cancelled and re-registered plate too) in the range — time, who (username, name), unit, how (plate search hit, QR, detail, contact, photo), result, IP; the cover counts by how and lists the people who opened it most (30; all are in the table). A `vc_change_audit` row `VEHICLE_ACCESS_REPORTED` (entity_type `access_report`, entity_id = the SHA-256).
- Check (PR 2): `{sha256, match}` and, when it matches, `reportKind (USER | VEHICLE), reportId, title, userId, username, kinds, plate, province, from, to, reference, rows, pages, issuedAt, issuedBy`.

## 4. Failure and alternate paths
- FORBIDDEN: no `audit.read` (STAFF, REGISTRATION_ADMIN, OWNER). UNAUTHENTICATED without a session.
- USER_NOT_FOUND: no such account (nothing audited).
- INVALID_REQUEST: an unknown or empty `kinds`, bad paging; a date not `YYYY-MM-DD`, `from` after `to`, a reference over 200 characters, a `sha256` that is not 64 hex.
- VEHICLE_NOT_FOUND: no vehicle row (any status) under that plate + province (nothing recorded). INVALID_REQUEST also: a time not `HH:mm`, an impossible date, a bad plate / province code.
- REPORT_TOO_LARGE: more than 20,000 rows in the range (or 100,000 rows read to reach it) — ask for a shorter range; nothing is recorded.

## 5. Persistence / external side effects
- Reads: `vc_users`, `vc_lookup_audit`, `vc_change_audit`, `vc_security_events`, `vc_vehicles` (plates of the page).
- Report also reads `vc_user_roles`, `vc_organizations`, `vc_settings` (log_policy), every row of the three trails in the range (batches of 500 by `_seq` desc with a cursor; the same indexes as PR 1 — no new index), the plates of their vehicles.
- Writes: `vc_change_audit` (USER_ACTIVITY_VIEWED; USER_ACTIVITY_REPORTED). The check reads `vc_change_audit` by `entity_id` (single-field index) and writes nothing.
- Image: the core image now carries `frontend/public/fonts` (Pridi, OFL) and pdfkit (MIT).
- Indexes (deployed before the backend): `vc_lookup_audit(actor_id, _seq DESC)`, `vc_change_audit(actor_id, _seq DESC)`; `vc_lookup_audit.actor_id` gets its single-field index back (it was exempted in VC-ADR-064 as never queried; `contracts/firestore-field-config.v1.json` indexRestores).
- Vehicle report (0.9.133): reads `vc_vehicles` by plate + province, `vc_lookup_audit` by `vehicle_id` (the existing Vehicle 360 index `vehicle_id + _seq DESC` — no new index), `vc_users` + `vc_organizations` of the people; writes `vc_change_audit` VEHICLE_ACCESS_REPORTED.
- Known limits of the data: lookup, QR and sign-in logs are kept 90 days (LogPolicy); a full-plate lookup that finds nothing does not keep what was typed, so "who searched this plate and found nothing" cannot be answered; a partial search shows a list and names no vehicle — it counts for a vehicle once the officer opens it (DETAIL).

## 6. Acceptance trace
- Test case IDs: `UA-01`..`UA-07` (`backend/core/tests/user-activity.test.mjs`), `IX-05` (`backend/gas/tests/index-coverage.test.mjs`), `T2-10` (`backend/gas/tests/t2-firestore-efficiency.test.mjs`).
- Live check: `AUDIT.USERACTIVITY` in the owner development runner (`backend/gas/scripts/live-audit-checks.mjs`): the suite's staff account — its sign-in is there, no phone / password / token, staff is refused. PASS 2026-12-04 on 0.9.130 (live suite 136/136, 83/83 operations; Firestore read-back 2 USER_ACTIVITY_VIEWED rows).
- PR 3 (FE 0.9.81): users → จัดการ → tab "ประวัติการใช้งาน" (only with `audit.read`): the rows in the report's own Thai words (the core's ActivityLabels), a kind filter, paging; "สร้างรายงาน PDF" — "รายงานเรื่อง" (all / LOOKUP / LOGIN / CHANGE), a range in days or minutes checked by the core's own rule, reference → download named by the question (`รายงานการเข้าสู่ระบบ_<username>_<range>.pdf`), the hash shown; "ตรวจไฟล์รายงาน" (the browser hashes the file, only the SHA-256 is sent). The audit page (ตรวจสอบ Audit) gets "รายงานผู้ค้นและเปิดดูข้อมูลรถ": plate + province + range + reference → `รายงานผู้เปิดดูรถ_<plate>_<province>_<range>.pdf`, with its own file check. Tests `UAW-01`..`UAW-08` (`frontend/tests/user-activity-web.test.js`), `UA-E2E-01`..`UA-E2E-02` (`frontend/e2e/user-activity.e2e.js`, desktop + phone, axe).
- PR 2: `RPT-01`..`RPT-06` (`backend/core/tests/user-activity-report.test.mjs`), `STORE-04` (`backend/core/tests/firestore-store.test.mjs`, the cursor across a batch boundary with tied `_seq`); live checks `AUDIT.USERACTIVITYREPORT` (today's report of the suite's staff: `%PDF`, the hash is of the bytes sent, staff refused) and `AUDIT.VERIFYACTIVITYREPORT` (that hash matches, another does not) — PASS 2026-12-04 on 0.9.131 (live suite 138/138, 85/85 operations); a real live report (442 rows, 10 pages, 1.2 s) checked by eye and by hash. `RPT-07`: every change code the core writes has a Thai label.

- 0.9.133: `VAR-01`..`VAR-06` (`backend/core/tests/vehicle-access-report.test.mjs`): audit.read only; every vehicle row under the plate, the hash recorded and verified as VEHICLE; days and minutes; VEHICLE_NOT_FOUND and bad input; the one-question user reports (LOOKUP / LOGIN) and their titles; the IP whole with IPv4 / IPv6 (a long one wraps, every character kept); range edges. Live: `AUDIT.USERACTIVITYREPORT` adds the sign-ins-only report; `AUDIT.VEHICLEACCESSREPORT` (today's report of the suite's vehicle: rows, users, the hash of the bytes, verify = VEHICLE, staff refused) — open until deployed.

## 7. Development notes / explicit gaps
PR 1 only reads; PR 2 adds the report and its check; the screen is PR 3. The font is Pridi (already in the web app); a government-standard font (TH Sarabun) needs the owner's OK to download. A report renders in about 6 s for 20,000 rows (360 pages, 1.7 MB) and lets other requests through every 200 rows.

## 8. Approval conditions
Every SYSTEM_ADMIN (the existing `audit.read`, which already shows IPs on the audit page) — decided for the owner under VC-ADR-058; every view is audited. Free: Firestore indexes only.

## 9. GitHub Mermaid Preview
```mermaid
sequenceDiagram
  autonumber
  actor Admin as systemadmin (SYSTEM_ADMIN, audit.read)
  participant Web as web app (GitHub Pages, PR 3)
  participant Core as p6vc-core
  participant DB as Firestore
  Note over Admin,DB: PR 1 (0.9.130): one user's activity on screen
  Admin->>Web: users → manage → ประวัติการใช้งาน (kinds, page)
  Web->>Core: audit.userActivity {userId, kinds?, page, pageSize}
  Core->>Core: permission audit.read
  Core->>DB: vc_users (the user; USER_NOT_FOUND if none)
  par newest page + COUNT of each trail (one round)
    Core->>DB: vc_lookup_audit actor_id = userId (index actor_id + _seq desc)
    Core->>DB: vc_change_audit actor_id = userId (index actor_id + _seq desc)
    Core->>DB: vc_security_events username_digest = digest(username) (sign-ins, failed ones too)
  end
  Core->>Core: merge newest first, cut to the page
  Core->>DB: plate + province of the vehicles on this page (one round)
  Core->>DB: vc_change_audit USER_ACTIVITY_VIEWED (who looked at whom)
  Core-->>Web: user + items (time, kind, action, plate / query, result, IP) + total — no phone, password or token
  Note over Admin,DB: PR 2 (0.9.131): the complete PDF report, its SHA-256 recorded
  Admin->>Web: ออกรายงาน PDF (from, to, หนังสือ / เลขอ้างอิง)
  Web->>Core: audit.userActivityReport {userId, from?, to?, reference?}
  Core->>DB: vc_users, vc_user_roles, vc_organizations, vc_settings log_policy (one round)
  loop each trail, batches of 500 newest first until older than "from" (cap 20,000 rows → REPORT_TOO_LARGE)
    Core->>DB: pageNewest(trail, actor_id / username_digest, cursor _seq ≤ last)
  end
  Core->>DB: plate + province of the rows' vehicles (rounds of 500)
  Core->>Core: render A4 Thai PDF (ReportRenderer port: pdfkit + Pridi; rows attached as JSON) + SHA-256 of the bytes
  Core->>DB: vc_change_audit USER_ACTIVITY_REPORTED (entity_id = SHA-256, details)
  Core-->>Web: reportId, rows, pages, sha256, pdfBase64
  Admin->>Web: ตรวจรายงาน (a copy of the file)
  Web->>Core: audit.verifyActivityReport {sha256 of that copy}
  Core->>DB: vc_change_audit entity_id = sha256
  Core-->>Web: match + reportId, user, range, reference, rows, issuedAt, issuedBy (or match false)
  Note over Admin,DB: 0.9.133 (owner 2026-12-04): the three questions, the IP whole with IPv4 / IPv6
  Admin->>Web: what did this user look up / when did this user sign in (kinds LOOKUP or LOGIN), range in days or minutes
  Web->>Core: audit.userActivityReport {userId, kinds?, from?, to?, reference?}
  Core-->>Web: the PDF titled for that question (A4 landscape)
  Admin->>Web: who opened this vehicle (plate + province, range)
  Web->>Core: audit.vehicleAccessReport {plate, province, from?, to?, reference?}
  Core->>DB: vc_vehicles plate_normalized + province_code (every row, any status; VEHICLE_NOT_FOUND if none)
  loop each vehicle row, batches of 500 newest first (index vehicle_id + _seq desc, existing)
    Core->>DB: pageNewest(vc_lookup_audit, vehicle_id, cursor)
  end
  Core->>DB: vc_users + vc_organizations of the people who opened it (rounds of 200)
  Core->>Core: render the PDF + SHA-256
  Core->>DB: vc_change_audit VEHICLE_ACCESS_REPORTED (entity_id = SHA-256, details)
  Core-->>Web: reportId, rows, users, pages, sha256, pdfBase64 (audit.verifyActivityReport knows it too)
  Note over Admin,DB: PR 3: the tab ประวัติการใช้งาน (screen + report + check)
```
