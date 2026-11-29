# UC-PHOTO-02 — List or replace a registered vehicle photo
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** REGISTRATION_ADMIN (replace) / STAFF (read via UC-VEH-01)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `photos.replace` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/photos-retention-audit.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
ACTIVE vehicle; permitted admin, existing exactly one ACTIVE photo row for chosen slot; valid replacement PNG/JPEG/WebP.

## 3. Successful outcome / postconditions
Upload new file to Drive outside lock, swap metadata under lock, audit; trash old file after persistence.

## 4. Failure and alternate paths
Invalid slot/MIME, missing photo row, Drive upload error; on failed Sheet write trash new file best-effort; failed old-file cleanup journals follow-up.

## 5. Persistence / external side effects
- `vc_vehicle_photos`
- `vc_vehicles`
- `vc_operation_journal`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-05`, `GAS-FLOW.REPLACE_PHOTO`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN** for C3 photo replacement; browser/device media and Drive privacy acceptance remain open.

## 7. Development notes / explicit gaps
Listing is covered by UC-VEH-01 as photos.list; outside-app Drive folder link access is an approved privacy risk that must be tested in UAT.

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
  participant Photo as use-cases/photos-retention-audit.mjs
  participant Bridge as GAS media bridge (Drive)
  participant DB as Firestore
  Admin->>FE: Replace the photo of one slot
  FE->>FE: Apply the admin photo rules on the device
  FE->>Core: photos.replace(vehicleId, slot, base64Image, mimeType)
  Core->>Core: Session check, require vehicle.update
  Photo->>Photo: Size and shape rules before any Drive write
  Photo->>DB: ACTIVE vehicle + the ACTIVE photo of the slot
  Photo->>Bridge: Upload the new file (into the vehicle folder)
  alt Commit succeeds
    Photo->>DB: Slot row (new file) + audit in one commit
    Photo->>Bridge: Trash the old file
    opt Old file not trashed
      Photo->>DB: Journal the cleanup for later
    end
    Core-->>FE: replaced true
  else Commit fails
    Photo->>Bridge: Trash the new file
    Core-->>FE: Safe error
  else File breaks the rules
    Core-->>FE: PHOTO_TOO_LARGE / PHOTO_ORIENTATION_INVALID / INVALID_MEDIA
  end
```
