# UC-PHOTO-01 — Upload five staged vehicle photos
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** Anonymous registrant with valid campaign

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `photos.upload` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/application/flows/RegistrationFlows.js`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Active campaign token; image JPEG/PNG/WebP with allowed signature, MIME and size; five slots FRONT, REAR, LEFT, RIGHT, FRONT_ANGLE.

## 3. Successful outcome / postconditions
Create Drive file and vc_photo_staging metadata; return photoId/slot for subsequent registration.submit.

## 4. Failure and alternate paths
Invalid MIME/signature/slot, revoked campaign, staging quota or failed Sheet write triggers safe failure and best-effort Drive trash.

## 5. Persistence / external side effects
- `vc_campaigns`
- `vc_photo_staging`

## 6. Acceptance trace
- Test case IDs: `ACTOR-03`, `EDGE-01`, `EDGE-08`, `EDGE-10`, `GAS-FLOW.MEDIA_FRONT`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN**; five-slot native file inputs, bounded client mapping and Cloudflare large-payload validation are recorded in [FE-REGISTRATION-INTAKE-01 evidence](../../FRONTEND_FE_REGISTRATION_INTAKE_01_EVIDENCE_20261120.md).

## 7. Development notes / explicit gaps
The file goes to Drive (through the signed GAS media bridge) before the staging row is written; if cleanup trash fails an orphan may remain and needs reconciliation. Parent-folder Anyone-with-link exposure is an accepted risk in approved requirements.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Registrant
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Reg as RegistrationFlows
  participant Bridge as GAS media bridge (Drive)
  participant DB as Firestore
  loop Each of the five photo slots
    Registrant->>FE: Take or pick a photo
    FE->>FE: Apply the admin photo rules on the device (size, orientation, quality, EXIF removed)
    FE->>Core: photos.upload(campaignToken, slot, base64Image, mimeType)
    Core->>Reg: photoUploadFlow (campaign, slot, file header and size)
    Reg->>Bridge: Signed upload to the staging folder
    Bridge-->>Reg: Drive file id
    alt Staging row written
      Reg->>DB: vc_photo_staging row (STAGED)
      Core-->>FE: photoId, slot
    else Row write fails
      Reg->>Bridge: Trash the uploaded file
      Core-->>FE: Safe error
    end
  end
  Note over FE,DB: registrations.submit needs the five staged photo ids. Unclaimed staging files are cleaned by the housekeeping job
```
