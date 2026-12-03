# UC-ADMIN-09 — Restore chosen rows from a nightly backup set
**Status:** BUILT; OFFLINE_VERIFIED; LIVE_PROOF_OPEN
**Actor:** any SYSTEM_ADMIN (the role in the session; VC-ADR-079), in the web app. Before VC-ADR-079 (owner 2026-12-03) only the data owner (P6VC_DATA_OWNER_USER_ID).

## 1. Authority and scope
- Decision VC-ADR-078, brief v2 [BRIEF_FREE_BACKUP_20261203](../../briefs/BRIEF_FREE_BACKUP_20261203.md) diagram ②; owner 2026-12-03 "start pr4".
- Operations: `system.backup.restorePreview` (read only), `system.backup.restoreRows` (writes).
- Not in scope: the full restore job (PR 5); photo FILES (rows only).
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
The session user holds the role SYSTEM_ADMIN; a complete nightly set (manifest present). The files of the table, and for a vehicle the files of its contacts / QR / photo tables, check out against the manifest (size, sha256, rows).

## 3. Successful outcome / postconditions
Preview: per row CREATE (gone now), REPLACE (different now) or SAME. A vehicle brings its contacts, QR tokens and photo rows from the same set. The answer also gives conflicts and a plan digest. Restore takes the owner's password (checked against the live hash) and the same digest, then makes ONE atomic Firestore commit:
- the rows exactly as backed up (`_seq` / `expire_at` kept; fields added since are removed);
- one `vc_change_audit` row per written row (`BACKUP_RESTORE_CREATE` / `BACKUP_RESTORE_REPLACE`, `redacted_summary` = `backup YYYYMMDD`, one shared correlation id).

A restore never deletes a row; rows added since the night stay.

## 4. Failure and alternate paths
- FORBIDDEN: not a SYSTEM_ADMIN.
- INVALID_REQUEST: bad date, a history table, or not 1–20 distinct ids.
- BACKUP_SET_INCOMPLETE / BACKUP_MANIFEST_INVALID / BACKUP_TABLE_TOO_LARGE.
- BACKUP_SET_NOT_VERIFIED: a file of the table or of a linked table does not match the manifest.
- ROW_NOT_IN_BACKUP.
- INVALID_CREDENTIALS: wrong password.
- RESTORE_PLAN_STALE: a row changed since the preview, or between the plan and the commit (the precondition refuses the whole commit). Nothing is written.
- RESTORE_CONFLICT: another row now holds the same natural key — an ACTIVE vehicle with the same plate + province, the same QR token or the same username.
- RESTORE_TOO_LARGE.

## 5. Persistence / external side effects
- Reads: the Drive backup folder through the signed bridge (`backupList`, `backupRead`); the chosen ids in Firestore (raw, with versions); a natural-key query per written row.
- Writes: the chosen rows (+ a vehicle's linked rows) in the restorable tables, i.e. every backed-up table except the history tables `vc_change_audit`, `vc_lookup_audit`, `vc_operation_journal`, `vc_retention_jobs` and `vc_security_events`, plus `vc_change_audit` rows. One commit, all or nothing.

## 6. Acceptance trace
- Test case IDs: `RS-01`..`RS-06` (`backend/core/tests/backup-restore.test.mjs`), `BRV-UI-05` (frontend), `BRV-E2E-02` (e2e).
- Live proof: the gateway's create / replace preconditions against the live Firestore without changing data; the web flow by the data owner.

## 7. Development notes / explicit gaps
Built 2026-12-03 (backend 0.9.114). Photo files of a permanently deleted vehicle are not brought back (Drive trash, 30 days); the restored photo rows then point at a missing file until the file is restored from the Drive trash.

## 8. Approval conditions
PR 5 (full restore job) needs the owner's OK.

## 9. GitHub Mermaid Preview
```mermaid
sequenceDiagram
  autonumber
  actor Admin as systemadmin (SYSTEM_ADMIN, web app)
  participant Core as p6vc-core
  participant Bridge as GAS media bridge
  participant DB as Firestore
  Admin->>Core: system.backup.restorePreview {date, table, ids}
  Core->>Core: session user == P6VC_DATA_OWNER_USER_ID (else FORBIDDEN); table not a history table
  Core->>Bridge: backupList, backupRead manifest + the table's parts (+ contacts / QR / photos for a vehicle)
  alt A file does not match the manifest
    Core-->>Admin: BACKUP_SET_NOT_VERIFIED (nothing used)
  else Set checks out
    Core->>DB: readRaw the same ids (document + version)
    Core->>Core: per row CREATE / REPLACE / SAME, natural-key conflicts, plan digest
    Core-->>Admin: plan (tables, ids, actions, conflicts; no row content)
  end
  Admin->>Core: system.backup.restoreRows {date, table, ids, planDigest, password}
  Core->>DB: live password hash (fresh session read)
  alt Wrong password
    Core-->>Admin: INVALID_CREDENTIALS
  else Plan rebuilt
    alt Digest differs or a conflict
      Core-->>Admin: RESTORE_PLAN_STALE / RESTORE_CONFLICT (nothing written)
    else Same plan
      Core->>DB: ONE commit: create (must not exist) / replace (only if unchanged) + vc_change_audit rows
      Core-->>Admin: restored / created / replaced, audit correlation id
    end
  end
```
