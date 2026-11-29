# UC-REG-02 — Administrator review, approval or rejection of vehicle registration
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** REGISTRATION_ADMIN

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `registrations.listPending`, `registrations.detail`, `registrations.review`, `registrations.photo` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/registration-review.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Registration request exists as PENDING_APPROVAL; Registration Admin has vehicle.registration.approve; readable plate photo manually verified for APPROVE.

## 3. Successful outcome / postconditions
APPROVE creates ACTIVE vehicle, one primary contact, five active photo records, QR token digest and audit; REJECT only updates request and audit.

## 4. Failure and alternate paths
Insufficient approval permission, unreadable plate, duplicate active vehicle, already-reviewed request denied; an approval is ONE Firestore commit, so it never lands half-way.

## 5. Persistence / external side effects
- `vc_registration_requests`
- `vc_vehicles`
- `vc_vehicle_contacts`
- `vc_vehicle_photos`
- `vc_qr_tokens`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-03`, `EDGE-02`, `GAS-FLOW.APPROVE`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN**; route, queue, detail, pagination, explicit approve/reject confirmation and Cloudflare DTO allowlist are recorded in [FE-REGISTRATION-ADMIN-01 evidence](../../FRONTEND_FE_REGISTRATION_ADMIN_01_EVIDENCE_20261120.md).

## 7. Development notes / explicit gaps
The backend checks the `platePhotoVerified` boolean supplied by the admin session; actual human visual verification requires business UAT. Every approval write (vehicle, contact, photos, QR, request, audit) is ONE Firestore commit; a concurrent approval collides on the create preconditions, so only one can land. A journal left PREPARED by the retired engine is still converged (B2B). Photo evidence is fetched one image at a time via `registrations.photo` (request-snapshot ownership check plus access audit); the frontend shows photos by Drive link first and renders fetched bytes in memory only, never in browser storage.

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
  participant Review as use-cases/registration-review.mjs
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive)
  Admin->>FE: Open the pending queue
  FE->>Core: registrations.listPending(page, pageSize)
  Core->>Core: Session check, require vehicle.registration.approve
  Review->>DB: One page window + COUNT in one round
  Core-->>FE: Pending requests
  FE->>Core: registrations.detail(requestId)
  Review->>DB: The request and its five photos
  Core-->>FE: Request details + Drive links of each photo
  opt Photo not shown by link
    FE->>Core: registrations.photo(requestId, photoId)
    Review->>Bridge: Read the file
    Review->>DB: Photo access audit (log policy)
    Core-->>FE: Image bytes
  end
  Admin->>FE: Check the plate photo, pick the person type, approve or reject
  FE->>Core: registrations.review(requestId, decision, platePhotoVerified, stickerCategory)
  Review->>DB: Request with its version + ACTIVE vehicles with this plate + province
  alt Approve, plate verified, live person type, no ACTIVE duplicate
    Review->>DB: ONE commit: ACTIVE vehicle, primary contact, five photos, ACTIVE QR (derived token), request APPROVED, audit
    Core-->>FE: APPROVED, vehicleId, one-time QR code
  else Reject
    Review->>DB: Request REJECTED + audit (the quota stays used)
    Core-->>FE: REJECTED
  else A concurrent review committed first
    Review->>DB: Re-read (WRITE_CONFLICT)
    Core-->>FE: The same decision replays, a different one is refused
  else Plate not verified, no person type, duplicate or not allowed
    Core-->>FE: PLATE_PHOTO_NOT_VERIFIED / STICKER_CATEGORY_REQUIRED / DUPLICATE_VEHICLE / FORBIDDEN
  end
  Note over Review,Bridge: After approval the photos move into the vehicle folder in Drive (best effort, VC-ADR-050)
```
