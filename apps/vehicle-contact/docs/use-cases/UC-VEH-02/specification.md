# UC-VEH-02 — Direct authorized vehicle or primary contact correction
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** REGISTRATION_ADMIN

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `vehicles.update`, `contacts.update` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/vehicle-admin.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Vehicle ACTIVE, Registration Admin has vehicle.update, expectedVersion equals persisted version for vehicles.update.

## 3. Successful outcome / postconditions
Apply permitted vehicle fields or primary contact changes; version increment and change audit; ownership can be assigned only to ACTIVE user.

## 4. Failure and alternate paths
Stale version, duplicate plate+province, nonexistent owner, missing single primary contact or missing permission are rejected.

## 5. Persistence / external side effects
- `vc_vehicles`
- `vc_users`
- `vc_vehicle_contacts`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-04`, `GAS-FLOW.REGISTER_OWNER`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN**; C3 vehicle maintenance and version-conflict UX are delivered.

## 7. Development notes / explicit gaps
Vehicle update is one version-guarded Firestore commit (optimistic version); contact update checks one primary active contact. Contact update is permission vehicle.update in deployed code.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Admin as REGISTRATION_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Vehicle as use-cases/vehicle-admin.mjs
  participant DB as Firestore
  Admin->>FE: Edit vehicle details or its person type
  FE->>Core: vehicles.update(vehicleId, expectedVersion, delta)
  Core->>Core: Session check, require vehicle.update
  Vehicle->>DB: Vehicle with its version, live person types, plate duplicates
  alt Version matches, no duplicate, owner and person type valid
    Vehicle->>DB: ONE version-guarded commit: vehicle (version + 1) + audit
    Core-->>FE: New version
  else Stale version, duplicate plate, unknown owner
    Core-->>FE: VERSION_CONFLICT / DUPLICATE_VEHICLE / OWNER_NOT_FOUND
  end
  Admin->>FE: Edit the primary contact
  FE->>Core: contacts.update(vehicleId, contactName, contactPhone)
  Vehicle->>DB: The one ACTIVE primary contact of an ACTIVE vehicle
  alt Exactly one primary contact
    Vehicle->>DB: Contact + audit in one commit
    Core-->>FE: updated true
  else Not exactly one
    Core-->>FE: PRIMARY_CONTACT_INVARIANT
  end
```
