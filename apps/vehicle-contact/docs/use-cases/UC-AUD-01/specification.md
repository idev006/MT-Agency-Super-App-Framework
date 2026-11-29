# UC-AUD-01 — Restricted lookup/change audit query and JSON export
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** SYSTEM_ADMIN / explicitly granted audit.read

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `audit.query`, `audit.export` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/photos-retention-audit.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Active server session and audit.read permission; optional vehicleId scoped filter and bounded limit.

## 3. Successful outcome / postconditions
Read vc_lookup_audit + vc_change_audit, combine and sort by timestamp; export JSON structure with capped rows.

## 4. Failure and alternate paths
Unauthorized actor, malformed limit or revoked session denied; never include raw tokens/passwords or unredacted secrets.

## 5. Persistence / external side effects
- `vc_lookup_audit`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-06`, `TC-RBAC-02`, `MATRIX-02`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **NOT_WIRED**; design must align Vue 3, Pinia, Router and API adapter per Master Web Blueprint.

## 7. Development notes / explicit gaps
Current audit exporter returns JSON DTO (not a downloadable file). Audit append-only immutability and independent retention need further verification.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Auditor as SYSTEM_ADMIN (audit.read)
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Audit as use-cases/photos-retention-audit.mjs
  participant DB as Firestore
  Auditor->>FE: Filter the audit by vehicle
  FE->>Core: audit.query(vehicleId, page, pageSize)
  Core->>Core: Session check, require audit.read
  alt Allowed
    Audit->>DB: Newest rows of each trail + a COUNT of each in ONE round
    Audit->>Audit: Merge, sort and cut to the page
    Core-->>FE: Sanitized rows
    Auditor->>FE: Export
    FE->>Core: audit.export(vehicleId, limit)
    Audit->>DB: Bounded rows
    Core-->>FE: JSON rows (the browser saves the file)
  else Not allowed or invalid input
    Core-->>FE: FORBIDDEN / INVALID_LIMIT
  end
```
