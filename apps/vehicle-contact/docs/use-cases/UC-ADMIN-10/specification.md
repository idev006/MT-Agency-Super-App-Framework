# UC-ADMIN-10 — Restore the whole system from a backup set
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** any SYSTEM_ADMIN (the role in the session; VC-ADR-079), in the web app. Before VC-ADR-079 (owner 2026-12-03) only the data owner (P6VC_DATA_OWNER_USER_ID).

## 1. Authority and scope
- Decision VC-ADR-078 PR 5; owner 2026-12-03 "อนุมัติตามแนะนำ" (rows created after the set are deleted; the pre-restore backup goes to Drive, free).
- Operations: the lifecycle operations of UC-ADMIN-06 with `kind: "RESTORE"` and `setId` (`system.lifecycle.preview`, `system.lifecycle.requestCode`, `system.lifecycle.start`, `system.lifecycle.status`); job `system-lifecycle`.
- Not in scope: photo FILES (rows only); the 5 history tables; the 4 transient tables.
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
The session user holds the role SYSTEM_ADMIN. The set is complete (its manifest exists) and every file of every table checks out against the manifest (size, sha256, rows). Press limits: 3 restores a day, 10 minutes apart; in PRODUCTION also the real-use gap after any run. The 4 confirmations of UC-ADMIN-06: the plan, the password, the e-mail code (bound to the set and the plan digest), the phrase `กู้ข้อมูลทั้งระบบ`.

## 3. Successful outcome / postconditions
Every restorable table equals the set:
- rows gone since come back, changed rows are overwritten, rows created after the set are deleted;
- kept as they are now: the restoring admin's own rows in `vc_users`, `vc_user_roles`, `vc_user_permissions`, `vc_user_identities`, and the lifecycle / owner e-mail / limits / init-marker rows of `vc_settings`;
- a table the set does not have (added later) is left as it is.

Before any table is written: every session except the restoring admin's is revoked, and the data as it is is written to a pre-restore set `YYYYMMDDTHHMM` in the same Drive folder (the newest 10 T sets — pre-restore and back up now, UC-ADMIN-11 — are kept; 5 before 0.9.122). Restoring that set is the undo. The run ends with each table counted against the plan, a history row, one `vc_change_audit` row `BACKUP_RESTORE_ALL` and an e-mail naming the pre-restore set.

## 4. Failure and alternate paths
- FORBIDDEN: not a SYSTEM_ADMIN.
- INVALID_REQUEST: a bad set id.
- BACKUP_SET_INCOMPLETE / BACKUP_MANIFEST_INVALID / BACKUP_TABLE_TOO_LARGE / BACKUP_SET_NOT_VERIFIED: the set cannot be used.
- RESTORE_TOO_LARGE: more than 15,000 writes.
- As UC-ADMIN-06: INVALID_CREDENTIALS, LIFECYCLE_PLAN_STALE, LIFECYCLE_CODE_INVALID / EXPIRED, LIFECYCLE_CONFIRMATION_INVALID, LIFECYCLE_RATE_LIMIT, LIFECYCLE_IN_PROGRESS, MAIL_UNAVAILABLE.
- Job: PLAN_STALE or a bad file at CHECK (nothing written); a failed backup at BACKUP (no table written); COUNT_MISMATCH_<TABLE> or a write error at WRITE (tables written so far stay; restore the pre-restore set to undo).

## 5. Persistence / external side effects
- Reads: the Drive backup folder through the signed bridge; every restorable table (raw), twice (plan, then per table before writing).
  - VC-ADR-081 (0.9.120): the set's files are downloaded to the core first (one list + `backupReadMany`) into a private temp folder; the check, plan and job read them from there; the folder is deleted when the step ends (`finally`). The preview and the job each download once.
- Writes: `vc_sessions` (revoked), the pre-restore set in Drive, every restorable table (put / delete), `vc_settings` (run, history, work order), `vc_change_audit`. Not atomic across tables.

