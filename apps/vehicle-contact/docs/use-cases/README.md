# P6 Vehicle Contact — Use Case and Sequence Diagram SSOT

**Document classification:** Current implementation/live-DEV handoff, not production approval.
**Verified baseline:** backend **0.9.75** + FE **0.9.27**, `main` **`e6870af`** (2026-11-29, live full test PASS 12/12).
**Authority:** [Approved Business Baseline](../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md), [v1 inventory](../../contracts/api-inventory.v1.json), [core operation controller](../../backend/core/src/lib/api/controllers/OperationController.js), and [Master Web Blueprint](../../../../blueprint/MASTER_WEB_APP_BLUEPRINT.md).  
**Architecture:** Vue 3 web app (GitHub Pages) → `p6vc-core` `/api/frontend` on Cloud Run (router checks, DTO gate, session + permission on every call) → native async use cases (`backend/core/src/use-cases/`) and shared flows (`backend/core/src/lib/`) → Firestore; photos through the signed GAS media bridge → Drive. Client-side roles are never authoritative.

## Live evidence and exclusions

- **64 canonical operations**: **58** need a session, **6** are public entrances. The cross-role matrix runs through the core (`backend/core/tests/generated/actor-rbac-matrix.test.mjs`).
- Live suite through p6vc-core **112/112 PASS**, **64/64 operations**, DATA_PROOF read back from Firestore, live UI journey 11/11 + 58 page views (2026-11-29).
- Frontend delivery slices **C1–C4 and C6 are delivered/wired in source**; **C5 remains blocked on D5+B3**.
- Scope is synthetic DEV API verification. It does **not** pass physical QR/device scanning, a real external OIDC provider, destructive retention execution, browser/business UAT, PDPA/security review, or production release.

## Coverage

24 business Use Case specifications + 24 versioned Mermaid `.mmd` sequence diagrams (UC-ADMIN-05 is a job with no API operation; UC-ADMIN-06 / -07 are designed, not built) cover **64/64 declared v1 API operations exactly once as primary owner**, and every diagram draws each operation it owns. Sharing an operation across UI screens is allowed by reference to its owning UC; do not fork competing diagrams.

