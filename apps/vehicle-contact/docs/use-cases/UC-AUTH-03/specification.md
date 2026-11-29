# UC-AUTH-03 — Google identity linking and pre-provisioned Google sign-in
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** Authenticated account holder / linked Google identity

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `auth.linkGoogle`, `auth.googleLogin` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/application/flows/AuthFlows.js`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
A locally authenticated account exists for linking; Google OIDC client audience and trusted verifier configured.

## 3. Successful outcome / postconditions
Verified Google subject (sub) is linked uniquely to an existing user; later login issues server-side session only for that linked ACTIVE account.

## 4. Failure and alternate paths
Unknown/unlinked sub, invalid Google token, reused sub, wrong local password or disabled user fails; no Google auto-provisioning.

## 5. Persistence / external side effects
- `vc_user_identities`
- `vc_users`
- `vc_sessions`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-07`, `TC-AUTH-02`.
- Executable evidence references: `backend/gas/tests/auth-session-integration.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **NOT_WIRED**; design must align Vue 3, Pinia, Router and API adapter per Master Web Blueprint.

## 7. Development notes / explicit gaps
Google token validation uses UrlFetchApp to Google tokeninfo and must check audience, issuer, expiry, email_verified. OIDC live provider test is not yet verified.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor User as Signed-in user
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Auth as AuthFlows
  participant IdP as Google OIDC verifier
  participant DB as Firestore
  User->>FE: Link a Google account while signed in
  FE->>Core: auth.linkGoogle(password, idToken)
  Core->>Core: Session check
  Core->>Auth: linkGoogleFlow (verify the local password)
  Auth->>IdP: Verify audience, issuer and expiry of the token
  alt Token valid and the Google subject not linked yet
    Auth->>DB: vc_user_identities mapping + GOOGLE_LINKED audit
    Core-->>FE: linked true
    User->>FE: Later, sign in with Google
    FE->>Core: auth.googleLogin(idToken)
    Core->>Auth: googleLoginFlow
    Auth->>IdP: Verify the token claims
    Auth->>DB: Linked subject to an ACTIVE user, then a new session (digest only)
    Core-->>FE: sessionToken, expiresAt
  else Invalid token or subject already linked
    Core-->>FE: INVALID_GOOGLE_TOKEN / IDENTITY_ALREADY_LINKED
  end
  Note over Core,IdP: The web app does not offer Google sign-in yet (OIDC client is a go-live item)
```
