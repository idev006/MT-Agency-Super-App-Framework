# UC-AUTH-01 — Local login, session check and logout
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** Pre-provisioned user (STAFF / REGISTRATION_ADMIN / SYSTEM_ADMIN / OWNER / RETENTION_WORKER)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `auth.login`, `auth.session`, `auth.logout` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/application/flows/AuthFlows.js`, `backend/core/src/lib/application/flows/SessionAuthorizeFlow.js`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Account exists and ACTIVE; server-side pepper and idle-timeout setting are configured; protected API explicitly enabled only in isolated staging.

## 3. Successful outcome / postconditions
Issue only an opaque session token to client; store token digest in vc_sessions; validate role and session per protected call; revoke on logout.

## 4. Failure and alternate paths
Unknown/suspended user, password mismatch, retry limit, expired/idle/revoked session return safe denial. **B4 constant-work behavior is delivered:** unknown and inactive users use a static dummy PBKDF2 hash with the same 150,000-round cost, so password verification occurs unconditionally before `INVALID_CREDENTIALS`.

## 5. Persistence / external side effects
- `vc_users`
- `vc_security_events`
- `vc_sessions`
- `vc_settings`
- `vc_user_roles`
- `vc_user_permissions`

## 6. Acceptance trace
- Test case IDs: `TC-AUTH-01`, `TC-AUTH-02`, `TC-AUTH-03`, `TC-SESS-01`, `TC-SESS-02`, `GAS-AUTH-LOGIN`, `GAS-AUTH.LOGOUT_REVOKE`.
- Executable evidence references: `backend/gas/tests/auth-session-integration.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN** for the shared login/session shell; browser and production security acceptance remain open.

## 7. Development notes / explicit gaps
Login reads `vc_security_events` for the 15-minute failed-attempt limit (6 failures). B4 equal-cost negative-path verification is implemented and live DEV API scope is verified; it is not a formal timing analysis, production security signoff, real OIDC-provider acceptance or release approval.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor User as Any signed-in role
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Auth as AuthFlows + SessionAuthorizeFlow
  participant DB as Firestore
  User->>FE: Enter username and password
  FE->>Core: auth.login(username, password)
  Core->>Core: DTO gate (public operation, no session yet)
  Core->>Auth: loginFlow
  Auth->>DB: Read the user and the newest 6 FAILED events of its username digest
  Auth->>Auth: Verify the peppered PBKDF2 hash (a dummy hash for an unknown user = constant work)
  alt Active user, valid password, under 6 failures in 15 min
    Auth->>DB: SUCCESS security event + session row (token digest only, access snapshot)
    Core-->>FE: sessionToken, expiresAt, mustChangePassword
    FE->>Core: auth.session(sessionToken)
    Core->>Auth: sessionAuthorizeFlow (digest, revoked, 8 h expiry, idle timeout)
    Auth->>DB: Touch last_seen_at at most once a minute
    Core-->>FE: userId, roles, permissions, expiry
    User->>FE: Sign out
    FE->>Core: auth.logout(sessionToken)
    Core->>Auth: endSessionFlow
    Auth->>DB: Session REVOKED, cached snapshot dropped
    Core-->>FE: revoked true
  else Unknown user, wrong password or rate limited
    Auth->>DB: FAILED security event
    Core-->>FE: INVALID_CREDENTIALS / LOGIN_RATE_LIMIT
  end
  Note over FE,Core: Roles in the browser only shape menus. The core decides every permission on every call
```
