# UC-ADMIN-02 — Police hierarchy and external organization master
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** SYSTEM_ADMIN (write) / every role with organizations.read: SYSTEM_ADMIN, REGISTRATION_ADMIN, STAFF (read)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `organizations.list`, `organizations.create`, `organizations.update`, `organizations.disable`, `organizations.enable` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/identity-admin.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Authenticated reader has organizations.read; writes require organizations.manage; POLICE parent may be hierarchical; EXTERNAL remains flat.

## 3. Successful outcome / postconditions
List active/disabled organizations; create POLICE or EXTERNAL records; update allowed fields; disable rather than silently delete.

## 4. Failure and alternate paths
Invalid org_type, missing parent, self-parent, any multi-level ancestor cycle and unauthorized writes are rejected with `INVALID_ORG_PARENT` / `PARENT_NOT_FOUND` / `FORBIDDEN` as applicable.

## 5. Persistence / external side effects
- `vc_organizations`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-01`, `MATRIX-02`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN** for the System Admin organization screens; this is not business acceptance.

## 7. Development notes / explicit gaps
**B1 delivered:** update traverses the proposed parent's complete ancestor chain with a visited set, rejects direct and indirect cycles, and has negative tests. Live DEV API scope is verified; production security and business acceptance remain separate open gates.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Admin as SYSTEM_ADMIN
  actor Reader as STAFF / REGISTRATION_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Orgs as use-cases/identity-admin.mjs
  participant DB as Firestore
  Reader->>FE: Pick a unit in a form or a filter
  FE->>Core: organizations.list(status, type, q)
  Core->>Core: Session check, require organizations.read
  Core->>Orgs: organizationsList
  Orgs->>DB: Organizations with their parent names
  Core-->>FE: One page of organizations
  Admin->>FE: Create, edit, disable or enable a unit
  FE->>Core: organizations.create / organizations.update
  Core->>Core: Require organizations.manage
  Orgs->>Orgs: Check type, parent and the whole ancestor chain (no cycle, B1)
  alt Valid POLICE hierarchy or flat EXTERNAL unit
    Orgs->>DB: Organization row + audit in one commit
    Core-->>FE: organizationId
    FE->>Core: organizations.disable(organizationId)
    Orgs->>DB: DISABLED + audit (new registrations refuse it at once)
    FE->>Core: organizations.enable(organizationId)
    Orgs->>DB: DISABLED to ACTIVE + audit
  else Invalid type, missing parent or a cycle
    Core-->>FE: INVALID_ORG_TYPE / PARENT_NOT_FOUND / INVALID_ORG_PARENT
  end
```
