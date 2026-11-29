# UC-REG-01 — Vehicle application submission with five photos
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** Registrant or assisted REGISTRATION_ADMIN with valid campaign

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `references.registration`, `registrations.submit` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/application/flows/RegistrationFlows.js`, `backend/core/src/lib/application/flows/RegistrationSubmitFlow.js`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Campaign active with available quota; organization active; all mandatory vehicle/contact fields present; exactly five staged photo IDs.
Assisted intake may load canonical reference data with a verified session holding `vehicle.registration.approve`; anonymous legacy submission does not receive this protected catalog.

## 3. Successful outcome / postconditions
Store PENDING_APPROVAL registration, claim media, increment quota once, persist idempotency response and operation journal.

## 4. Failure and alternate paths
Duplicate plate+province, invalid campaign, staged photo mismatch, quota exhaustion or idempotency conflict are denied. On a retry without a completed idempotency record, **B2 automatic state-driven reconciliation** removes the orphaned request, restores CLAIMED photos to STAGED and marks the journal `RECOVERY_REQUIRED` with recovery evidence. Campaign quota cannot be proven from state alone; quota/ambiguous outcomes and any reconciliation error remain `OPERATION_RECOVERY_REQUIRED` manual-runbook cases.

## 5. Persistence / external side effects
- `vc_campaigns`
- `vc_organizations`
- `vc_reference_values`
- `vc_photo_staging`
- `vc_registration_requests`
- `vc_idempotency`
- `vc_operation_journal`
- `vc_vehicles`

## 6. Acceptance trace
- Test case IDs: `ACTOR-03`, `EDGE-01`, `EDGE-03`, `EDGE-04`, `EDGE-09`, `GAS-FLOW.REGISTRATION_SUBMIT`, `REF-CATALOG-01`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`, `backend/gas/tests/reference-data.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN**; assisted intake, campaign validation, five responsive photo inputs and idempotent submit are recorded in [FE-REGISTRATION-INTAKE-01 evidence](../../FRONTEND_FE_REGISTRATION_INTAKE_01_EVIDENCE_20261120.md).

## 7. Development notes / explicit gaps
Exactly one primary contact is created only during approval. Since W1 a submit is ONE all-or-nothing Firestore commit (request, claimed photos, quota under a campaign version guard, idempotency result, APPLIED journal), so it is never partly written; the reconciliation of an orphan left by the retired GAS engine stays for old rows.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Registrant
  actor Admin as REGISTRATION_ADMIN (assisted intake)
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Reg as RegistrationFlows + RegistrationSubmitFlow
  participant DB as Firestore
  opt Assisted intake by a signed-in admin
    Admin->>FE: Open the intake form
    FE->>Core: references.registration
    Core->>Core: Session check, require vehicle.registration.approve
    Reg->>DB: Reference lists (5 min memo), ACTIVE organizations, enforcement setting
    Core-->>FE: Mode, version, lists, person types
  end
  Registrant->>FE: Submit vehicle, contact, five photo ids, idempotencyKey
  FE->>Core: registrations.submit(payload)
  Core->>Reg: registrationSubmitFlow
  Reg->>DB: One parallel round: campaign, idempotency row, reference lists, vehicles with this plate + province, staged photos
  alt Same idempotency key already committed
    Core-->>FE: The same requestId (replay)
  else New valid submission
    Reg->>DB: ONE commit: PENDING_APPROVAL request, five photos CLAIMED, quota +1 (campaign version guard), idempotency result, APPLIED journal
    Core-->>FE: requestId, PENDING_APPROVAL
  else Campaign changed meanwhile
    Reg->>DB: Re-read and retry (at most 4 times)
    Core-->>FE: CAMPAIGN_BUSY if it stays busy
  else Invalid campaign, values not in the lists or an ACTIVE duplicate vehicle
    Core-->>FE: CAMPAIGN_INVALID / INVALID_REFERENCE_VALUE / DUPLICATE_VEHICLE / IDEMPOTENCY_CONFLICT
  end
  Note over Reg,DB: All or nothing: a submit is never partly written. An orphan from an older engine is reconciled on retry
```
