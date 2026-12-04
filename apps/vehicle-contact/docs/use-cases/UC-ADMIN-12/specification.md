# UC-ADMIN-12 — Close the system for maintenance (ปิดปรับปรุงระบบ)
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** any SYSTEM_ADMIN (the role in the session), in the web app. Affected: every other user (any role) and the public pages.

## 1. Authority and scope
- Decision VC-ADR-083; owner 2026-12-04: "ปิดปรับปรุงระบบ เมื่อเข้าโหมดนี้ ทุก user (ยกเว้น user ที่มีโรล systemadmin) ไม่สามารถเข้าใช้ระบบได้ จะเห็นหน้าจอที่มีข้อความตามที่กำหนด โดยสามารถกำหนด ห้วงวันเวลาที่ปิด-เปิด ระบบได้ เช่น 10 ธ.ค.69 23:00:00 - 11 ธ.ค.69 10:00:00".
- Operations: `system.maintenance.status` (`VC-SYSTEM-019`, public), `system.maintenance.set` (`VC-SYSTEM-020`), `system.maintenance.clear` (`VC-SYSTEM-021`).
- The gate: ONE interception point in the core facade (`dispatch`), the rules in `MaintenancePolicy.js` (VC-ADR-077 / one place, owner 2026-12-04 "หลีกเลี่ยงการต้องเขียน service หรือ pipeline ไว้ในหลายๆ ที่"). No job, no scheduler, no GitHub workflow: the window opens and closes because each request compares the clock with the stored window.
- Not in scope: the Cloud Run Jobs (nightly backup, housekeeping) keep running; they do not go through the gate.
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
A SYSTEM_ADMIN session. One window at a time: start and end (entered in Bangkok time, stored as UTC), end after start and ahead of now, at most 14 days long, start at most 90 days ahead (a start in the past = from now); a message of 1–500 characters.

## 3. Successful outcome / postconditions
- `set`: the row `vc_settings.system_maintenance` = {startsAt, endsAt, message} (replaces the window there was), `vc_change_audit` MAINTENANCE_SCHEDULED with the two times (never the message).
- Before the start: everything works; the web app shows a notice with the window.
- Inside [startsAt, endsAt): every operation of anyone who is not a SYSTEM_ADMIN answers `MAINTENANCE_MODE` — signed in or not (public registration, registration status, QR pages included). A non-admin with the right password gets no session. Always open: `system.maintenance.status`, `system.health`, `system.mode`, `auth.logout`. The web app shows the maintenance screen with the message and the end time, and returns the user when it sees the window over.
- A SYSTEM_ADMIN signs in and works as usual (a banner says the system is closed for others).
- At endsAt the system is open again by itself. `clear` opens it at once (row deleted, audit MAINTENANCE_CLEARED).
- A whole-system restore and Init leave the row as it is (kept setting / transient key).

## 4. Failure and alternate paths
- FORBIDDEN: set / clear by a non-SYSTEM_ADMIN. UNAUTHENTICATED without a session.
- MAINTENANCE_WINDOW_INVALID: bad times, end not after start, end in the past, over 14 days, start over 90 days ahead (nothing written).
- MAINTENANCE_MESSAGE_INVALID: empty or over 500 characters.
- An unreadable row counts as no window (a broken row never locks people out). Each core instance re-reads the window at most every 10 s; set / clear refresh their own instance at once.

## 5. Persistence / external side effects
- Reads: `vc_settings` (one row, memo 10 s per instance).
- Writes: `vc_settings` (set / clear), `vc_change_audit`. Sessions are not revoked: a non-admin session simply gets `MAINTENANCE_MODE` until the window ends (it may expire by its own idle time meanwhile).

## 6. Acceptance trace
- Test case IDs: `MT-01`..`MT-05` (`backend/core/tests/maintenance.test.mjs`), `MATRIX-00` (public list), maintenance UI tests in the frontend PR.
- Live probe: `SYSTEM.MAINTENANCE.SET` (a window already over → `MAINTENANCE_WINDOW_INVALID`) in `SYSTEM_ADMIN_BACKUP_PROBES`.
- Live proof 2026-12-04 (backend 0.9.123, FE 0.9.73): suite 132/132 incl. the three operations + DATA_PROOF; a 4-minute window: a public call answered MAINTENANCE_MODE while the admin worked; the live web app showed the sign-in banner and the maintenance screen, which returned by itself when the window ended; audit MAINTENANCE_SCHEDULED / MAINTENANCE_CLEARED read back.

## 7. Development notes / explicit gaps
Live 2026-12-04 (backend 0.9.123, FE 0.9.73). Screen: settings → ทั่วไป → "ปิดปรับปรุงระบบ"; tests MNT-FE-01..04, MNT-E2E-01..02.

## 8. Approval conditions
Any SYSTEM_ADMIN (owner 2026-12-04). Free: no job, no scheduler, one settings row.

## 9. GitHub Mermaid Preview
```mermaid
sequenceDiagram
  autonumber
  actor Admin as systemadmin (SYSTEM_ADMIN, web app)
  actor User as other user (any other role, or the public form)
  participant Web as web app (GitHub Pages)
  participant Core as p6vc-core (facade gate)
  participant DB as Firestore (vc_settings)
  Note over Admin,DB: 1. set a window (any time ahead)
  Admin->>Web: settings → ทั่วไป → ปิดปรับปรุงระบบ: start, end (Bangkok time), message
  Web->>Core: system.maintenance.set {startsAt, endsAt, message}
  Core->>Core: role SYSTEM_ADMIN; end > start, end ahead, ≤ 14 days, start ≤ 90 days ahead; message 1–500
  Core->>DB: row system_maintenance + audit MAINTENANCE_SCHEDULED (times only)
  Core-->>Web: state SCHEDULED, window, server time
  Note over User,DB: 2. before the start: a notice, the system works
  User->>Web: any page
  Web->>Core: system.maintenance.status (public)
  Core-->>Web: SCHEDULED + window + message
  Web-->>User: banner "ระบบจะปิดปรับปรุง 10 ธ.ค. 2569 23:00 – 11 ธ.ค. 2569 10:00 น."
  Note over User,DB: 3. inside the window (the clock alone opens and closes it, no job)
  User->>Web: any action (signed in, or the public form)
  Web->>Core: operation
  Core->>DB: window (re-read at most every 10 s per instance)
  Core->>Core: now in [startsAt, endsAt)?
  alt the caller is not a SYSTEM_ADMIN
    Core-->>Web: MAINTENANCE_MODE
    Web-->>User: maintenance screen: message + until when (rechecks every minute)
    User->>Web: sign in
    Web->>Core: auth.login
    Core->>Core: password checked, then the role: not SYSTEM_ADMIN → no session
    Core-->>Web: MAINTENANCE_MODE
  else the caller is a SYSTEM_ADMIN
    Admin->>Web: sign in, work as usual (banner "ระบบปิดปรับปรุงอยู่")
    Web->>Core: auth.login / any operation
    Core-->>Web: answered (SYSTEM_ADMIN passes the gate)
  end
  Note over Admin,DB: 4. open early (optional)
  Admin->>Web: เปิดระบบตอนนี้
  Web->>Core: system.maintenance.clear
  Core->>DB: delete row + audit MAINTENANCE_CLEARED
  Core-->>Web: state OFF
  Note over User,Web: at endsAt (or after clear): the screen sees OFF and returns the user to the system
```
