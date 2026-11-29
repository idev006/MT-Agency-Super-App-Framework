# UC-ADMIN-04 — Clear test data (DEV reset)
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** SYSTEM_ADMIN with system.reset (DEV / before go-live only)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md). Decision: VC-ADR-039 (reset), VC-ADR-060 (paged), VC-ADR-062 (split into UC-ADMIN-04 / UC-ADMIN-05).
- API operations: `system.reset.preview`, `system.reset.execute` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`). Web: System settings → the reset panel.
- Implementation (p6vc-core): `backend/core/src/use-cases/system-reset.mjs` (paged since 0.9.76); keep rules `backend/core/src/lib/application/use-cases/SystemResetOperations.js`; host switch `P6VC_SYSTEM_RESET` read in `backend/core/src/server.mjs`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec). Design brief: [BRIEF_TESTDATA_RESET_AND_SYSTEM_INIT_20261129](../../briefs/BRIEF_TESTDATA_RESET_AND_SYSTEM_INIT_20261129.md).

## 2. Preconditions
A SYSTEM_ADMIN session with system.reset; the host switch P6VC_SYSTEM_RESET=ENABLED; the system is not initialized (no system_initialized marker, no system_init_in_progress lock — guard since backend 0.9.77, `backend/core/src/use-cases/system-init.mjs` assertNotInitialized).

## 3. Successful outcome / postconditions
Preview counts every table in one round and returns a plan digest. Execute (phrase RESET P6VC + password every call; unchanged plan on the first call) deletes in chunks of 400 for about 35 s per call, saves progress and answers more:true until done; then the Drive photos go to the Drive trash and ONE SYSTEM_RESET audit row is written. Kept: master tables, every user account and organization (keepUsers, default), campaigns when keepCampaigns, the admin's own session.

## 4. Failure and alternate paths
OPERATION_DISABLED (switch off, or initialized / init running); RESET_CONFIRMATION_INVALID; INVALID_CREDENTIALS; RESET_PLAN_STALE (data changed since the preview); RESET_NOT_FINISHED after 60 calls (web app).

## 5. Persistence / external side effects
- `vc_vehicles`
- `vc_vehicle_contacts`
- `vc_vehicle_photos`
- `vc_qr_tokens`
- `vc_registration_requests`
- `vc_change_requests`
- `vc_campaigns`
- `vc_photo_staging`
- `vc_sessions`
- `vc_lookup_audit`
- `vc_change_audit`
- `vc_security_events`
- `vc_settings`

## 6. Acceptance trace
- Test case IDs: `ACTOR-SYSTEM-RESET`, `N1A-09`, `N1A-10`, `N1A-11`, `RESET-G1`, `RESET-G2`.
- Executable: `backend/gas/tests/system-reset.test.mjs` (legacy acceptance, run through the core), `backend/core/tests/use-cases-n1a.test.mjs`. Live 2026-11-29 (0.9.76): a read-only preview on DEV returned a plan of 24,221 rows (645 master rows kept). RESET-G1/G2 in `backend/core/tests/system-init.test.mjs` (0.9.77).

## 7. Development notes / explicit gaps
Not for live data: after the go-live init (UC-ADMIN-05) the marker makes both operations answer OPERATION_DISABLED for good, even if the host switch is turned on again. Drive files go to the trash (30-day undo); Firestore rows are deleted permanently.

## 8. Approval conditions
Owner confirms each permanent run after the preview counts (owner rule: dry run → preview → confirm → execute → read back).

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Admin as SYSTEM_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Reset as use-cases/system-reset.mjs
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive)
  Admin->>FE: System settings, clear test data
  FE->>Core: system.reset.preview(keepUsers true, keepCampaigns)
  Core->>Core: Session check, require system.reset, switch P6VC_SYSTEM_RESET on
  Reset->>DB: Read marker system_initialized and lock system_init_in_progress
  alt Initialized or init running
    Core-->>FE: OPERATION_DISABLED (never touches live data)
  else DEV, not initialized
    Reset->>DB: ONE round of COUNTs per table
    Core-->>FE: Counts to delete and keep, plan digest, phrase
    Admin->>FE: Type RESET P6VC and the password
    loop Until the plan is done (about 35 s per call)
      FE->>Core: system.reset.execute(phrase, password, digest)
      Reset->>DB: Check marker and lock again (also when resuming)
      Reset->>DB: Delete chunks of 400 (keep master, users, organizations, own session)
      Reset->>DB: Save progress in vc_settings
      Core-->>FE: Deleted so far, more true or false
    end
    Reset->>Bridge: trashAll (Drive trash, 30-day undo)
    Reset->>DB: ONE SYSTEM_RESET audit row
    Core-->>FE: Deleted counts, Drive status
  end
  Note over Core,DB: The marker and lock guard runs at the top of both operations (VC-ADR-062, backend 0.9.77)
```
