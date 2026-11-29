# UC-RET-02 — Retention approval, worker deletion and job status
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** SYSTEM_ADMIN (approve) / RETENTION_WORKER (execute)

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `retention.approve`, `retention.execute`, `retention.jobStatus`, `retention.listExecutable` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/use-cases/photos-retention-audit.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Retention job due; legal_hold false; System Admin approves; worker receives retention.worker permission; destructive deletion explicitly enabled in isolated staging only.

## 3. Successful outcome / postconditions
Approve status and audit; worker trashes Drive files, removes the related Firestore rows, keeps required change/lookup audit; job DELETION_COMPLETED.

## 4. Failure and alternate paths
Not due, legal hold, missing approver or disabled worker flag denies execution. B2 provides job-tracked retry evidence: each attempt increments `attempts`, storage/write failure records `DELETION_FAILED` plus `last_error`, and `retention.jobStatus` / `retention.listExecutable` expose the retryable state. This does not permit or prove destructive execution.

## 5. Persistence / external side effects
- `vc_retention_jobs`
- `vc_vehicle_photos`
- `vc_vehicle_contacts`
- `vc_qr_tokens`
- `vc_vehicles`
- `vc_change_audit`
- `vc_lookup_audit`

## 6. Acceptance trace
- Test case IDs: `ACTOR-06`, `EDGE-07`, `GAS-FLOW.WORKER_DELETE`.
- Executable evidence references: `backend/gas/tests/acceptance-failures.test.mjs`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **NOT_WIRED — C5 BLOCKED ON D5+B3**; destructive execution remains disabled/gated regardless of future console wiring.

## 7. Development notes / explicit gaps
Deletion first trashes the Drive files (bridge) then removes the Firestore rows; B2 job status/attempt/`last_error` retry evidence is test-covered, but actual destructive execution remains **disabled/gated** (off on Cloud Run) and is not accepted by the live suite. `retention.listExecutable` gives RETENTION_WORKER a least-privilege queue (`retention.worker`, not `retention.read`): one bounded `vc_retention_jobs` snapshot filtered to due, non-hold, approved `DELETION_APPROVED` / `DELETION_FAILED` rows, with no cross-table join. C5 execution console remains blocked on D5+B3; PDPA/security/release approval remains open.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Sys as SYSTEM_ADMIN
  actor Worker as RETENTION_WORKER
  participant Core as p6vc-core /api/frontend
  participant Retention as use-cases/photos-retention-audit.mjs
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive)
  Sys->>Core: retention.approve(jobId)
  Core->>Core: Session check, require retention.delete.approve
  alt Due and no legal hold
    Retention->>DB: DELETION_APPROVED + audit
    Core-->>Sys: approved true
  else Hold, not due or wrong state
    Core-->>Sys: RETENTION_NOT_APPROVABLE
  end
  Worker->>Core: retention.listExecutable(page, pageSize)
  Core->>Core: Require retention.worker
  Retention->>DB: Approved or failed, approved by someone, due, no hold
  Core-->>Worker: Job ids, status, attempts, lastError
  Worker->>Core: retention.execute(jobId)
  alt Execution switched off (Cloud Run default)
    Core-->>Worker: RETENTION_EXECUTION_DISABLED, nothing deleted
  else Switched on by the composition root
    Retention->>Bridge: Trash every photo file of the vehicle
    Retention->>DB: Remove the vehicle rows (change and lookup audits kept)
    alt Every step succeeds
      Retention->>DB: DELETION_COMPLETED
      Core-->>Worker: DELETION_COMPLETED
    else Any failure
      Retention->>DB: DELETION_FAILED + last_error
      Core-->>Worker: DELETION_RETRY_REQUIRED
    end
  end
  Worker->>Core: retention.jobStatus(jobId)
  Core->>Core: Require retention.read
  Core-->>Worker: Status, attempts, lastError
  Note over Retention,Bridge: Permanent deletion stays switched off until the owner and legal approve it
```
