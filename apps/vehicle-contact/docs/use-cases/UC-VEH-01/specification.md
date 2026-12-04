# UC-VEH-01 — Authorized vehicle registry, plate search, details and disclosure
**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN
**Actor:** STAFF / REGISTRATION_ADMIN / SYSTEM_ADMIN (lookup, detail, contacts, photos, history); SYSTEM_ADMIN / REGISTRATION_ADMIN with vehicle.list for the registry

## 1. Authority and scope
- Business baseline: [Approved requirements](../../APPROVED_REQUIREMENTS_BASELINE_R01_R26.md).
- API operations: `vehicles.lookup`, `vehicles.list`, `vehicles.detail`, `vehicles.history`, `contacts.read`, `photos.list`, `vehicles.photo` (API v1 JSON envelope: POST to p6vc-core `/api/frontend`, `system.health` also GET).
- Implementation (p6vc-core): `backend/core/src/lib/application/flows/VehicleReadFlows.js`, `backend/core/src/use-cases/vehicle-search.mjs` (VC-ADR-087 partial search; parser `backend/core/src/lib/domain/policies/PlateQuery.js`, plate parts store rule `backend/core/src/use-cases/plate-parts.mjs`), `backend/core/src/use-cases/vehicle-list.mjs`, `backend/core/src/use-cases/photos-retention-audit.mjs`; router checks, DTO gate and permissions `backend/core/src/facade/operations.mjs` + `backend/core/src/lib/api/controllers/OperationController.js`.
- Diagram source: [sequence.mmd](sequence.mmd) (Mermaid, reviewed alongside spec).

## 2. Preconditions
Valid server session; permissions `vehicle.lookup`, `vehicle.contact.read`, `vehicle.photos.read` and optionally `vehicle.history.read`; registry access requires `vehicle.list`; returned vehicles are ACTIVE.

## 3. Successful outcome / postconditions
Search normalized Thai plate+province across organizations; show permitted contact and 5 photo references with lookup audit; allow user-initiated phone dial. C6 `vehicles.list` provides SYSTEM_ADMIN / REGISTRATION_ADMIN an ACTIVE-only registry with minimal non-PII DTO (`vehicleId`, `plate`, `province`, `vehicleType`, `brand`, `model`, `color`, `status`, `version`, `createdAt`), excluding owner id and contacts. It uses one bounded `vc_vehicles` snapshot, pagination and no cross-sheet join.

VC-ADR-087 partial search: `vehicles.lookup {query}` (or an incomplete `plate` / no `province`) accepts what the officer remembers — "กท", "1234", "กท 1234", "1กท 1234", "กท 1234 กรุงเทพ" (Thai digits, dots, dashes, province aliases and parts of a name). One ACTIVE match → the same full view as a plate lookup; several or none → `{candidates (plate · province · brand · model · colour · type, no contacts), total, truncated, understood}` with at most `vehicle_search.maxResults` (default 20) rows. Every vehicle row carries `plate_series` / `plate_letters` / `plate_number` (store rule on every write; housekeeping backfills older rows once). The old call `{plate, province}` answers exactly as before.

## 4. Failure and alternate paths
Unknown/inactive vehicle, missing permission, revoked session or ambiguous active duplicate fail safely. Registry DTO validation rejects client-supplied `status` / `ownerUserId` spoof filters; server code alone determines ACTIVE scope. No public contact directory is exposed. A partial search needs a series or a number of 3+ digits (`SEARCH_TOO_SHORT`); an unclear or unknown province text answers `PROVINCE_AMBIGUOUS` / `PROVINCE_NOT_RECOGNIZED`; more than `vehicle_search.partialPerHour` (default 60) partial searches by one user in a clock hour → `RATE_LIMITED` (the full plate + province call is not counted).

## 5. Persistence / external side effects
- `vc_vehicles`
- `vc_vehicle_contacts`
- `vc_vehicle_photos`
- `vc_lookup_audit` (a partial search writes `vehicle_id` SEARCH, `lookup_source` SEARCH, `result` MATCHES_n / NOT_FOUND, `query_text`)
- `vc_rate_limits` (`vs:h:<hour>:<user digest>`)
- `vc_settings` (`vehicle_search`, `plate_parts_backfill`)
- `vc_change_audit`

