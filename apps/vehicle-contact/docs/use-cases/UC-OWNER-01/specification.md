# UC-OWNER-01 — Owner proposes a change; Registration Admin approves
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** OWNER (submit) / REGISTRATION_ADMIN (review)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `changes.submit`, `changes.listPending`, `changes.review`, `vehicles.listMine`, `changes.listMine` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/vehicle-admin.mjs`, `backend/core/src/use-cases/vehicle-own-list.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Owner account authenticated and linked to an ACTIVE vehicle via `owner_user_id`, or has explicit `vehicle.update`; Admin has `vehicle.change.approve`. `vehicles.listMine` and `changes.listMine` additionally require `vehicle.own.read` and derive their owner/submitter scope only from the verified session.

## 3. Successful outcome / postconditions
OWNER discovers own ACTIVE vehicles via `vehicles.listMine`, submits a correction, and tracks it via `changes.listMine`; both use bounded, session-filtered snapshots and minimal DTOs under `vehicle.own.read`. Store `proposed_delta` PENDING with audit. The approver's `changes.listPending` DTO includes `proposedDelta`, and the C1 FE renders the delta diff before APPROVE/REJECT. APPROVE patches authorized vehicle/contact fields with audit; REJECT leaves current vehicle data unchanged.

## 4. Failure and alternate paths
Unverified ownership, empty change, invalid contact phone, unauthorized approver or already-reviewed request denied.

## 5. Persistence / external side effects
- `vc_change_requests`
- `vc_vehicles`
- `vc_vehicle_contacts`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-04`, `GAS-FLOW.OWNER_PROPOSE`, `GAS-FLOW.REG_APPROVE_CHANGE`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN**; C1 approver queue/delta review and C4 `my-vehicles` submit/track flows are wired.

## 7. Development notes / explicit gaps
Anonymous owner verification/claim is not implemented; campaign token alone does not grant owner edit. Ownership and request ownership are never taken from client payloads. C1/C4 wiring and live API scope do not prove browser/business UAT or production acceptance.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Owner as OWNER
  actor Admin as REGISTRATION_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Changes as use-cases/vehicle-admin.mjs + vehicle-own-list.mjs
  participant DB as Firestore
  Owner->>FE: Open my vehicles and my requests
  FE->>Core: vehicles.listMine / changes.listMine(page, pageSize)
  Core->>Core: Session check, require vehicle.own.read, owner taken from the session
  Changes->>DB: Own ACTIVE vehicles or own requests: page window + COUNT in one round
  Core-->>FE: My vehicles, my requests
  Owner->>FE: Propose a correction
  FE->>Core: changes.submit(vehicleId, delta)
  alt Owner of the ACTIVE vehicle and a non-empty delta
    Changes->>DB: PENDING request + audit in one commit
    Core-->>FE: requestId, PENDING
  else Not the owner or nothing changed
    Core-->>FE: OWNERSHIP_NOT_VERIFIED / NO_CHANGES
  end
  Admin->>FE: Open the change-review queue
  FE->>Core: changes.listPending(page, pageSize)
  Core->>Core: Require vehicle.change.approve
  Changes->>DB: Page window + COUNT
  Core-->>FE: Queue with proposedDelta
  Admin->>FE: Compare and decide
  FE->>Core: changes.review(requestId, APPROVE or REJECT)
  alt APPROVE
    Changes->>DB: ONE version-guarded commit: vehicle and or contact, request reviewed, audit
  else REJECT
    Changes->>DB: Request reviewed + audit, vehicle unchanged
  else A concurrent review committed first
    Changes->>DB: Re-read: the same decision replays, a different one is refused
  end
  Core-->>FE: Reviewed status
```
