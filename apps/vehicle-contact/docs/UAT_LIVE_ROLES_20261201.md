# UAT on the live system, role by role — plan for 1 Dec 2026 (VC-ADR-068 follow-up)

**Owner (2026-11-30):** "ตอนนี้ทุก actors ทุก usecases ใช้งานได้อย่างถูกต้องแล้วใช่มั้ย" → not yet proven for every actor after the init (only
`systemadmin` exists in real use; the API-level live proof of 29 Nov predates the init and backend 0.9.80–0.9.87) → "Yes, test each role".

**When:** right after the owner's Init สำหรับนำเสนอ on 1 Dec (not before 17:52 Bangkok — 24 h after the real-use run). That run is also
the first live proof of the **backup before delete** (mode PRODUCTION → export to `gs://p6vc-init-backup-mt-iam-core-2026/demo-…`).

**How:** the web app on the live system, in the Claude browser pane. Claude opens pages and clicks; **the owner types every password**
(the demo accounts' password is the one set at the Init). Evidence per step: what the screen shows + a Firestore read-back
(read-only script, counts and ids only). Synthetic demo data only. Nothing here deletes data.

Result column: PASS / FAIL (with the error code) / BLOCKED (why). A FAIL becomes a fix PR before the next step that depends on it.

## 0. Before — the demo run (owner)

| # | Check | Evidence |
|---|---|---|
| 0.1 | Init สำหรับนำเสนอ from mode PRODUCTION: phrase `ลบข้อมูลจริงทั้งหมด`, password, demo password, e-mail code | run row DONE |
| 0.2 | backup first: run row `backupUri` set, the folder exists in the bucket, export SUCCESSFUL | `gcloud storage ls` on the URI |
| 0.3 | audit kept (mode was PRODUCTION): vc_change_audit not emptied; LIFECYCLE_* rows present | count before / after |
| 0.4 | demo set: 20 vehicles, 23 registrations (3 pending), 2 change requests, 6 demo accounts, mode DEMO, yellow bar | read-back + screen |

## 1. Anonymous — registration through the campaign link (UC-CAMP-02, UC-PHOTO-01, UC-REG-01)

| # | Step | Expected |
|---|---|---|
| 1.1 | `demo_admin` copies the campaign link (step 2.4); open it signed out | the public form, campaign name, reference lists |
| 1.2 | fill a vehicle (plate `สธ9001`), 5 photos (the portrait rule in force!), submit | "ส่งคำขอแล้ว"; vc_registration_requests +1 PENDING_APPROVAL |
| 1.3 | a landscape photo under the PORTRAIT rule | refused with the orientation message, nothing staged |

## 2. `demo_admin` — SYSTEM_ADMIN (UC-ADMIN-01/02/03, UC-CAMP-01, UC-AUD-01, UC-RET-02)

| # | Step | Expected |
|---|---|---|
| 2.1 | sign in; menu shows admin items; badge โหมดนำเสนอ | session row with IP |
| 2.2 | users: list 7, create `demo_extra`, assign STAFF, disable it | rows + vc_change_audit with IP |
| 2.3 | organizations: list 4, create one, edit its name | rows + audit |
| 2.4 | campaigns: list 1, open, copy link | link works in 1.1 |
| 2.5 | settings: the 4 tabs read; change idle minutes and back | audit row |
| 2.6 | audit page: events with IP column | rows match 2.2–2.5 |
| 2.7 | the Init cards are NOT shown (demo_admin is not the data owner) | system.lifecycle.preview not called / FORBIDDEN |

## 3. `demo_approver` — REGISTRATION_ADMIN (UC-REG-02, UC-OWNER-01 review, UC-VEH-02, UC-QR-02, UC-PHOTO-02, UC-RET-01)

| # | Step | Expected |
|---|---|---|
| 3.1 | review queue: 4 pending (3 demo + 1.2); open one, photos load | detail + 5 photos |
| 3.2 | approve 1.2 with a sticker category | vehicle +1, QR issued, request APPROVED |
| 3.3 | reject one demo request with a reason | REJECTED + expire_at set (rejected retention) |
| 3.4 | change requests: 2 pending; approve one, reject one | the vehicle contact changes / unchanged |
| 3.5 | vehicle registry: edit a vehicle, replace one photo | version +1, old photo trashed |
| 3.6 | QR: re-issue for a vehicle (old revoked), print sheet A4 | old REVOKED, new ACTIVE; 2 pages for 16 |

## 4. `demo_staff1` / `demo_staff2` — STAFF (UC-VEH-01, UC-QR-01)

| # | Step | Expected |
|---|---|---|
| 4.1 | search by plate `สธ1001` | 1 result; vc_lookup_audit +1 with IP |
| 4.2 | open the vehicle: contact + photos | vc_lookup_audit CONTACT row |
| 4.3 | scan / open a QR link of a demo vehicle | the vehicle page; lookup logged |
| 4.4 | no admin menu; an admin URL typed by hand | the "no permission" page |
| 4.5 | `demo_staff2` (another organization) sees what the scope rules allow | as UC-VEH-01 says |

## 5. `demo_owner1` — OWNER (UC-OWNER-01, UC-AUTH-02/03)

| # | Step | Expected |
|---|---|---|
| 5.1 | my vehicles: exactly the vehicle(s) owned | 1 vehicle |
| 5.2 | propose a contact change | vc_change_requests +1 PENDING (seen in 3.4 if done first) |
| 5.3 | change own password, sign out, sign in with the new one | sessions revoked except the new one |

## 6. After

| # | Check |
|---|---|
| 6.1 | security events: failed sign-ins counted (one wrong password on purpose) with IP |
| 6.2 | record results here + DECISION_LOG; update the catalog statuses only where PASS |
| 6.3 | the demo data stays for the presentation; go-live = Init สำหรับใช้งานจริง after the approval |
