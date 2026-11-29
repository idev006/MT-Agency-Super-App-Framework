# UC-AUTH-02 — First-login password change and administrator reset
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** Authenticated user / SYSTEM_ADMIN

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `auth.changePassword`, `users.resetPassword` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/application/flows/AuthFlows.js`, `backend/core/src/use-cases/identity-admin.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
User is pre-provisioned and has an active session; password_change_required may be set. System Admin has users.manage for resets.

## 3. Successful outcome / postconditions
Verify old password, write new PBKDF2 hash, clear first-login flag, revoke all sessions; admin reset sets flag again and revokes sessions.

## 4. Failure and alternate paths
Wrong old password or insufficient permission fails; admin-reset error does not create a new session. Each write and its audit row are one Firestore commit.

## 5. Persistence / external side effects
- `vc_users`
- `vc_sessions`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `TC-AUTH-04`, `TC-AUTH-05`, `ACTOR-01`, `GAS-AUTH.INITIAL_CHANGE_REQUIRED`.
- Executable evidence references: `backend/gas/tests/auth-session-integration.test.mjs`, `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **NOT_WIRED**; design must align Vue 3, Pinia, Router and API adapter per Master Web Blueprint.

## 7. Development notes / explicit gaps
First login can use auth.session, auth.logout and auth.changePassword while other protected business operations are blocked.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor User as Signed-in user
  actor Admin as SYSTEM_ADMIN
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Auth as AuthFlows
  participant Users as use-cases/identity-admin.mjs
  participant DB as Firestore
  User->>FE: Submit the current and a new password
  FE->>Core: auth.changePassword(oldPassword, newPassword)
  Core->>Core: Session check (allowed while a password change is required)
  Core->>Auth: changePasswordFlow
  alt Current password valid and the new one meets the policy
    Auth->>DB: New peppered hash, change_required false, audit
    Auth->>DB: Revoke every ACTIVE session of the user (revokeUserFlow)
    Core-->>FE: changed true, sign in again
  else Wrong current password or a weak new one
    Core-->>FE: INVALID_CREDENTIALS / INVALID_PASSWORD
  end
  Admin->>FE: Reset a user password
  FE->>Core: users.resetPassword(userId, temporaryPassword)
  Core->>Core: Session check, require users.manage
  alt Allowed
    Core->>Users: usersResetPassword
    Users->>DB: New hash, change_required true + audit in one commit
    Users->>DB: Revoke every session of that user
    Core-->>FE: reset true
  else Not allowed
    Core-->>FE: FORBIDDEN
  end
```
