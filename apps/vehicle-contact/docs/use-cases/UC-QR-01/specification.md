# UC-QR-01 — Authenticated QR scan and resolve
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** Anyone scanning a sticker (landing page, no vehicle data); STAFF / REGISTRATION_ADMIN / SYSTEM_ADMIN with vehicle.lookup (qr.resolve)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `qr.resolve` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/application/flows/VehicleReadFlows.js`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Mobile scanner successfully decodes an opaque 64-character token; user has valid session and vehicle.lookup permission.

## 3. Successful outcome / postconditions
Hash token, find ACTIVE QR and ACTIVE vehicle, append lookup audit, return only fields authorized by caller.

## 4. Failure and alternate paths
Malformed, unknown, revoked or cancelled QR fails without releasing private data; revoked lookup may return null.

## 5. Persistence / external side effects
- `vc_qr_tokens`
- `vc_vehicles`
- `vc_lookup_audit`
- `vc_vehicle_contacts`
- `vc_vehicle_photos`

## 6. Acceptance trace
- Test case IDs: `ACTOR-03`, `EDGE-06`, `GAS-AUTH-QR.RESOLVE`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **MANUAL_RESOLVE_DEPLOYED / AUTHENTICATED_MATCH_AND_CAMERA_ACCEPTANCE_PENDING**; the authenticated route and responsive evidence are recorded in (historical: the Worker gateway it names was retired, VC-ADR-056 W1; the core DTO gate applies now) [FE-QR-RESOLVE-01](../../FRONTEND_FE_QR_RESOLVE_01_EVIDENCE_20261120.md).

## 7. Development notes / explicit gaps
QR token must contain no PII. Camera permission, real mobile scanning and QR deep-link route are future frontend/device acceptance.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Public as Anyone with a phone camera
  actor Staff as STAFF / REGISTRATION_ADMIN / SYSTEM_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Read as VehicleReadFlows
  participant DB as Firestore
  Public->>FE: Scan the sticker (link to the web app, /q/ + code)
  alt Not signed in
    FE-->>Public: Landing page without any vehicle data, how to reach an officer
  else Signed-in officer
    FE->>FE: Go to the QR check page, drop the code from the URL
  end
  Staff->>FE: Scan with the in-app scanner or open the link
  FE->>Core: qr.resolve(token)
  Core->>Core: Session check, require vehicle.lookup
  Core->>Read: qrResolveFlow (64-hex code, digest lookup)
  Read->>DB: QR row by digest, its vehicle, lookup audit
  alt ACTIVE QR and ACTIVE vehicle
    Core-->>FE: Vehicle view (permitted fields)
  else Revoked QR or inactive vehicle
    Core-->>FE: QR_REVOKED / VEHICLE_NOT_ACTIVE (no vehicle field)
  else Unknown code
    Core-->>FE: null
    FE-->>Staff: Manual fallback (search by plate)
  end
```
