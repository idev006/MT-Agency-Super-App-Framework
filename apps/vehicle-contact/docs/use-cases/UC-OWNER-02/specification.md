# UC-OWNER-02 — Vehicle owner opens his own account (or sets a new password)
**Status:** BUILT; OFFLINE_VERIFIED; LIVE_PROOF_OPEN
**Actor:** Vehicle owner without an account (holds the receipt of an approved registration from [UC-REG-01](../UC-REG-01/specification.md), public path)

## 1. Authority and scope
- Decision: VC-ADR-086 (owner 2026-12-04: "Approve as proposed" — brief `docs/briefs/BRIEF_OWNER_SELF_ACTIVATION_20261204.md`; the owner opens his account himself so the system admin has no work per owner).
- API operation: `owners.activate` (public, no session; API v1 JSON envelope: POST to p6vc-core `/api/frontend`).
- Implementation: `backend/core/src/use-cases/owner-activate.mjs`; rate rules `backend/core/src/lib/domain/policies/PublicRegistrationPolicy.js`; session revoke `backend/core/src/lib/application/flows/AuthFlows.js`.
- Diagram source: [sequence.mmd](sequence.mmd).
- Web page: `frontend/src/views/OwnerActivateView.vue` (`#/owner/activate`, PR 2), reached from the sign-in page, the APPROVED status (UC-REG-04) and the receipt; after success the sign-in page opens with the username filled in. Picking the owner by username in the vehicle edit page is PR 3.

## 2. Preconditions
A receipt code of an APPROVED registration (format `P6-XXXX-XX`); the vehicle is ACTIVE; the phone given is the vehicle's primary ACTIVE contact phone (`0xxxxxxxxx` or `+66…`, spaces and dashes allowed); a password of 12–128 characters.

## 3. Successful outcome / postconditions
- No account for this phone yet: a new account (username = the phone in local form `0xxxxxxxxx`, display name = the contact name, organization = the vehicle's) with the OWNER role, the chosen password (no forced change), linked as the vehicle's owner.
- An OWNER account for this phone already exists (a second vehicle, or a forgotten password): the new password is set, the vehicle is linked to it if not yet, and every old session of that account is revoked.
- One commit; audit rows `OWNER_ACCOUNT_CREATED`, `OWNER_VEHICLE_LINKED`, `OWNER_PASSWORD_SET` (actor = the owner). The answer: `{username, created, linked}`.

## 4. Failure and alternate paths
- VC-ADR-088 bot check: a request without a session carries a one-time proof of work (`backend/core/src/lib/domain/policies/BotProof.js`, checked in `backend/core/src/use-cases/bot-check.mjs`; about a second in the browser, nothing for the person to do). Missing, reused, for another operation or more than 24 h off → `BOT_CHECK_FAILED` before anything runs or is counted (the web app tries once more with a new proof). Staff intake with a session is not checked. Tests `BC-01`…`BC-05`, `BOT-W-01`…`BOT-W-03`.
Malformed receipt or phone → `INVALID_REQUEST`; password length → `INVALID_PASSWORD`. Unknown receipt, a request not APPROVED, the vehicle not ACTIVE, the phone not the primary contact's, a staff account with the phone as username, or a vehicle already linked to another owner → the same `ACTIVATION_NOT_MATCHED` (no oracle), counted against the receipt. 5 misses for one receipt in a clock hour, or over the per-IP limit (10 / hour, 30 / day) → `RATE_LIMITED`. The same phone activated at the same moment → `BUSY` (try again).

## 5. Persistence / external side effects
- `vc_registration_requests` (read by `receipt_code`)
- `vc_vehicles` (read; `owner_user_id` set, version + 1)
- `vc_vehicle_contacts` (read: the primary ACTIVE contact phone)
- `vc_users`, `vc_user_roles` (the OWNER account; id derived from the phone, so one account per phone)
- `vc_sessions` (revoked on a password reset)
- `vc_change_audit` (the audit rows)
- `vc_rate_limits` (per-IP counters as an HMAC digest; the per-receipt failure counter)

## 6. Acceptance trace
- Test case IDs: `OA-00` … `OA-08`, `OA-10` (`backend/core/tests/owner-activate.test.mjs`); web `OWN-ACT-W-01..03`, `PUB-E2E-04` (phone + desktop); live suite check `OWNERS.ACTIVATE` (a miss answers `ACTIVATION_NOT_MATCHED`).
- Live evidence: open (VC-ADR-086 live proof).

## 7. Development notes / explicit gaps
- Anyone holding both the receipt and the contact phone can set the password — the same trust as the status page (UC-REG-04) plus the full phone; the owner is told to keep the receipt. An SMS / OTP check is deferred (cost).
- CAPTCHA (agreed next step for the public path) would sit in front of this operation too.

## 8. Approval conditions
Traceability check PASS; every miss gives the same code; a staff account is never changed; one commit (no half account).

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Vehicle owner (no account yet, holds the receipt)
  participant FE as Web app (Vue) #/owner/activate
  participant Core as p6vc-core /api/frontend
  participant DB as Firestore
  Owner->>FE: Receipt code (P6-XXXX-XX) + the contact phone + a new password (12+ characters)
  FE->>Core: owners.activate(receiptCode, phone, newPassword) — no session
  Core->>DB: One round: requests with this receipt, this receipt's failures this hour, per-IP counters
  alt 5 failures this hour for this receipt OR over the per-IP limit
    Core-->>FE: RATE_LIMITED (nothing counted)
  else Counted
    Core->>DB: per-IP counters +1
    Core->>DB: Read the vehicle, its contacts, the account named after the phone
    alt APPROVED request AND vehicle ACTIVE AND primary contact phone matches AND (no account OR an OWNER-only account) AND (no owner OR this owner)
      Core->>DB: ONE commit: account + OWNER role (new) or the new password; the vehicle's owner; audit rows
      Core->>DB: Revoke the old sessions (password reset only)
      Core-->>FE: username = the phone (0xxxxxxxxx), created, linked
      Owner->>FE: Sign in with the phone + the new password
    else Any miss
      Core->>DB: this receipt's failures +1
      Core-->>FE: ACTIVATION_NOT_MATCHED (one answer for every miss: no oracle)
    end
  end
```