| Use Case | Title | Owned operations | Source diagram | Evidence / remaining scope |
|---|---|---:|---|---|
| [UC-AUTH-01](UC-AUTH-01/specification.md) | Local login, session check and logout | 3 | [sequence](./UC-AUTH-01/sequence.mmd) | Live API; B4 constant-work delivered; security signoff open |
| [UC-AUTH-02](UC-AUTH-02/specification.md) | First-login password change and administrator reset | 2 | [sequence](./UC-AUTH-02/sequence.mmd) | Live API; browser/business UAT open |
| [UC-AUTH-03](UC-AUTH-03/specification.md) | Google identity linking and pre-provisioned Google sign-in | 2 | [sequence](./UC-AUTH-03/sequence.mmd) | Live API scope; real OIDC-provider test open |
| [UC-ADMIN-01](UC-ADMIN-01/specification.md) | User provisioning, maintenance, suspension and role assignment | 6 | [sequence](./UC-ADMIN-01/sequence.mmd) | Live API; residual B2b role-assignment journaling open |
| [UC-ADMIN-02](UC-ADMIN-02/specification.md) | Police hierarchy and external organization master | 5 | [sequence](./UC-ADMIN-02/sequence.mmd) | Live API; B1 ancestor-cycle guard delivered |
| [UC-ADMIN-03](UC-ADMIN-03/specification.md) | System settings and public health check | 3 | [sequence](./UC-ADMIN-03/sequence.mmd) | Public/authenticated live API; release gates open |
| [UC-ADMIN-04](UC-ADMIN-04/specification.md) | Clear test data (DEV reset, paged) | 2 | [sequence](./UC-ADMIN-04/sequence.mmd) | Live through p6vc-core (0.9.76 preview); permanent runs need the owner's OK |
| [UC-ADMIN-05](UC-ADMIN-05/specification.md) | Initialize the system before go-live (one-time job `system-init`) | 0 (job) | [sequence](./UC-ADMIN-05/sequence.mmd) | Job built (0.9.77), not run on live data; workflow = VC-ADR-062 PR 3 |
| [UC-ADMIN-06](UC-ADMIN-06/specification.md) | Init for presentation (demo data, repeatable; job `system-lifecycle`) | 8 (`system.mode` + `system.lifecycle.*` + `system.ownerEmail.*`) | [sequence](./UC-ADMIN-06/sequence.mmd) | API built (0.9.84); job + screen pending |
| [UC-ADMIN-07](UC-ADMIN-07/specification.md) | Init for real use (clean for go-live; job `system-lifecycle`) | 0 (planned, shared with UC-ADMIN-06) | [sequence](./UC-ADMIN-07/sequence.mmd) | Design approved (VC-ADR-068), not built |
| [UC-ADMIN-08](UC-ADMIN-08/specification.md) | Review the nightly backup sets (check a set, compare a table with now) | 2 (`system.backup.*`) | [sequence](./UC-ADMIN-08/sequence.mmd) | Built (0.9.112), offline verified; live proof open |
| [UC-ADMIN-09](UC-ADMIN-09/specification.md) | Restore chosen rows from a nightly backup set (preview, then password) | 2 (`system.backup.restore*`) | [sequence](./UC-ADMIN-09/sequence.mmd) | Built (0.9.114), offline verified; live proof open |
| [UC-ADMIN-10](UC-ADMIN-10/specification.md) | Restore the whole system from a backup set (4 confirmations; job `system-lifecycle`) | 0 (shared with UC-ADMIN-06, `kind: RESTORE`) | [sequence](./UC-ADMIN-10/sequence.mmd) | Backend live (0.9.115); screen built (FE 0.9.65); a real restore by the data owner open |
| [UC-ADMIN-12](UC-ADMIN-12/specification.md) | Close the system for maintenance — a window + message; only SYSTEM_ADMIN works inside it | 3 (`system.maintenance.status` public, `set`, `clear`) | [sequence](./UC-ADMIN-12/sequence.mmd) | Live (0.9.123 / FE 0.9.73), proven 2026-12-04 |
| [UC-ADMIN-13](UC-ADMIN-13/specification.md) | One user's activity history — lookups, changes, sign-ins of one account, and its complete PDF report (SHA-256 recorded) | 4 (`audit.userActivity`, `audit.userActivityReport`, `audit.verifyActivityReport`, `audit.vehicleAccessReport`) | [sequence](./UC-ADMIN-13/sequence.mmd) | PR 1 live (0.9.130); PR 2 live (0.9.131); three questions + whole IP live (0.9.133); PR 3 (screen, FE 0.9.81) built |
| [UC-ADMIN-11](UC-ADMIN-11/specification.md) | Back up now (a complete set YYYYMMDDTHHMM; job `system-lifecycle` kind BACKUP) | 1 (`system.backup.now`) | [sequence](./UC-ADMIN-11/sequence.mmd) | Live (0.9.122 / FE 0.9.69): pressed 2026-12-04 → set 20261204T0612; restored from it, read-back 0 changed |
| [UC-CAMP-01](UC-CAMP-01/specification.md) | Create, list and revoke registration campaigns | 3 | [sequence](./UC-CAMP-01/sequence.mmd) | Live API; browser/business UAT open |
| [UC-CAMP-02](UC-CAMP-02/specification.md) | Validate a public registration campaign token | 1 | [sequence](./UC-CAMP-02/sequence.mmd) | Live through p6vc-core; browser/business UAT open |
| [UC-PHOTO-01](UC-PHOTO-01/specification.md) | Upload five staged vehicle photos | 1 | [sequence](./UC-PHOTO-01/sequence.mmd) | Live API; device/browser media UAT open |
| [UC-REG-01](UC-REG-01/specification.md) | Vehicle application submission with five photos | 2 | [sequence](./UC-REG-01/sequence.mmd) | Live API; B2 retry reconciliation delivered; quota/ambiguous recovery manual |
| [UC-REG-02](UC-REG-02/specification.md) | Administrator review, approval or rejection of vehicle registration | 4 | [sequence](./UC-REG-02/sequence.mmd) | Live API; human review UAT + residual B2b approval journaling open |
| [UC-REG-04](UC-REG-04/specification.md) | Submitter checks the status of his registration request (public, VC-ADR-071) | 1 | [sequence](./UC-REG-04/sequence.mmd) | Built, offline verified; live proof open |
| [UC-VEH-01](UC-VEH-01/specification.md) | Authorized vehicle registry, plate search, details and disclosure | 7 | [sequence](./UC-VEH-01/sequence.mmd) | Live API; C2/C6 FE wired; browser/business UAT open |
| [UC-VEH-02](UC-VEH-02/specification.md) | Direct authorized vehicle or primary contact correction | 2 | [sequence](./UC-VEH-02/sequence.mmd) | Live API; C3 maintenance delivered; browser/business UAT open |
| [UC-OWNER-01](UC-OWNER-01/specification.md) | Owner proposes a change; Registration Admin approves | 5 | [sequence](./UC-OWNER-01/sequence.mmd) | Live API; C1/C4 FE wired incl. own lists + approver proposedDelta |
| [UC-OWNER-02](UC-OWNER-02/specification.md) | Vehicle owner opens his own account or sets a new password (public, VC-ADR-086) | 1 | [sequence](./UC-OWNER-02/sequence.mmd) | Built, offline verified; live proof open |
| [UC-QR-01](UC-QR-01/specification.md) | Authenticated QR scan and resolve | 1 | [sequence](./UC-QR-01/sequence.mmd) | Live API token resolution; physical QR/device acceptance open |
| [UC-QR-02](UC-QR-02/specification.md) | Issue, revoke and rotate vehicle QR token | 6 | [sequence](./UC-QR-02/sequence.mmd) | Live API token lifecycle; physical QR acceptance open |
| [UC-PHOTO-02](UC-PHOTO-02/specification.md) | List or replace a registered vehicle photo | 1 | [sequence](./UC-PHOTO-02/sequence.mmd) | Live API; browser/device media + Drive privacy UAT open |
| [UC-RET-01](UC-RET-01/specification.md) | Cancel vehicle and list retention work due | 2 | [sequence](./UC-RET-01/sequence.mmd) | Live API; scheduler/notification + business UAT open |
| [UC-RET-02](UC-RET-02/specification.md) | Retention approval, worker deletion and job status | 4 | [sequence](./UC-RET-02/sequence.mmd) | Job-tracked retry evidence; destructive execution disabled; C5 blocked D5+B3 |
| [UC-AUD-01](UC-AUD-01/specification.md) | Restricted lookup/change audit query and JSON export | 2 | [sequence](./UC-AUD-01/sequence.mmd) | Live API; audit/business acceptance open |

