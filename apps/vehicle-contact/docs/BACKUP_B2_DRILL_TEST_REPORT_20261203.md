# Backup test plan + B2 restore drill — report (2026-12-03)

Owner 2026-12-03: "คุณและทีม วางแผน testcases และ ดำเนินการแผนและรายงาน". Scope: the free nightly backup and backup review
(VC-ADR-078 PR 1–3, backend 0.9.112, GAS @167, FE 0.9.62). Team: tech lead (plan + run) and a QA reviewer (read-only gap
review of the tests against brief R1–R13). Synthetic DEV data only. Every live check was read only: nothing was written
to Firestore or Drive.

## Result

**PASS — go-live B2 done.** The 3 Dec 2026 set is complete and restorable. All 16 part files match the manifest on size,
sha256 and row count, and every line decodes. All 19 tables pass through the real `backupCompare` use case, and no row is
missing from the live database. Each fault drill was caught with the correct code.

## Test plan and results

| ID | Level | Case | Result |
|---|---|---|---|
| T-OFF-1 | offline | core suite (BK-03..10, BR-01..06 and all others) | **289/289 pass** |
| T-OFF-2 | offline | bridge tests BK-01, 02, 02b–d, 11 + housekeeping HK-05 | **12/12 pass** |
| T-OFF-3 | offline | web unit BRV-UI-01..03 + page bar | **9/9 pass** |
| T-OFF-4 | offline | e2e BRV-E2E-01 (desktop + phone, axe) | **2/2 pass** |
| T-LIVE-1 | live Drive | backup folder: 16 parts + manifest = 17 files, no stray or shared file | PASS: 17 files; a search for anything not `limited` (private) returned **0** |
| T-LIVE-2 | live Drive | every Drive file size = manifest `bytes` | PASS: 16/16 equal |
| T-LIVE-3 | independent | files downloaded via the Drive connector, `sha256sum` (not the app's code) = manifest `sha256` | PASS: 16/16 equal |
| T-LIVE-4 | live | live suite through the core, run on this deploy: SYSTEM.BACKUP.LIST / COMPARE refused for the non-owner admin | PASS: 123/123 + DATA_PROOF + SUITE_PURGE (run at the 0.9.112 deploy) |
| D0 | drill | `backupList` over the real files | 1 set 20261203, complete, 17 files, 2,255,650 bytes |
| D1 | drill | real `backupCompare` on all 19 tables, against live Firestore through the real core store adapter | **19/19 verified**, 0 problems |
| D2 | fault | one byte changed in a part | `CHECKSUM_MISMATCH`, verified=false |
| D3 | fault | a part missing | `FILE_MISSING` |
| D4 | fault | manifest missing | `BACKUP_SET_INCOMPLETE` (set never used) |
| D5 | fault | a part unreadable | `FILE_UNREADABLE` |
| D6 | fault | bad date `2026-12-03` / `2026120` / `../x` | `INVALID_REQUEST` ×3 |
| D7 | fault | excluded table `vc_sessions` | `INVALID_REQUEST` |
| D8 | fault | a user who is not the data owner | `FORBIDDEN` |
| D9 | fault | one row removed from a part | `CHECKSUM_MISMATCH` |

### D1 — backup (05:08 UTC) vs live data (~07:30 UTC)

| Table | Backup = manifest | Now | Same | Changed | Missing now | New since |
|---|---:|---:|---:|---:|---:|---:|
| vc_campaigns | 7 | 7 | 7 | 0 | 0 | 0 |
| vc_change_audit | 1,251 | 1,333 | 1,251 | 0 | 0 | 82 |
| vc_change_requests | 3 | 3 | 3 | 0 | 0 | 0 |
| vc_lookup_audit | 80 | 90 | 80 | 0 | 0 | 10 |
| vc_operation_journal | 384 | 408 | 384 | 0 | 0 | 24 |
| vc_organizations | 5 | 5 | 5 | 0 | 0 | 0 |
| vc_qr_tokens | 122 | 122 | 122 | 0 | 0 | 0 |
| vc_reference_values | 646 | 646 | 646 | 0 | 0 | 0 |
| vc_registration_requests | 135 | 135 | 135 | 0 | 0 | 0 |
| vc_retention_jobs | 0 | 0 | 0 | 0 | 0 | 0 |
| vc_security_events | 165 | 188 | 165 | 0 | 0 | 23 |
| vc_settings | 12 | 12 | 10 | 2 | 0 | 0 |
| vc_user_identities | 0 | 0 | 0 | 0 | 0 | 0 |
| vc_user_permissions | 0 | 0 | 0 | 0 | 0 | 0 |
| vc_user_roles | 12 | 12 | 12 | 0 | 0 | 0 |
| vc_users | 9 | 9 | 9 | 0 | 0 | 0 |
| vc_vehicle_contacts | 121 | 121 | 121 | 0 | 0 | 0 |
| vc_vehicle_photos | 605 | 605 | 605 | 0 | 0 | 0 |
| vc_vehicles | 121 | 121 | 121 | 0 | 0 | 0 |

The "new since" rows are audit, journal and security rows written by the live suite and the deploy after the backup. The
2 changed settings rows were changed after the backup. Every row that was unchanged decodes back byte for byte to the
live document, so the encode/decode round trip is proven on real data.

## How the drill ran (reproducible)

1. The 17 files were downloaded read-only from the backup folder with the Google Drive connector, to the session
   scratchpad (not committed).
2. `sha256sum` was run on them and compared with the manifest.
3. A script called the **real** `backupList` / `backupCompare` from `backend/core/src/use-cases/backup-review.mjs`:
   - media = the downloaded files;
   - store = `createFirestoreStoreAsync` + `createSdkGateway` on the live project (read only);
   - sha256 = `BACKUP_CODEC` from `facade/jobs.mjs`.
   It printed counts and codes only.
4. The fault drills ran on in-memory copies. Drive was not touched.

What this does not cover: the data owner pressing the button in the web app. That path is covered by the e2e test
(mock), the live suite (refusal for non-owners) and the same use-case code. The owner can still run it any time for
their own confidence (settings → ข้อมูลระบบ → สำรองข้อมูล).

## QA gap review (findings, not yet fixed)

| # | Risk | Severity | Note |
|---|---|---|---|
| G1 | Adding a new table to the schema makes every older set fail review with `BACKUP_MANIFEST_INVALID` (`backup-review.mjs:40`) | medium | should report "not in this set" |
| G2 | A manual re-run on the same night that fails half way: `backupPut` trashes the older copy of the same name; the older manifest still says complete | medium | the files go to the Drive trash (30 days) and review would show `CHECKSUM_MISMATCH`, so no silent loss, but that night's set is unusable |
| G3 | Unsupported Firestore types (GeoPoint, Bytes, reference) become plain maps before the encoder check | low | the app writes none of them (code search: 0); the D1 round trip proves the real data |
| G4 | Untested branches: ROW_COUNT_MISMATCH / BAD_LINE, a manifest put that fails, `backupList` paging, trash failure, mail failure, part split at exactly 4 MiB, a duplicate id across parts, a part file not in the manifest | low | add tests |
| G5 | The manifest has no checksum of its own; editing a part and the manifest together passes | accepted | same trust level as Drive (VC-ADR-078) |

**Fixed in backend 0.9.113 / FE 0.9.63** (owner 2026-12-03 "Yes, start it"):

- G1: compare answers `BACKUP_TABLE_NOT_IN_SET`; the card shows "— ข้าม" and the drill still passes.
- G2: a re-run on a night whose set is complete keeps it (`existing: true`, nothing written or trashed).
- A set whose files are fine but whose rows do not add up now names the reason: `DUPLICATE_ID` / `ROW_COUNT_MISMATCH`.
- G4: tests BK-12, BK-12b, BK-07c, BK-05c, BK-05d, BK-04e, BK-06b, BK-13, BR-07, BR-08 (`backend/core/tests/backup-edge.test.mjs`) and BRV-UI-04.

G3 and G5 are left as they are (see the table).
