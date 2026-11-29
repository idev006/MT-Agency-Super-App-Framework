# UC-CAMP-01 — Create, list and revoke registration campaigns
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** SYSTEM_ADMIN

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `campaigns.create`, `campaigns.list`, `campaigns.revoke` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/identity-admin.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Authenticated System Admin with campaigns.manage; request includes start/end and submission limit.

## 3. Successful outcome / postconditions
Store campaign token digest (lookup), the shareable code and an optional name (VC-ADR-031), schedule window and max quota; campaign admins can copy the code / registration link (`#/register?c=<code>`) / QR at any time from `campaigns.list`; revoke invalidates subsequent use.

## 4. Failure and alternate paths
Invalid period/capacity, name over 120 characters, non-admin creation or listing, reuse of revoked token denied. Campaigns created before 0.9.20 have no stored code (unrecoverable): the UI says to create a new campaign.

## 5. Persistence / external side effects
- `vc_campaigns`
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-02`, `ACTOR-ADR031`, `EDGE-04`, `EDGE-05`; FE `campaign-share-adr031`.
- Executable evidence references: `backend/gas/tests/actor-usecase-acceptance.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN** for delivered System Admin campaign screens.

## 7. Development notes / explicit gaps
VC-ADR-031 (owner 2026-11-25): the campaign code is not a secret and stays copyable; keep it out of logs/analytics. The share link carries it in the hash fragment (never sent as Referer). Leaked link → revoke + create a new campaign.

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
  participant Campaigns as use-cases/identity-admin.mjs
  participant DB as Firestore
  Admin->>FE: Set the window, quota and an optional name
  FE->>Core: campaigns.create(startsAt, endsAt, maxSubmissions, name)
  Core->>Core: Session check, require campaigns.manage
  alt Valid window and quota
    Core->>Campaigns: campaignsCreate
    Campaigns->>DB: Campaign (code digest for lookup + the shareable code) + audit in one commit
    Core-->>FE: campaignId, campaignToken, name
    FE->>Core: campaigns.list(state, q)
    Campaigns->>DB: Campaigns, state from the server clock (OPEN / UPCOMING / ENDED / REVOKED)
    Core-->>FE: Items with name and code (VC-ADR-031)
    Admin->>FE: Copy the link, share it or show its QR
    Admin->>FE: Revoke a campaign
    FE->>Core: campaigns.revoke(campaignId)
    Campaigns->>DB: REVOKED + audit
    Core-->>FE: revoked true
  else Invalid window or quota, or not allowed
    Core-->>FE: INVALID_CAMPAIGN / FORBIDDEN
  end
```
