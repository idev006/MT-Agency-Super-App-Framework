# UC-REG-04 — Submitter checks the status of his registration request
**Status:** BUILT; OFFLINE_VERIFIED; LIVE_PROOF_OPEN
**Actor:** Registrant without an account (holds the receipt from [UC-REG-01](../UC-REG-01/specification.md), public path)

## 1. Authority and scope
- Decision: VC-ADR-071 (owner 2026-12-01: "ทำ เป็น PR 3" — a status page in this round; finding 5: the receipt + the last 4 digits of the primary contact phone).
- API operation: `registrations.status` (public, no session; API v1 JSON envelope: POST to p6vc-core `/api/frontend`).
- Implementation: `backend/core/src/use-cases/registration-status.mjs`; rules `backend/core/src/lib/domain/policies/PublicRegistrationPolicy.js`.
- Diagram source: [sequence.mmd](sequence.mmd).

## 2. Preconditions
A receipt code from a submit (format `P6-XXXX-XX`) and the last 4 digits of the primary contact phone given in that request.

## 3. Successful outcome / postconditions
The status only: PENDING / APPROVED / REJECTED (+ the reject reason code) / EXPIRED (nobody reviewed it in time, VC-ADR-073), the submit and review dates. No name, phone, plate or photo. One per-IP lookup is counted.

## 4. Failure and alternate paths
- VC-ADR-088 bot check: a request without a session carries a one-time proof of work (`backend/core/src/lib/domain/policies/BotProof.js`, checked in `backend/core/src/use-cases/bot-check.mjs`; about a second in the browser, nothing for the person to do). Missing, reused, for another operation or more than 24 h off → `BOT_CHECK_FAILED` before anything runs or is counted (the web app tries once more with a new proof). Staff intake with a session is not checked. Tests `BC-01`…`BC-05`, `BOT-W-01`…`BOT-W-03`.
Malformed input → `INVALID_REQUEST`. Unknown receipt, wrong digits, or a rejected request already deleted after its retention days (VC-ADR-065) → the same `RECEIPT_NOT_FOUND` (no oracle). Over the per-IP lookup limit (the submit limits × 5) → `RATE_LIMITED`, nothing counted.

## 5. Persistence / external side effects
- `vc_registration_requests` (read by `receipt_code`)
- `vc_settings` (`public_registration`, the limits)
- `vc_rate_limits` (per-IP lookup counters, IP as an HMAC digest, TTL 2 days)

## 6. Acceptance trace
- Test case IDs: `ST-01`, `ST-02`, `ST-03` (`backend/core/tests/public-registration.test.mjs`), `PUB-E2E-03` (web, phone + desktop).
- Live evidence: open (VC-ADR-071 live proof).

## 7. Development notes / explicit gaps
CAPTCHA (agreed next step) would sit in front of this lookup and of the submit.

## 8. Approval conditions
Traceability check PASS; the answer carries no personal data; every miss gives the same code.

## 9. GitHub Mermaid Preview

```mermaid
sequenceDiagram
  autonumber
  actor Registrant as Registrant (no account, holds the receipt)
  participant FE as Web app (Vue) #/register/status
  participant Core as p6vc-core /api/frontend
  participant DB as Firestore
  Registrant->>FE: Receipt code (P6-XXXX-XX) + last 4 digits of the contact phone
  FE->>Core: registrations.status(receiptCode, phoneLast4) — no session
  Core->>DB: One round: public_registration setting, requests with this receipt, per-IP lookup counters
  alt Over the per-IP lookup limit
    Core-->>FE: RATE_LIMITED (nothing counted)
  else Counted
    Core->>DB: per-IP lookup counters +1 (even when nothing matches)
    alt Receipt found AND the phone ends with the 4 digits
      Core-->>FE: status PENDING / APPROVED / REJECTED (+ reason code) / EXPIRED (VC-ADR-073), dates — no name, phone, plate or photo
    else Unknown receipt OR wrong digits OR the rejected request was already deleted
      Core-->>FE: RECEIPT_NOT_FOUND (one answer for every miss: no oracle)
    end
  end
```
