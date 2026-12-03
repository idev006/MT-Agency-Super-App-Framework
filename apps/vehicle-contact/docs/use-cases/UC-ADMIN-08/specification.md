# UC-ADMIN-08 — Review the nightly backup sets (check a set, compare a table with now)
**Status:** BUILT; OFFLINE_VERIFIED; LIVE_PROOF_OPEN
**Actor:** any SYSTEM_ADMIN (the role in the session; VC-ADR-079), in the web app. Before VC-ADR-079 (owner 2026-12-03) only the data owner (P6VC_DATA_OWNER_USER_ID).

## 1. Authority and scope
- Decision VC-ADR-078, brief v2 [BRIEF_FREE_BACKUP_20261203](../../briefs/BRIEF_FREE_BACKUP_20261203.md) diagram ②; owner 2026-12-03 "Start PR 3".
- Operations: `system.backup.list`, `system.backup.compare` — read only. The nightly sets are written by the housekeeping job (VC-ADR-078 PR 2).
- Not in scope: restoring selected rows (PR 4) and the full restore job (PR 5).
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
The session user holds the role SYSTEM_ADMIN; the GAS bridge has the private backup folder (Script Property VEHICLE_BACKUP_FOLDER_ID).

## 3. Successful outcome / postconditions
The list of nightly sets (date, complete, files, bytes). For one table of one complete set: every file checked against the manifest (size, sha256, rows, every line decodable), then compared with the table now — same / changed / missing now / new since, up to 20 document ids per kind. Nothing is written; no row content leaves the core.

## 4. Failure and alternate paths
FORBIDDEN (not a SYSTEM_ADMIN); INVALID_REQUEST (bad date, a table that is not backed up); BACKUP_NOT_CONFIGURED; BACKUP_SET_INCOMPLETE (no manifest); BACKUP_MANIFEST_INVALID; BACKUP_TABLE_NOT_IN_SET (a table added after that night: the card skips it, not a failure); BACKUP_TABLE_TOO_LARGE (over 20,000 rows). A file missing, unreadable, with a wrong checksum or row count, or a bad line is reported per file (`verified: false`); a set whose files are fine but whose rows do not add up reports DUPLICATE_ID / ROW_COUNT_MISMATCH.

## 5. Persistence / external side effects
- Reads: the 19 backed-up tables (one table per compare, by pages), the Drive backup folder through the signed bridge (`backupList`, `backupRead`).
- Writes: none.

## 6. Acceptance trace
- Test case IDs: `BR-01`, `BR-02`, `BR-03`, `BR-04`, `BR-05`, `BR-06` (`backend/core/tests/backup-review.test.mjs`), `BK-11` (bridge read, `backend/gas/tests/drive-backups.test.mjs`), `BRV-UI-01`.. (frontend).
- Live proof: compare every table of the latest set on the live system = go-live checklist B2 (restore drill).

## 7. Development notes / explicit gaps
Built 2026-12-03 (backend 0.9.112). Compare reads the whole current table (capped at 20,000 rows) and the set's files; a larger table needs a paged design.

## 8. Approval conditions
PR 4 (restore rows) and PR 5 (full restore) each need the owner's OK.

## 9. GitHub Mermaid Preview
```mermaid
sequenceDiagram
  autonumber
  actor Admin as systemadmin (SYSTEM_ADMIN, web app)
  participant Core as p6vc-core
  participant Bridge as GAS media bridge
  participant Drive as Drive backup folder (private)
  participant DB as Firestore
  Admin->>Core: system.backup.list
  Core->>Core: session user == P6VC_DATA_OWNER_USER_ID (else FORBIDDEN)
  Core->>Bridge: backupList (signed)
  Bridge->>Drive: files named p6vc-YYYYMMDD-* in the backup folder only
  Core-->>Admin: sets (date, complete = manifest exists, files, bytes)
  Admin->>Core: system.backup.compare {date, table}
  alt No manifest for that date
    Core-->>Admin: BACKUP_SET_INCOMPLETE (never used)
  else Complete set
    Core->>Bridge: backupRead manifest, then each part of the table
    Core->>Core: size + sha256 + rows per file, every line decodable (the restore drill)
    loop pages of 500 in document-id order
      Core->>DB: scanRaw(table)
    end
    Core->>Core: compare row by row (same / changed / missing now / new since)
    Core-->>Admin: verified, per-file problems, counts, up to 20 ids per kind (no row content)
  end
```
