# UC-QR-02 — Issue, revoke and rotate vehicle QR token
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** REGISTRATION_ADMIN / SYSTEM_ADMIN with qr.manage

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `qr.issue`, `qr.revoke`, `qr.replace`, `qr.history`, `qr.export`, `qr.markPrinted` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/qr-manage.mjs`, `backend/core/src/use-cases/qr-history.mjs`, `backend/core/src/use-cases/vehicle-list.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Authenticated actor with qr.manage; vehicle ACTIVE and at most one ACTIVE QR.

## 3. Successful outcome / postconditions
Issue opaque token only if none active; rotate revokes old then creates new digest; revoke fails closed for older QR, audit mutations.

## 4. Failure and alternate paths
Two active QR conflict, issue with existing token, inactive vehicle, unauthorized mutation blocked.

## 5. Persistence / external side effects
- `vc_qr_tokens`
- `vc_vehicles`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-04`, `EDGE-06`, `GAS-FLOW.ROTATE_QR`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **NOT_WIRED**; design must align Vue 3, Pinia, Router and API adapter per Master Web Blueprint.

## 7. Development notes / explicit gaps
Revoking the old QR and inserting the new one are ONE Firestore commit (all or nothing); the new ACTIVE QR puts the vehicle back to NOT_PRINTED.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Admin as REGISTRATION_ADMIN / SYSTEM_ADMIN (qr.manage)
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant QR as use-cases/qr-manage.mjs + qr-history.mjs + vehicle-list.mjs
  participant DB as Firestore
  Admin->>FE: Issue, replace or revoke a vehicle QR
  FE->>Core: qr.issue / qr.replace / qr.revoke(vehicleId, reason)
  Core->>Core: Session check, require qr.manage
  QR->>DB: Vehicle + its ACTIVE QR rows in one round
  alt Issue, no ACTIVE QR
    QR->>DB: ONE commit: new ACTIVE QR (code + digest) + audit, vehicle back to NOT_PRINTED
    Core-->>FE: One-time code
  else Replace
    QR->>DB: ONE commit: revoke current, new ACTIVE QR, audit, NOT_PRINTED
    Core-->>FE: New one-time code
  else Revoke
    QR->>DB: QR REVOKED + audit in one commit
    Core-->>FE: revoked true
  else Invalid state or not allowed
    Core-->>FE: QR_ALREADY_ACTIVE / MULTIPLE_ACTIVE_QR / FORBIDDEN
  end
  FE->>Core: qr.history(vehicleId)
  QR->>DB: Vehicle + QR rows in parallel, then actor names
  Core-->>FE: QR metadata only (never the code or digest)
  Admin->>FE: Filter (unit, person type, not printed, plate) and print (VC-ADR-042)
  FE->>Core: vehicles.list(filters, withFilterOptions)
  Core-->>FE: Matching vehicles + print state
  FE->>Core: qr.export(vehicleIds) up to 100
  QR->>DB: Each vehicle ACTIVE code + sticker, one QR_EXPORTED audit row each
  Core-->>FE: READY codes, or REISSUE_NEEDED for a QR issued before 0.9.30
  FE->>FE: Sticker sheet (QR image made on the device)
  FE->>Core: qr.markPrinted(vehicleIds) after the admin confirms the print
  QR->>DB: PRINTED + QR_PRINTED audit each, in one batch
  Core-->>FE: marked, skipped
  Note over QR,DB: Any new ACTIVE QR puts the vehicle back to NOT_PRINTED (store rule on every write path)
```
