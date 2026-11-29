# UC-RET-01 — Cancel vehicle and list retention work due
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** REGISTRATION_ADMIN (cancel) / SYSTEM_ADMIN (due list)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `vehicles.cancel`, `retention.listDue` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/vehicle-admin.mjs`, `backend/core/src/use-cases/photos-retention-audit.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Vehicle ACTIVE; Registration Admin has vehicle.update; retention_days configured; due listing requires retention.read.

## 3. Successful outcome / postconditions
Mark vehicle INACTIVE, revoke ACTIVE QR tokens, create WAITING_RETENTION job; later due list excludes legal holds.

## 4. Failure and alternate paths
Unauthorized cancel, missing policy, already inactive vehicle, legal hold or not-due jobs excluded from due list.

## 5. Persistence / external side effects
- `vc_vehicles`
- `vc_qr_tokens`
- `vc_retention_jobs`
- `vc_settings`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-06`, `EDGE-07`, `GAS-FLOW.CANCEL`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`, `backend/gas/tests/acceptance-failures.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **C3_CANCEL_WIRED / LIVE_API_VERIFIED / BROWSER_UAT_OPEN**; retention scheduling/notification and business acceptance are not delivered by that wiring.

## 7. Development notes / explicit gaps
Baseline envisions DELETION_PENDING_APPROVAL + notification trigger; current implementation creates WAITING_RETENTION and lists due jobs but does not implement the notification scheduler. Explicit gap.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Admin as REGISTRATION_ADMIN
  actor Sys as SYSTEM_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Vehicle as use-cases/vehicle-admin.mjs
  participant Retention as use-cases/photos-retention-audit.mjs
  participant DB as Firestore
  Admin->>FE: Cancel a registered vehicle
  FE->>Core: vehicles.cancel(vehicleId)
  Core->>Core: Session check, require vehicle.update
  Vehicle->>DB: ACTIVE vehicle with its version + its ACTIVE QR rows
  alt Cancellable
    Vehicle->>DB: ONE commit: vehicle INACTIVE, every ACTIVE QR revoked, WAITING_RETENTION job, audit
    Core-->>FE: INACTIVE
  else Not an ACTIVE vehicle or no retention policy
    Core-->>FE: NOT_FOUND / RETENTION_POLICY_NOT_CONFIGURED
  end
  Sys->>FE: Open retention
  FE->>Core: retention.listDue(limit)
  Core->>Core: Require retention.read
  Retention->>DB: Due WAITING_RETENTION jobs without a legal hold
  Core-->>FE: Due jobs
  Note over Core,DB: No scheduler or notification yet: an admin opens the list
```