- [Traceability Matrix](../traceability-matrix.md)
- [Machine-readable UC catalog](./catalog.json)
- [UML and design standard](../../../../blueprint/standards/USE_CASE_SEQUENCE_STANDARD.md)
- [Live API automation and executed evidence](../LIVE_API_AUTOMATION.md)
- [Backend acceptance report](../BACKEND_ACCEPTANCE_REPORT_20261117.md) (historical evidence; current baseline above supersedes its counts)

**CI guarantee:** every inventory operation name appears in the catalog exactly once, every spec/diagram pair exists, Mermaid structure is checked, every embedded preview equals its canonical `.mmd` after trimming, and referenced source/test files exist, every owned operation is drawn in its diagram, and no participant is a retired runtime (GAS API engine, Sheets, Worker gateway). CI is not graphical rendering, browser UAT, production security review or runtime certification.

## Design and evidence gates

1. Business requirements, actors, inputs, preconditions, success and errors remain traceable to the approved baseline.
2. Source and diagrams reflect current implementation, including locks, sessions, audit and recovery; known discrepancies stay explicit.
3. FE/BE DTO and permission wiring is recorded separately from browser/business acceptance. C1–C4/C6 delivered does not imply C5 or UAT passed.
4. Live DEV evidence is scoped to the live suite through the core (112/112, 64/64 operations) and the live UI journey; it is not business UAT.
5. Physical QR, real OIDC provider, destructive retention, browser/business UAT, PDPA/security and production release remain open gates.

## Discrepancy governance

[Known conflicts](../traceability-matrix.md#open-contract-and-design-discrepancies) are not silently reconciled. Approved business requirements override older draft descriptions, but code-vs-contract mismatches require an owner/security decision and reviewed change. Historical reports remain evidence for their own date/SHA only.
