# UAT on the live system, role by role — plan for 1 Dec 2026 (VC-ADR-068 follow-up)

**Owner (2026-11-30):** "ตอนนี้ทุก actors ทุก usecases ใช้งานได้อย่างถูกต้องแล้วใช่มั้ย" → not yet proven for every actor after the init (only
`systemadmin` exists in real use; the API-level live proof of 29 Nov predates the init and backend 0.9.80–0.9.87) → "Yes, test each role".

**When:** right after the owner's Init สำหรับนำเสนอ on 1 Dec (the real-use press gap became 1 h in backend 0.9.88, so it ran at 08:00 Bangkok). That run is also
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

## Results — run 1 Dec 2026, 08:00–08:49 Bangkok (backend 0.9.88, web app 0.9.34, GAS @142)

Run by Claude in the browser pane with the owner signed in; the owner typed every password. Every write was read back from
Firestore (read-only scripts: counts, statuses, audit / security / lookup rows with `client_ip` present). Synthetic data only
(the demo set + drawings made in the page for photos). Nothing deleted.

### 0. The demo run (owner, from mode PRODUCTION) — PASS

| # | Result | Evidence |
|---|---|---|
| 0.1 | PASS | run `b3a17a…` DONE 01:00:27 → 01:14:06 UTC (backup 1 min, delete 2 min, seed 10.5 min — the 115 photo uploads one by one) |
| 0.2 | PASS | Firestore export operation SUCCESSFUL, `gs://p6vc-init-backup-mt-iam-core-2026/demo-20261201010027-b3a17a`, 668 documents (= the whole database before), 34 s; run row `backupUri` set. **First live proof of backup-before-delete.** |
| 0.3 | PASS | vc_change_audit 2 before → 63 after (the 2 kept + the seed's rows) |
| 0.4 | PASS | vehicles 20, registrations 23 (3 pending), change requests 2, users 7, organizations 4, photos 100, mode DEMO, work order gone, the job's sessions revoked |

### 1. Registration through the campaign link

| # | Result | Evidence |
|---|---|---|
| 1.1 | **BLOCKED — by design** | the link opened signed out goes to the staff sign-in: `/register` redirects to the staff intake page (VC-ADR-031, "a public registrant page can replace the target later"). The API's public path (campaigns.validate / photos.upload / registrations.submit, no session) exists; **there is no public registrant page**. Owner decision pending. |
| 1.2 | PASS (as `demo_approver`, assisted) | intake 5 steps, plate สธ9001, 5 portrait drawings → "ส่งคำขอแล้ว"; PENDING_APPROVAL 1 → 2, vc_photo_staging 115 → 120 |
| 1.3 | PASS | a landscape image → "ต้องถ่ายแนวตั้ง…", nothing staged (115 unchanged) |

### 2. `demo_admin` — PASS

| # | Result | Evidence |
|---|---|---|
| 2.1 | PASS | sign-in SUCCESS with IP; admin menu; yellow demo bar |
| 2.2 | PASS | 7 accounts listed; `demo_extra` created → roles STAFF + OWNER → suspended: USER_CREATED / ROLES_CHANGED / USER_SUSPENDED with IP; status SUSPENDED, 2 role rows, no session |
| 2.3 | PASS | 4 organizations; one created under สภ.เมืองตัวอย่าง and renamed: ORG_CREATED / ORG_UPDATED with IP |
| 2.4 | PASS | 1 campaign, 23 / 28; link copied (used in 1.1 / 1.2) |
| 2.5 | PASS | idle minutes 30 → 31 → 30: two SETTINGS_UPDATED with IP |
| 2.6 | PASS | audit page: time / action / actor / item / IP; rows match 2.2–2.5 |
| 2.7 | PASS | the Init cards are not shown to `demo_admin` |

### 3. `demo_approver` — PASS

| # | Result | Evidence |
|---|---|---|
| 3.1 | PASS | queue 3; สธ1021 opened, 5 photos loaded |
| 3.2 | PASS | สธ1021 approved (sticker CO_RESIDENT): vehicles 20 → 21, QR 20 → 21, REGISTRATION_APPROVED with IP |
| 3.3 | PASS | สธ1022 rejected: REJECTED, `expire_at` = +90 days (2027-03-01), REGISTRATION_REJECTED with IP |
| 3.4 | PASS | สธ1001 change approved (contact name changed), สธ1002 change rejected (unchanged): CHANGE_APPROVE / CHANGE_REJECT with IP |
| 3.5 | PASS | สธ1003 model edited: version 1 → 2, VEHICLE_UPDATED; FRONT photo replaced: PHOTO_REPLACED, 5 ACTIVE photos |
| 3.6 | PASS | สธ1003 QR replaced (DAMAGED): old REVOKED, new ACTIVE, QR_REPLACED; sheet of 21 built: QR_EXPORTED (print dialog not opened) |

### 4. `demo_staff1` / `demo_staff2` — PASS

| # | Result | Evidence |
|---|---|---|
| 4.1 | PASS | สธ1001 กรุงเทพมหานคร: 1 result, contact + call + photos; vc_lookup_audit +1 with IP |
| 4.2 | PASS | detail: contact + 5 photos, no edit button; lookup row with IP |
| 4.3 | PASS | the sticker link `#/q/<code>` of สธ1002 → QR check page with the vehicle; lookup row |
| 4.4 | PASS | 4 admin URLs typed by hand → "ไม่มีสิทธิ์เปิดงาน"; **the API with the staff session**: users.list, system.config.update, registrations.listPending, audit.query, system.lifecycle.preview → FORBIDDEN; vehicles.lookup OK |
| 4.5 | PASS | `demo_staff2` (สภ.ชายแดน) finds สธ1001 (สภ.เมือง) and สธ1002 — across organizations, as UC-VEH-01; admin op FORBIDDEN |

### 5. `demo_owner1` — PASS

| # | Result | Evidence |
|---|---|---|
| 5.1 | PASS | menu: my vehicles / account / about; exactly 1 vehicle (สธ1001); API: lookup of another vehicle, users.list, listPending → FORBIDDEN |
| 5.2 | PASS | contact phone change proposed: PENDING, CHANGE_SUBMITTED with IP |
| 5.3 | PASS | password changed (owner typed): PASSWORD_CHANGED with IP; the 2 older sessions REVOKED, only the new sign-in ACTIVE |

### 6. After

| # | Result | Evidence |
|---|---|---|
| 6.1 | PASS | one wrong sign-in (`demo_staff2`, a made-up value): INVALID_CREDENTIALS; vc_security_events FAILED with IP, no user id (by design), username digest set |
| 6.2 | done | this section + DECISION_LOG VC-ADR-068 |
| 6.3 | kept | the demo data stays for the presentation |

### Findings (none blocks a use case)

| # | Finding | Kind |
|---|---|---|
| F1 | no public registrant page — the campaign link needs a staff sign-in (1.1) | **decided: stays staff-only** (VC-ADR-069, owner "การกรอกคำขอยังต้องการให้เจ้าหน้าที่เป็นผู้ทำ") |
| F2 | the audit page shows the actor as a long id, not a name | UX |
| F3 | the remembered username on the sign-in page made two sign-ins go to the wrong account while switching roles | UX |
| F4 | a registration can be rejected without a reason | UX / rule |
| F5 | the review queues show only the request id, not the plate | UX |
| F6 | ~~the vehicle registry panel has no "แก้ไขข้อมูล" link~~ — **not a defect**: the panel has it (VehicleDetailPanel, an `<a>` link); the UAT check listed `<button>` elements only | none |
| F7 | replacing a photo shows no success message | UX |
| F8 | the colour shows as a code (WHITE) on the change review and on "my vehicles" | UX |
| F9 | the staff menu has a link to "หน่วยงาน" — **intended**: STAFF holds organizations.read (UC catalog: "every role with organizations.read: SYSTEM_ADMIN, REGISTRATION_ADMIN, STAFF (read)"); read-only | none |
| F10 | the plate-province list has 77 names; **เบตง** (the 78th plate name) is missing | reference data |
| F11 | the demo seed takes ~10 minutes (115 photo uploads one by one) | performance |
| F12 | (consistency check, same day) after an idle session expiry the pages stayed signed in and showed "นับรายการไม่สำเร็จ (SESSION_IDLE_EXPIRED)"; the sign-in URL bounced back to the dashboard | fixed FE 0.9.37: any refused session clears it and opens sign-in with a plain notice |

### UI ↔ Firestore consistency check (2026-12-01, read-only, systemadmin)

List pages + counters (dashboard queues 2/1, users 8 with organization/roles/status, organizations 5 with parent, campaign 24/28 + period, registry 21, print 21), three vehicles field by field (สธ1001, สธ1003, สธ1021: province, types, brand, model, colour, sticker, contact + phone, organization; the 5 photos = the same Drive file ids as vc_vehicle_photos), and the 4 settings tabs against vc_settings: **all match**. Not covered: the other 18 vehicles in detail, QR history vs audit row by row.
