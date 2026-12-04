# UC-ADMIN-13 — One user's activity history (ประวัติการใช้งานรายบุคคล)
**Status:** BUILT; OFFLINE_VERIFIED; LIVE_PROOF_OPEN — PR 1 (backend 0.9.130); PR 2 (PDF report) and PR 3 (screen) follow
**Actor:** a SYSTEM_ADMIN (permission `audit.read`), in the web app (PR 3). Subject: any user account.

## 1. Authority and scope
- Decision VC-ADR-090; owner 2026-12-04: "ขอประวัติการใช้งาน ของ xxxx เช่น ล็อกการใช้งาน และ สืบค้นข้อมูลรถ แสกน QR รถ" → "ผมหมายถึง ระบบต้องรองรับ usecases แบบนั้น ของ role systemadmin" → "การเตรียมล็อก ต้องง่าย ครบถ้วน โดยทำเป็น pdf"; brief `docs/briefs/BRIEF_USER_ACTIVITY_HISTORY_20261204.md` — owner: "ทำบรีฟ UC-ADMIN-13 ต่อ".
- Operation (PR 1): `audit.userActivity` (`VC-AUDIT-003`). PR 2 adds the PDF report and its file check; PR 3 the tab "ประวัติการใช้งาน".
- Not in scope: what is logged and for how long (LogPolicy, unchanged); the request of a government agency (BRIEF_LEGAL_LOG_REQUEST_20261204, later).
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
A session with `audit.read` (SYSTEM_ADMIN). `userId` of an existing account; optional `kinds` = some of `LOOKUP`, `CHANGE`, `LOGIN`; `page` + `pageSize` (1, 5, 10, 15, 25, 50, 100).

## 3. Successful outcome / postconditions
- `{user: {userId, username, displayName, status}, kinds, items, total, page, pageSize, totalPages}`, newest first, from three trails:
  - `LOOKUP` — `vc_lookup_audit` rows whose `actor_id` is the user: plate / QR / detail / contact / photo lookups and partial searches (`action` = the lookup source, `result`, the vehicle's plate + province, or for a partial search the searched `query` = series|number|province).
  - `CHANGE` — `vc_change_audit` rows whose `actor_id` is the user (changes, approvals; plate + province when the entity is a vehicle).
  - `LOGIN` — `vc_security_events` rows of the user's username digest (the same digest the login writes): successful and failed sign-ins.
  - Every row: time, IP (empty for rows before VC-ADR-064). No phone number, password, token or digest.
- A `vc_change_audit` row `USER_ACTIVITY_VIEWED` (actor = the admin, entity = the user) for every call.

## 4. Failure and alternate paths
- FORBIDDEN: no `audit.read` (STAFF, REGISTRATION_ADMIN, OWNER). UNAUTHENTICATED without a session.
- USER_NOT_FOUND: no such account (nothing audited).
- INVALID_REQUEST: an unknown or empty `kinds`, bad paging.

## 5. Persistence / external side effects
- Reads: `vc_users`, `vc_lookup_audit`, `vc_change_audit`, `vc_security_events`, `vc_vehicles` (plates of the page).
- Writes: `vc_change_audit` (USER_ACTIVITY_VIEWED).
- Indexes (deployed before the backend): `vc_lookup_audit(actor_id, _seq DESC)`, `vc_change_audit(actor_id, _seq DESC)`; `vc_lookup_audit.actor_id` gets its single-field index back (it was exempted in VC-ADR-064 as never queried; `contracts/firestore-field-config.v1.json` indexRestores).
- Known limits of the data: lookup, QR and sign-in logs are kept 90 days (LogPolicy); a full-plate lookup that finds nothing does not keep what was typed.

## 6. Acceptance trace
- Test case IDs: `UA-01`..`UA-07` (`backend/core/tests/user-activity.test.mjs`), `IX-05` (`backend/gas/tests/index-coverage.test.mjs`), `T2-10` (`backend/gas/tests/t2-firestore-efficiency.test.mjs`).
- Live check: `AUDIT.USERACTIVITY` in the owner development runner (`backend/gas/scripts/live-audit-checks.mjs`): the suite's staff account — its sign-in is there, no phone / password / token, staff is refused.

## 7. Development notes / explicit gaps
PR 1 only reads; the PDF report (complete, SHA-256 recorded, `USER_ACTIVITY_REPORTED`) is PR 2, the screen PR 3.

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
  Note over Admin,DB: PR 2 (0.9.131): the complete PDF report with its SHA-256 recorded; PR 3: the screen
```
