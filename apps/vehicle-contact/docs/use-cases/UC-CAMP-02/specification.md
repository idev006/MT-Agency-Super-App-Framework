# UC-CAMP-02 — Validate a public registration campaign token
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** Anonymous registrant

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `campaigns.validate` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/application/flows/RegistrationFlows.js`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Registrant opens a campaign URL with opaque token; a campaign has been created by System Admin.

## 3. Successful outcome / postconditions
Server checks digest, ACTIVE status, start/end window, revocation and available quota; returns validity without privileged data.

## 4. Failure and alternate paths
Malformed, unknown, expired, revoked or full campaign token returns CAMPAIGN_INVALID.

## 5. Persistence / external side effects
- `vc_campaigns`

## 6. Acceptance trace
- Test case IDs: `ACTOR-02`, `EDGE-05`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN** through the registration-intake campaign validation flow.

## 7. Development notes / explicit gaps
Validation is advisory before form submission; the real quota check repeats inside registrations.submit (campaign version guard, re-read on WRITE_CONFLICT).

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
  participant DB as Firestore
  Registrant->>FE: Open the shared link (code in the URL fragment)
  FE->>Core: campaigns.validate(campaignToken)
  Core->>Core: DTO gate (public, the campaign code is the credential)
  Core->>Reg: campaignValidateFlow
  Reg->>DB: Campaign by code digest + ACTIVE person types in one round
  alt Active, inside its window, below its quota
    Core-->>FE: valid true, campaignId, person types
    FE-->>Registrant: Registration form
  else Revoked, not open, unknown or full
    Core-->>FE: CAMPAIGN_INVALID
    FE-->>Registrant: Form not available
  end
  Note over Core,DB: registrations.submit checks the campaign and quota again. This check is only a precheck
```
