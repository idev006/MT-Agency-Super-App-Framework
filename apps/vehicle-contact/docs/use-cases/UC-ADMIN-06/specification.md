# UC-ADMIN-06 — Init for presentation (demo data, repeatable)
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** systemadmin only (the data owner named by P6VC_DATA_OWNER_USER_ID), in the web app

## 1. Authority and scope
- Design brief: [BRIEF_DEMO_AND_PRODUCTION_INIT_20261130](../../briefs/BRIEF_DEMO_AND_PRODUCTION_INIT_20261130.md) (v6: §2 design, §3 sequence, §11 review, §14 press limits and backup, §16 UI/UX) and its mockup. Decision: VC-ADR-068.
- Job: `system-lifecycle` (Cloud Run Job, own service account `p6vc-lifecycle-job`; it acts only on a single-use work order the core writes after the e-mail code). API (B3, backend 0.9.84): `system.mode`, `system.lifecycle.preview`, `system.lifecycle.requestCode`, `system.lifecycle.start`, `system.lifecycle.status`, `system.ownerEmail.get`, `system.ownerEmail.requestChange`, `system.ownerEmail.confirmChange` — data owner only (`system.mode` public). The job `system-lifecycle` (B4) and the screen (B5) are still to come: start answers LIFECYCLE_RUNNER_NOT_CONFIGURED until B4.
- The one-time job `system-init` (UC-ADMIN-05) and its GitHub workflow stay as the emergency path; UC-ADMIN-04 (test-data reset) stays off.
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
The session user is the data owner (P6VC_DATA_OWNER_USER_ID); the press limits allow it (a setting only the data owner changes, within safe ranges; defaults 3 a day, 10 minutes apart; 1 hour apart when the system is in PRODUCTION); no lifecycle run in progress; the owner reviewed the preview, typed the phrase, re-entered the password and the 6-digit code sent to the Apps Script owner's Gmail; the demo accounts' password is set in the dialog.

## 3. Successful outcome / postconditions
Usage data is deleted (master tables, systemadmin, its organization chain and real organizations kept; audit and logs kept when the system was in PRODUCTION; a backup export first when in PRODUCTION) and the deterministic demo set is inserted: 3 organizations named "(สาธิต)", 6 demo accounts in every role with the password set by the admin (hash only), 20 vehicles with contacts, QR and sample photos, 3 pending registrations, 2 change requests, 1 campaign; system_mode = DEMO; one lifecycle history row kept for good; e-mails: code, started, done.

## 4. Failure and alternate paths
FORBIDDEN (not the data owner); LIFECYCLE_RATE_LIMIT (with the time it may be pressed again); INVALID_CREDENTIALS; code wrong / expired / used / for another kind (5 tries); LIFECYCLE_PLAN_STALE; another run in progress (lock, 60 minutes); MAIL_UNAVAILABLE (no code = no run); backup not SUCCESSFUL in PRODUCTION = nothing deleted; a failed job = FAILED + e-mail.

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
Design approved 2026-11-30 (brief v6 + mockup, owner "Approve, start PR A"; this PR: "Start PR B1"). Build: B2 e-mail, B3 core, B4 job + demo set + IAM, B5 screen.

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
  Admin->>Core: system.mode (public, every page: PREPARED / DEMO / PRODUCTION label)
  Admin->>Core: system.lifecycle.preview {kind: DEMO}
  Core->>Core: session user == P6VC_DATA_OWNER_USER_ID (else FORBIDDEN)
  Core->>DB: Read system_mode, lock, history (press limits), COUNTs, users and organizations, live sessions
  alt Press limit reached (3 a day, 10 minutes apart; 1 hour apart in PRODUCTION)
    Core-->>Admin: LIFECYCLE_RATE_LIMIT with the time it may be pressed again
  else Plan ready
    Core-->>Admin: Plan (delete / keep / demo set), planDigest, phrase, mode, users online now
  end
  Admin->>Admin: Review, confirm dialog, type the phrase (red box and a longer phrase when mode is PRODUCTION)
  Admin->>Core: system.lifecycle.requestCode {kind, planDigest, password}
  Core->>Core: Check the password (INVALID_CREDENTIALS), 3 codes an hour
  Core->>DB: Store HMAC of the 6-digit code, kind, planDigest, expiry 10 minutes
  Core->>Bridge: mailOwner (signed) code for "Init for presentation"
  Bridge-->>Core: Sent, masked address
  Core-->>Admin: expiresAt, maskedEmail
  Admin->>Core: system.lifecycle.start {kind, planDigest, confirmation, code, demoPassword}
  Core->>DB: Check code (5 tries), phrase, plan unchanged, no run in progress
  Core->>DB: Work order runId (single use, 15 minutes, hash of the demo accounts' password), code used
  Core->>Job: Run system-lifecycle with runId only (permission on this one job)
  Core->>Bridge: mailOwner "started"
  Core-->>Admin: runId
  Job->>DB: Read the work order (missing, used or expired = stop), take the lock (60 minutes)
  opt mode is PRODUCTION only
    Job->>GCS: Firestore export of the whole database, must be SUCCESSFUL (else stop, nothing deleted)
  end
  loop Chunks of 400
    Job->>DB: Delete usage data (keep master tables, systemadmin, its organization chain, real organizations; audit and logs kept in PRODUCTION)
  end
  Job->>Bridge: trashAll old photos (Drive trash)
  Job->>DB: Insert the demo set (3 demo organizations, 6 demo accounts, 20 vehicles, QR, pending requests, campaign)
  Job->>Bridge: Upload the 4 sample photos
  Job->>DB: system_mode = DEMO, lifecycle history row (kept for good), release the lock
  Job->>Bridge: mailOwner "done" (counts only)
  loop Every 5 seconds until done
    Admin->>Core: system.lifecycle.status {runId}
    Core-->>Admin: phase and counts, then the demo account names (no passwords)
  end
  opt Change the address the codes go to (Account and security page)
    Admin->>Core: system.ownerEmail.get
    Admin->>Core: system.ownerEmail.requestChange {password, newEmail}
    Core->>Bridge: mailOwner code to the OLD address, mailOwner code to the NEW address
    Admin->>Core: system.ownerEmail.confirmChange {oldCode, newCode}
    Core->>DB: data_owner_email = new address, audit DATA_OWNER_EMAIL_CHANGED
    Core->>Bridge: mailOwner notice to both addresses
  end
```