## 6. Acceptance trace
- Test case IDs: `SS-01`…`SS-03`, `PP-01`…`PP-03`, `LK-01`…`LK-08`, `IX-04`, web `SW-01`…`SW-05` + `SW-E2E-01` (VC-ADR-087), `ACTOR-03`, `ACTOR-04`, `GAS-AUTH-LOOKUP.STAFF`, `GAS-AUTH-CONTACT.READ`, `REG-01`…`REG-05`; aggregate live inventory `64/64`.
- Executable evidence references: `backend/core/tests/vehicle-search.test.mjs`, `backend/gas/tests/index-coverage.test.mjs`, `backend/gas/tests/actor-usecase-acceptance.test.mjs`; PR #110 live API evidence baseline `bf3553d`.
- Live evidence (2026-11-29, backend 0.9.75 / FE 0.9.27, main `e6870af`): the live suite through p6vc-core covers **64/64 operations** (112/112 checks, DATA_PROOF read back from Firestore), plus the live UI journey 11/11 and 58 page views. It does not prove every business branch, an external provider or device, destructive retention execution, business UAT or production approval.
- FE status: **WIRED_IN_SOURCE / LIVE_API_VERIFIED / BROWSER_UAT_OPEN**; C2 search/detail and C6 permission-gated registry are wired, with drill-down conditional on `vehicle.lookup`.

## 7. Development notes / explicit gaps
Approved business baseline permits immediate contact/5-photo visibility to authorized staff, no reason prompt. Images may be link-accessible outside the app because of the shared parent folder risk. Live API verification does not constitute browser/business UAT or Drive privacy acceptance.

## 8. Approval conditions
Traceability check PASS; frontend API adapter request/response and errors match backend v1; auth/default-deny and negative tests demonstrated; staging execution evidence linked to SHA; remaining discrepancies dispositioned by ADR.


**Evidence classification:** Source-reviewed model of the code that runs today (p6vc-core on Cloud Run, Firestore, GAS media bridge for Drive), plus scoped live DEV evidence through the core (2026-11-29, backend 0.9.75). It is NOT business UAT, destructive retention execution, real OIDC-provider or physical-QR acceptance, PDPA/security signoff, or production release approval. Runtime discrepancies require decision-log disposition and PR review.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Staff as STAFF / REGISTRATION_ADMIN / SYSTEM_ADMIN
  actor Admin as SYSTEM_ADMIN / REGISTRATION_ADMIN (registry)
  participant FE as Web app (Vue)
  participant Core as p6vc-core /api/frontend
  participant Read as VehicleReadFlows + use-cases/vehicle-list.mjs
  participant DB as Firestore
  participant Bridge as GAS media bridge (Drive)
  opt Approved-vehicle registry
    Admin->>FE: Browse and filter the registry
    FE->>Core: vehicles.list(filters, page, withFilterOptions)
    Core->>Core: Session check, require vehicle.list
    Read->>DB: Round 1: page window + COUNT + person types, round 2: labels
    Core-->>FE: One page, no contacts
  end
  Staff->>FE: Enter plate and province
  FE->>Core: vehicles.lookup(plate, province)
  Core->>Core: Session check, require vehicle.lookup
  Read->>DB: ACTIVE vehicle by business key + lookup audit in the same round
  alt Vehicle found
    Core-->>FE: Vehicle view (permitted fields only)
    FE->>Core: vehicles.detail(vehicleId)
    Read->>DB: Round 1: vehicle, sticker list, audit. Round 2: 360 view by permission
    Core-->>FE: Detail with contacts, photo links, sticker, history summary
    opt Contact needed separately
      FE->>Core: contacts.read(vehicleId)
      Read->>DB: ACTIVE contacts + CONTACT audit (always kept)
    end
    opt Photos
      FE->>Core: photos.list(vehicleId)
      Read->>DB: ACTIVE photo rows with Drive links
      FE->>Core: vehicles.photo(vehicleId, photoId)
      Read->>Bridge: Read one photo + PHOTO audit (log policy)
    end
    opt History permission
      FE->>Core: vehicles.history(vehicleId)
      Read->>DB: Last 100 change-audit entries
    end
    Staff->>FE: Tap the phone number
    FE-->>Staff: The dialer opens by the user tap, never by itself
  else Not found or not allowed
    Core-->>FE: null (the miss is logged too) / FORBIDDEN
    FE-->>Staff: Manual fallback
  end
```
