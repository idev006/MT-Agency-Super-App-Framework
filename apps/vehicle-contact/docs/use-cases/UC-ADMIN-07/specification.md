# UC-ADMIN-07 — Init for real use (clean the system for go-live)
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** systemadmin only (the data owner named by P6VC_DATA_OWNER_USER_ID), in the web app

## 1. Authority and scope
- Design brief: [BRIEF_DEMO_AND_PRODUCTION_INIT_20261130](../../briefs/BRIEF_DEMO_AND_PRODUCTION_INIT_20261130.md) (v6: §2 design, §3 sequence, §11 review, §14 press limits and backup, §16 UI/UX) and its mockup. Decision: VC-ADR-068.
- Job: `system-lifecycle` (Cloud Run Job, own service account `p6vc-lifecycle-job`; it acts only on a single-use work order the core writes after the e-mail code). Planned API (B3, not in the inventory yet): `system.lifecycle.preview`, `system.lifecycle.requestCode`, `system.lifecycle.start`, `system.lifecycle.status` (data owner only) and the public `system.mode`.
- The one-time job `system-init` (UC-ADMIN-05) and its GitHub workflow stay as the emergency path; UC-ADMIN-04 (test-data reset) stays off.
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
As UC-ADMIN-06 (data owner, press limits (data-owner setting; defaults 1 a day, 1 hour apart in PRODUCTION), phrase, password, e-mail code); organizations kept and deleted are listed by name in the preview.

## 3. Successful outcome / postconditions
Usage, demo and test data are deleted (organizations named "(สาธิต)" or created after the latest DEMO run count as demo); master tables, systemadmin, its organization chain and real organizations remain; audit and logs kept when the system was already in PRODUCTION; a backup export first when in PRODUCTION; system_mode = PRODUCTION (labels on every page say so); one lifecycle history row kept for good; e-mails: code, started, done.

## 4. Failure and alternate paths
As UC-ADMIN-06: FORBIDDEN; LIFECYCLE_RATE_LIMIT; INVALID_CREDENTIALS; code checks; LIFECYCLE_PLAN_STALE; run in progress; MAIL_UNAVAILABLE; backup not SUCCESSFUL in PRODUCTION = nothing deleted.

## 5. Persistence / external side effects
- `vc_users`
- `vc_user_roles`
- `vc_organizations`
- `vc_settings`
- `vc_vehicles`
- `vc_vehicle_contacts`
- `vc_qr_tokens`
- `vc_vehicle_photos`
- `vc_registration_requests`
- `vc_change_requests`
- `vc_campaigns`
- `vc_sessions`
- `vc_change_audit`
- `vc_lookup_audit`
- `vc_security_events`
- Drive photos to the Drive trash; e-mail to the Apps Script owner's Gmail only (the address is not stored anywhere); a Firestore export to the private backup bucket when the system is in PRODUCTION.

## 6. Acceptance trace
- Test case IDs (planned with B3–B5): `LC-01`, `LC-02`, `LC-03`, `LC-04`, `LC-05`, `LC-06`, `LC-07`, `LC-08`, `LC-09`, `LC-10`, `LC-11`, `LC-12`, `LC-13`, `LC-14`.
- Live proof after B5: the owner presses UC-ADMIN-06 once; Claude reads the result back (read-only) and checks the e-mails' arrival with the owner.

## 7. Development notes / explicit gaps
Design approved 2026-11-30 (brief v6 + mockup). Replaces the earlier "DEMO clean-up run" idea. Build as UC-ADMIN-06.

## 8. Approval conditions
Each build PR (B2–B5) needs the owner's OK; B2 needs the owner's one-time Apps Script authorization (send mail), B4 the owner's Cloud Shell run of the service-account setup (`ops/lifecycle-setup.sh`). B4 built (backend 0.9.85): job `system-lifecycle` (`backend/core/src/use-cases/system-lifecycle-job.mjs`), demo set (`demo-set.mjs`), backup export gateway, tests `JOB-01`..`JOB-04` (`backend/core/tests/system-lifecycle-job.test.mjs`). B5 built (frontend 0.9.34): settings → tab ข้อมูลระบบ (`frontend/src/features/settings/components/SystemLifecyclePanel.vue`, `LifecycleInitDialog.vue`, `CodeInput.vue`), the code-address card on บัญชีและความปลอดภัย (`OwnerEmailCard.vue`), mode words + demo banner (`frontend/src/domain/settings/system-mode.js`); tests `LC-UI-01`..`07`, `LC-E2E-01`..`04`.

## 9. GitHub Mermaid Preview
```mermaid
sequenceDiagram
  autonumber
  actor Admin as systemadmin (data owner, web app)
  participant Core as p6vc-core
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive + owner Gmail)
  participant Job as Cloud Run Job system-lifecycle
  participant GCS as Cloud Storage backup (90 days)
  Admin->>Core: system.lifecycle.preview {kind: PRODUCTION}
  Core->>Core: session user == P6VC_DATA_OWNER_USER_ID (else FORBIDDEN)
  Core->>DB: Read system_mode, lock, history (1 a day; 1 hour apart in PRODUCTION), COUNTs, organizations by name, live sessions
  alt Press limit reached
    Core-->>Admin: LIFECYCLE_RATE_LIMIT with the time it may be pressed again
  else Plan ready
    Core-->>Admin: Plan (organizations kept / deleted by name, incl. those made during the demo), planDigest, phrase, users online now
  end
  Admin->>Admin: Review, confirm dialog, type the phrase (red box and a longer phrase when mode is already PRODUCTION)
  Admin->>Core: system.lifecycle.requestCode {kind, planDigest, password}
  Core->>Core: Check the password, 3 codes an hour
  Core->>DB: Store HMAC of the 6-digit code, kind, planDigest, expiry 10 minutes
  Core->>Bridge: mailOwner (signed) code for "Init for real use"
  Core-->>Admin: expiresAt, maskedEmail
  Admin->>Core: system.lifecycle.start {kind, planDigest, confirmation, code}
  Core->>DB: Check code, phrase, plan unchanged, no run in progress; single-use work order runId
  Core->>Job: Run system-lifecycle with runId only
  Core-->>Admin: runId
  Job->>DB: Read the work order, take the lock (60 minutes)
  alt mode is PRODUCTION (real data)
    Job->>GCS: Firestore export of the whole database, must be SUCCESSFUL (else stop, nothing deleted)
  else mode is PREPARED or DEMO (synthetic data)
    Job->>Job: No backup
  end
  loop Chunks of 400
    Job->>DB: Delete usage, demo and test data (keep master tables, systemadmin, its organization chain, real organizations; audit and logs kept when mode was PRODUCTION)
  end
  Job->>Bridge: trashAll photos (Drive trash)
  Job->>DB: system_mode = PRODUCTION, lifecycle history row (kept for good), release the lock
  Job->>Bridge: mailOwner "done" (counts, backup URI)
  loop Every 5 seconds until done
    Admin->>Core: system.lifecycle.status {runId}
    Core-->>Admin: phase and counts
  end
```
