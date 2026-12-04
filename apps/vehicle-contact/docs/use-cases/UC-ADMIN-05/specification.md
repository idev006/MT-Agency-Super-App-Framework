# UC-ADMIN-05 — Initialize the system before go-live (one-time job)
**Status:** JOB_RUN_ONCE; SYSTEM_INITIALIZED

PREVIEW live proof 2026-11-29 (run 46255819426, execution p6vc-system-init-g74w9, exit 0, read-only): status PASS, deleteTotal 872 (vc_users 325, vc_organizations 64, vc_change_audit 59, vc_sessions 20, vc_security_events 20, ...), kept organization 1 (a Thai-named test organization ending "ทดสอบ P6", not matched by the test-name rule, the owner decides at go-live), kept settings 4, warnings 0, lockHeld false; run with the synthetic test admin, so the digest is not for go-live. The workflow could not print the JOB line (deployer lacked Logs Viewer) — report read in Cloud Shell; the setup script now grants roles/logging.viewer. Owner re-ran the setup 2026-11-29 (script sha256 658cb698… = commit cebce39; deployer: roles/logging.viewer, SETUP_DONE); PREVIEW run 46257172929 then printed the JOB line in the workflow itself (PASS, same 872 rows, same digest). Owner decision 2026-11-29 on the kept organization ending "ทดสอบ P6": "เก็บไว้" — it stays at go-live (no change to the test-name rule). Owner decisions 2026-11-29 for APPLY: campaigns "ลบ แคมเปญ" (deleted, as the job already does: vc_campaigns in toDelete), test-era audit deletion "ยอมรับ" (accepted). Real admin to keep: owner "systemadmin" (2026-11-29); owner asked Claude to create it ("ให้คุณช่วยสร้าง"): created through users.create + users.assignRoles (SYSTEM_ADMIN + REGISTRATION_ADMIN, same as the test admin) with a random temporary password never shown or stored — the owner sets their own with Reset password; read back ACTIVE. PREVIEW run 46264493169 with systemadmin kept: PASS, deleteTotal 887 (vc_users 326 = every other user incl. the test admin, vc_organizations 64, vc_campaigns 2, vc_change_audit 61), 1 organization and 4 settings kept, 0 warnings. The digest changes whenever data changes: on APPLY day run PREVIEW first and use that digest. APPLY RUN 2026-11-29 (owner: "รัน APPLY", then "Confirm APPLY" after the fresh PREVIEW run 46265951169 = 900 rows): workflow run 46266156600, every step success — Firestore export SUCCESSFUL to gs://p6vc-init-backup-mt-iam-core-2026/init-20261129 (kept 90 days), job execution p6vc-system-init-wwd8n: PASS, result INITIALIZED, deleted 903 rows (vc_users 326, vc_user_roles 327, vc_organizations 64, vc_change_audit 64, vc_sessions 31, vc_security_events 30, vc_lookup_audit 13, vc_operation_journal 12, vehicles/contacts/QR/photos/staging 28, campaigns 2, others 6), Drive DONE 10 files to the trash, 1 organization kept, 0 warnings; p6vc-core P6VC_SYSTEM_RESET=DISABLED; read-back PREVIEW = SYSTEM_ALREADY_INITIALIZED (initializedAt 2026-11-29T13:14:20.085Z). Independent check: core /health ready 0.9.77; the test admin login now answers INVALID_CREDENTIALS (deleted). Kept: master tables, systemadmin (password set by its owner 13:03), the organization "หน่วยงานทดสอบ P6", 4 settings. Consequence: the live suite (L4/L5 of p6vc-full-test) can no longer sign in — live tests need a separate test database (owner decision open); offline layers still run. APPLY has not run; it waits for the owner on go-live day.
**Actor:** Owner, through the manual GitHub Actions workflow (no web button)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md). Decision: VC-ADR-039 (reset), VC-ADR-060 (paged), VC-ADR-062 (split into UC-ADMIN-04 / UC-ADMIN-05).
- Job: `system-init` (Cloud Run Job, modes PREVIEW read-only / APPLY) run by the workflow `system-init-job.yml` (run once 2026-11-29; the workflow was removed 2026-12-04 — owner "Remove both"; a later init uses UC-ADMIN-06/07 in the web app). No API operation.
- Implementation (p6vc-core): `backend/core/src/use-cases/system-init.mjs` (job logic, marker / lock, keep rule ported from the owner's `--init` rule in `backend/gas/scripts/purge-synthetic-residue.mjs`), registered in `backend/core/src/facade/jobs.mjs`, inputs in `backend/core/src/job.mjs` (backend 0.9.77). Workflow `.github/workflows/system-init-job.yml` (PREVIEW / APPLY: export → job with the backup URI → reset off on Cloud Run → PREVIEW read-back) and the one-time setup `apps/vehicle-contact/ops/system-init-setup.sh` (private bucket in asia-southeast3, objects deleted after 90 days, export permission for the deployer, bucket write for the Firestore service agent) — VC-ADR-062 PR 3.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec). Design brief: [BRIEF_TESTDATA_RESET_AND_SYSTEM_INIT_20261129](../../briefs/BRIEF_TESTDATA_RESET_AND_SYSTEM_INIT_20261129.md).

## 2. Preconditions
Not initialized before; the named admin user id is an ACTIVE SYSTEM_ADMIN; the owner reviewed the PREVIEW and accepted that the test-era audit trail is deleted (kept in the export); a successful Firestore export URI is passed to APPLY.

## 3. Successful outcome / postconditions
Only master tables, the named admin (with its roles, permissions and identities), its organization and parent chain, and real organizations remain; test accounts, test organizations (P6VC*, CR probe*), every transactional row and stale vc_settings rows are deleted; Drive photos go to the trash (looped until done); the marker system_initialized holds the backup URI, run label and admin; ONE SYSTEM_INIT audit row; the reset switch is turned off on Cloud Run; a second PREVIEW reads back "nothing left".

## 4. Failure and alternate paths
SYSTEM_ALREADY_INITIALIZED; INIT_ADMIN_INVALID; INIT_APPROVAL_INVALID; INIT_PLAN_STALE (keep set changed since the preview); INIT_BACKUP_REQUIRED (no successful export URI); INIT_LABEL_USED; another init in progress (lock).

## 5. Persistence / external side effects
- `vc_users`
- `vc_user_roles`
- `vc_organizations`
- `vc_settings`
- `vc_vehicles`
- `vc_sessions`
- `vc_change_audit`
- `vc_lookup_audit`

## 6. Acceptance trace
- Test case IDs: `INIT-01`, `INIT-02`, `INIT-03`, `INIT-04`, `INIT-05`, `INIT-06`, `INIT-07`.
- Executable: `backend/core/tests/system-init.test.mjs` (INIT-01…07, RESET-G1/G2). Live proof: PREVIEW on DEV only (with PR 3); APPLY is run once, on the go-live day, when the owner orders it.

## 7. Development notes / explicit gaps
Owner decisions still open (before APPLY): keep or delete campaigns; backup lifetime (proposed 90 days); live tests after go-live need a separate test database; the list of real organizations is confirmed from the PREVIEW.

## 8. Approval conditions
Owner approves the PREVIEW plan and types INIT_P6VC_ONCE; the export must be SUCCESSFUL; read back with a second PREVIEW.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Owner (GitHub Actions)
  participant WF as system-init-job.yml
  participant GCS as Cloud Storage backup (private, set lifetime)
  participant Job as Cloud Run Job system-init
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive)
  participant Run as Cloud Run p6vc-core
  Owner->>WF: Run PREVIEW (admin user id)
  WF->>Job: Execute system-init PREVIEW (read only)
  Job->>DB: Read marker, users, organizations, vc_settings keys, COUNTs
  alt Already initialized
    Job-->>Owner: SYSTEM_ALREADY_INITIALIZED
  else Admin id is not an ACTIVE SYSTEM_ADMIN
    Job-->>Owner: INIT_ADMIN_INVALID
  else Plan ready
    Job-->>Owner: Counts, organizations kept and deleted by name, settings keys, keep-set digest
  end
  Owner->>Owner: Review the dry run, accept the audit-trail loss (the export is the record)
  Owner->>WF: Run APPLY (INIT_P6VC_ONCE, admin user id, keep-set digest, new run label)
  WF->>WF: Check typed approval and inputs
  WF->>GCS: gcloud firestore export (whole database)
  WF->>WF: Wait for the export, require SUCCESSFUL
  alt Export not successful
    WF-->>Owner: STOP, nothing deleted
  else Export successful
    WF->>Job: Execute system-init APPLY with the backup URI
    Job->>DB: Claim lock system_init_in_progress (refuse if marker or another lock)
    Job->>DB: Re-plan, keep-set digest must equal the preview, label never used
    loop Chunks of 400 until only kept rows remain
      Job->>DB: Delete (keep master, the admin with its roles and identities, its organization chain, real organizations)
    end
    loop Until Drive reports more false
      Job->>Bridge: trashAll photos (Drive trash)
    end
    Job->>DB: Marker system_initialized (backup URI, label, admin) and ONE SYSTEM_INIT audit row, release the lock
    Job-->>WF: Report counts only
    WF->>Run: gcloud run services update P6VC_SYSTEM_RESET=DISABLED (no redeploy)
    WF->>Job: Execute system-init PREVIEW again as the read-back
    Job-->>Owner: Initialized, nothing left to delete, backup URI
  end
```
