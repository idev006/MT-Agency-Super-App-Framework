# UC-ADMIN-03 — System settings and public health check
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** SYSTEM_ADMIN / anonymous monitor (health only)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `system.health`, `system.config.get`, `system.config.update`, `system.reset.preview`, `system.reset.execute` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/api/groups/system/SystemGroup.js`, `backend/core/src/use-cases/settings.mjs`, `backend/core/src/use-cases/system-reset.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Public health may be checked without credentials; settings require a server-verified SYSTEM_ADMIN session.

## 3. Successful outcome / postconditions
Health returns minimal status; settings allow idle_timeout_minutes (1–480) and retention_days (1–3650), audit writes.

## 4. Failure and alternate paths
Unauthorized get/update, unsupported keys, invalid integer ranges are denied; health must not disclose secrets.

## 5. Persistence / external side effects
- `vc_settings`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `LIVE-01`, `LIVE-02`, `ACTOR-01`, `MATRIX-00`.
- Executable evidence references: `backend/gas/tests/actor-rbac-matrix.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN** for delivered System Admin settings screens; public health is also live-smoke verified.

## 7. Development notes / explicit gaps
Health is a special public route in Router, not one of the 50 session-protected RBAC operations (5 roles × 50 = 250 checks).

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Monitor as Uptime check
  actor Admin as SYSTEM_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Settings as use-cases/settings.mjs + system-reset.mjs
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive)
  Monitor->>Core: GET or POST system.health (public)
  Core-->>Monitor: Version and status, no store read, no secrets
  Admin->>FE: Open system settings
  FE->>Core: system.config.get
  Core->>Core: Session check, require system.settings.read
  Core->>Settings: configGet
  Settings->>DB: vc_settings + a COUNT per log kind in one round
  Core-->>FE: Settings, person types, photo rules, log policy, log counts
  Admin->>FE: Change settings (numbers, person types, photo rules, log policy)
  FE->>Core: system.config.update(values)
  Core->>Core: Require system.settings.manage
  alt Every key valid (required logs stay on, days in range)
    Settings->>DB: Planned rows + one audit row per entry in ONE batch
    Core-->>FE: Fresh settings view
  else Any key invalid
    Core-->>FE: INVALID_SETTINGS / INVALID_LOG_POLICY / LOG_REQUIRED (nothing saved)
  end
  Admin->>FE: Reset data for test or set-up (VC-ADR-039)
  FE->>Core: system.reset.preview(keepUsers, keepCampaigns)
  Core->>Core: Require system.reset and the host switch P6VC_SYSTEM_RESET
  Settings->>DB: Count the rows to delete and keep, plan digest
  Core-->>FE: Counts, Drive file count, confirmation phrase
  FE->>Core: system.reset.execute(confirmation, password, planDigest)
  alt Phrase, password and plan unchanged
    Settings->>DB: Delete non-master rows in chunks of 400
    Settings->>Bridge: trashAll (Drive trash, not permanent)
    Settings->>DB: SYSTEM_RESET audit
    Core-->>FE: Deleted counts and Drive status
  else Wrong phrase or password, stale or too large plan, switch off
    Core-->>FE: RESET_CONFIRMATION_INVALID / INVALID_CREDENTIALS / RESET_PLAN_STALE / RESET_PLAN_TOO_LARGE / OPERATION_DISABLED
  end
  Note over Core,DB: Every later log write follows the policy: a switched-off kind is not written, a kept row gets expire_at (Firestore TTL)
```