## 6. Acceptance trace
- Test case IDs: `RA-01`..`RA-08` (`backend/core/tests/restore-all.test.mjs`), `RA-UI-01`..`RA-UI-04` (frontend), `BRV-E2E-03` (e2e, desktop + phone).
- Live (2026-12-03, backend 0.9.115, GAS @170): live suite 125/125 + DATA_PROOF after the deploy; with the 3 new owner-only probes (`kind: RESTORE` preview / requestCode / start refused for an admin who is not the data owner) 128/128.
- Live proof: the preview on a real set (read only); a refused start; then the real restore below.
- VC-ADR-079 (backend 0.9.116): the 3 RESTORE probes and the 4 backup probes moved to `SYSTEM_ADMIN_BACKUP_PROBES` — the suite admin (SYSTEM_ADMIN, not the data owner) now gets past the gate to answers that write nothing (a set that does not exist, a wrong password); the Init / owner e-mail probes stay refused.
- **Real restore in the web app (2026-12-03, owner present, DEV data).** Run by the suite account (SYSTEM_ADMIN) in FE 0.9.68; the owner typed the password and the e-mail code. Set 20261203, plan: 0 rows back, 2 overwritten, 0 deleted, 11 users online.
  - Run 1 (backend 0.9.117): stopped at BACKUP with `INVALID_BACKUP_NAME`, and no table was written. The Drive name rule knew only the nightly name `p6vc-YYYYMMDD-*`, not the pre-restore name `YYYYMMDDTHHMM`. The test Drive fake took any name, which hid this. Fixed in 0.9.118 (#486, GAS @173).
  - Run 2 (0.9.118): DONE at 21:23 with 1,790 rows written and 0 deleted. Pre-restore set `20261203T2122`.
  - Read-back (system.backup.compare per table after the run): every restorable table had 0 changed and 0 missing. `vc_settings` showed 5 changed rows: the lifecycle rows kept as now plus the run's own history, by design. History tables were not restored, also by design; for example `vc_change_audit` (verified) had 1,251 rows the same and 0 changed.
  - Live suite on 0.9.118: 128/128 + DATA_PROOF 7/7 + SUITE_PURGE.
  - The earlier `TIMEOUT` (plan 2026-12-03 on 0.9.116, sequential reads) was fixed in 0.9.117 (#485): the plan now takes about 16 s.

## 7. Development notes / explicit gaps
Built 2026-12-03 (backend 0.9.115; screen FE 0.9.65: settings → ข้อมูลระบบ → สำรองข้อมูล → after a set checks out "กู้ทั้งระบบจากชุดนี้…"; the run is followed on the lifecycle card). Instances of the core may keep cached settings for their cache time after a restore.

## 8. Approval conditions
A real restore on live data is run by a SYSTEM_ADMIN (VC-ADR-079); the 6-digit code goes to the one code address the data owner set.

## 9. GitHub Mermaid Preview
```mermaid
sequenceDiagram
  autonumber
  actor Admin as systemadmin (SYSTEM_ADMIN, web app)
  participant Core as p6vc-core
  participant Bridge as GAS media bridge
  participant DB as Firestore
  participant Job as job system-lifecycle (RESTORE)
  Admin->>Core: system.lifecycle.preview {kind RESTORE, setId}
  Core->>Core: session user == P6VC_DATA_OWNER_USER_ID (else FORBIDDEN)
  Core->>Bridge: backupList, backupRead manifest + every part of the set
  alt A file does not match the manifest
    Core-->>Admin: BACKUP_SET_NOT_VERIFIED (nothing used)
  else Set checks out
    Core->>DB: scan every restorable table (raw)
    Core-->>Admin: per table create / replace / delete / kept counts, phrase, plan digest (no row content)
  end
  Admin->>Core: system.lifecycle.requestCode {kind RESTORE, setId, planDigest, password}
  Core->>Bridge: e-mail a 6-digit code bound to the set + digest (HMAC stored)
  Admin->>Core: system.lifecycle.start {kind RESTORE, setId, planDigest, phrase, code}
  Core->>DB: single-use work order + run row + history + audit
  Core->>Job: run(runId)
  Job->>Job: CHECK: the set checks out, the plan digest still equals the confirmed one
  alt Digest differs or a file is bad
    Job-->>Admin: run FAILED at CHECK, e-mail (nothing written)
  else Same plan
    Job->>DB: SIGNOUT every session except the restoring admin's
    Job->>Bridge: BACKUP the data as it is → pre-restore set YYYYMMDDTHHMM (manifest last)
    alt Backup not complete
      Job-->>Admin: run FAILED at BACKUP, e-mail (no table written)
    else Backup complete
      Job->>DB: WRITE table by table: put every row of the set, delete rows not in it, count = expected
      Job->>DB: history DONE, vc_change_audit BACKUP_RESTORE_ALL
      Job-->>Admin: run DONE, e-mail with the pre-restore set (restoring it = undo)
    end
  end
```
