# UC-ADMIN-11 — Back up now
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN

Live 2026-12-04 (backend 0.9.122 / GAS @177, FE 0.9.69): pressed in the web app as p6vc-live-suite → set 20261204T0612 DONE, 4,534 rows, 17 files, complete; check: 19/19 tables valid, 3 rows differ (the run's own settings rows + 1 audit row); whole-system restore from it: plan 0 back / 0 overwrite / 0 delete, phrase + password + e-mail code, DONE 1,790 written, 0 deleted, undo set 20261204T0618; read-back compare: every data table 0 changed / 0 missing (only vc_change_audit +3 and the lifecycle settings rows kept as now). Live suite 129/129 + DATA_PROOF 7/7 + SUITE_PURGE on 0.9.122.
**Actor:** any SYSTEM_ADMIN (the role in the session; VC-ADR-079 / VC-ADR-082), in the web app.

## 1. Authority and scope
- Decision VC-ADR-082; owner 2026-12-03 "ทำปุ่มสำรองข้อมุล จากนั้น restore ออกแบบ pipeline และ ดำเนินการ".
- Operation: `system.backup.now` (`VC-SYSTEM-018`); progress through `system.lifecycle.status` (UC-ADMIN-06); job `system-lifecycle` with `kind: "BACKUP"`.
- Not in scope: photo FILES (rows only, like the nightly set); the 4 transient tables.
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
The session user holds the role SYSTEM_ADMIN and sends `confirm: true`. Press limits: 6 a day, 10 minutes apart; no lifecycle run in progress. A backup changes nothing in the database, so there is no password, e-mail code or phrase, and in PRODUCTION it neither waits for nor starts the real-use gap of Init / restore.

## 3. Successful outcome / postconditions
A complete set `YYYYMMDDTHHMM` (Bangkok time) in the Drive backup folder: every backed-up table as `.jsonl` parts and the manifest written LAST. The T sets (pre-restore + back up now) beyond the newest 10 go to the Drive trash. The run row ends DONE with the set id and counts; a history row, `vc_change_audit` `BACKUP_NOW_STARTED` + `BACKUP_NOW_DONE`, and an e-mail to the code address. The set is a source for UC-ADMIN-08 (check / compare), UC-ADMIN-09 and UC-ADMIN-10.

## 4. Failure and alternate paths
- FORBIDDEN: not a SYSTEM_ADMIN.
- BACKUP_NOW_NOT_CONFIRMED: `confirm` is not `true` (nothing written).
- LIFECYCLE_RATE_LIMIT, LIFECYCLE_IN_PROGRESS, LIFECYCLE_RUNNER_NOT_CONFIGURED, LIFECYCLE_RUNNER_FAILED.
- Job: FAILED at BACKUP (`BACKUP_SET_EXISTS` in the same minute as a restore, `BACKUP_READ_CAP`, a Drive error): the set has no manifest (incomplete, never offered for restore); the database is unchanged.

## 5. Persistence / external side effects
- Reads: every backed-up table (raw, page by page; capped at 30,000 rows).
- Writes: Drive files of the new set (and the trash of old T sets); `vc_settings` (work order, run, history); `vc_change_audit`. No data row changes.

## 6. Acceptance trace
- Test case IDs: `BN-01`..`BN-06` (`backend/core/tests/backup-now.test.mjs`), `RA-08` (10 T sets kept).
- Live probe: `SYSTEM.BACKUP.NOW` (`confirm: false` → `BACKUP_NOW_NOT_CONFIRMED`) in `SYSTEM_ADMIN_BACKUP_PROBES`.
- Live proof: open (press in the web app, the set checks out, then a whole-system restore from it).

## 7. Development notes / explicit gaps
Built 2026-12-03 (backend 0.9.122). Screen: settings → ข้อมูลระบบ → สำรองข้อมูล → "สำรองข้อมูลตอนนี้" (frontend PR after the backend).

## 8. Approval conditions
Any SYSTEM_ADMIN; the files go to the owner's free Drive (about 2 MB a set on DEV data).

## 9. GitHub Mermaid Preview
```mermaid
sequenceDiagram
  autonumber
  actor Admin as systemadmin (SYSTEM_ADMIN, web app)
  participant Core as p6vc-core
  participant DB as Firestore
  participant Job as job system-lifecycle (BACKUP)
  participant Bridge as GAS media bridge
  Admin->>Core: system.backup.now {confirm: true}
  Core->>Core: role SYSTEM_ADMIN, confirm, 6 a day / 10 min apart, no run in progress
  Core->>DB: single-use work order + run row QUEUED + history + audit BACKUP_NOW_STARTED
  Core->>Job: start (runId)
  Core-->>Admin: runId
  Job->>DB: work order: this run, not used, not expired, mark used
  Job->>DB: scan every backed-up table (raw, page by page)
  Job->>Bridge: backupPut each part, then the manifest LAST (set YYYYMMDDTHHMM)
  Job->>Bridge: trash T sets beyond the newest 10
  Job->>DB: run row DONE + counts, history DONE, audit BACKUP_NOW_DONE
  Job->>Bridge: e-mail to the code address (set id + row count)
  loop until DONE or FAILED
    Admin->>Core: system.lifecycle.status {runId}
    Core-->>Admin: phase, setId, counts (no row content)
  end
```
