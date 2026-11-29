# UC-ADMIN-01 — User provisioning, maintenance, suspension and role assignment
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** SYSTEM_ADMIN

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `users.create`, `users.list`, `users.update`, `users.suspend`, `users.reactivate`, `users.assignRoles` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/identity-admin.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
System Admin has users.manage; username and roles meet allowlist; server session active.

## 3. Successful outcome / postconditions
Create a STAFF account with temporary password, edit profile, assign valid roles, suspend account, revoke sessions, write change audit.

## 4. Failure and alternate paths
Duplicate username, invalid roles, self-suspend, self-demotion and lack of users.manage are denied; no self-signup.

## 5. Persistence / external side effects
- `vc_users`
- `vc_user_roles`
- `vc_sessions`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-01`, `TC-RBAC-03`, `MATRIX-02`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN** for delivered System Admin user/role screens; residual B2b role-assignment journaling remains open.

## 7. Development notes / explicit gaps
Role assignment is journaled (PREPARED → APPLIED): a write that stops halfway is compensated or left RECOVERY_REQUIRED and converged on the next call (B2B), then every session of the user is revoked so the new roles apply at the next sign-in.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Admin as SYSTEM_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Users as use-cases/identity-admin.mjs
  participant DB as Firestore
  Admin->>FE: Open users and roles
  FE->>Core: users.list(page, pageSize, status, role, q)
  Core->>Core: Session check, require users.manage
  Core->>Users: usersList
  Users->>DB: Users, roles and organization names
  Core-->>FE: One page of users
  Admin->>FE: Create a user
  FE->>Core: users.create(username, displayName, temporaryPassword)
  alt New username
    Users->>DB: User (peppered hash, change required) + default STAFF role + audit in one commit
    Core-->>FE: userId
    FE->>Core: users.update(userId, displayName, organizationId)
    Users->>DB: Updated user + audit in one commit
    FE->>Core: users.assignRoles(userId, roles)
    Users->>DB: Journal PREPARED, replace vc_user_roles, journal APPLIED
    Users->>DB: Revoke every session of the user (new roles at next sign-in)
    Core-->>FE: roles
    FE->>Core: users.suspend(userId)
    Users->>DB: SUSPENDED + audit, every session revoked
    FE->>Core: users.reactivate(userId)
    Users->>DB: SUSPENDED to ACTIVE + audit (old sessions stay revoked)
  else Duplicate username, invalid role or not allowed
    Core-->>FE: DUPLICATE_USERNAME / INVALID_ROLES / SELF_DEMOTION_DENIED / FORBIDDEN
  end
  Note over Users,DB: A role write that stops halfway is converged on the next call (B2B journal recovery)
```
