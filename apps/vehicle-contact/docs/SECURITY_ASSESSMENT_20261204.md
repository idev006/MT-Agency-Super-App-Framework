# Security assessment — 2026-12-04 (VC-ADR-088)

The owner asked whether the web app is secure (2026-12-04, "ตอนนี้ FE ปลอดภัยแล้วใช่มั้ย"). We found three gaps: no Content
Security Policy, no bot check on the public pages, and no security test of the live system. The owner then said
"ทำส่วนที่ยังขาด ยกเว้นเรื่อง PDPA". This report records what was closed, how it was tested, and what is still open.
PDPA is out of scope: legal handles consent at go-live.

System tested: DEV, backend 0.9.128 (Cloud Run core + gateway), web app 0.9.78 (GitHub Pages), GAS photo bridge @183.

## 1. What was closed

| Gap | Fix | Where | Tests |
|---|---|---|---|
| No CSP | The built `index.html` carries a CSP `<meta>`. Scripts load only from the site. API calls go only to the core origin and Google Fonts. Images come only from the site, `data:` or `blob:`. `object-src 'none'`. | `frontend/csp.config.js` (FE 0.9.77, #514) | CSP-01..03; every E2E test fails on a CSP violation (`e2e/fixtures.js`) |
| No bot check on public pages | Proof of work in place of a CAPTCHA service: no account, no key, no cost, nothing to renew, no visitor data sent to a third party. It applies to `registrations.submit`, `registrations.status` and `owners.activate` when they are called without a session. The browser spends about 1 s; the core checks one hash. Each proof is accepted once and only for one operation. | `backend/core/src/lib/domain/policies/BotProof.js`, `use-cases/bot-check.mjs`, gateway `frontend-gateway.mjs` (BE 0.9.128 #517, FE 0.9.78 #518) | BC-01..05, BOT-W-01..03, GW-03d |
| No live security test | A read-only probe of the live system run from outside, as an attacker without an account would see it. About 25 requests, writes no data, and is safe to run at any time. | `backend/gas/scripts/live-security-probe.mjs` | SEC-01..10 (below) |

Also checked:

- **npm audit:** 0 known vulnerabilities in `frontend`, `backend/core` and `backend/gas`.
- **Secret scan of the repository:** no real secret found. The only matches are key-shape checks and synthetic test fixtures.

## 2. Live probe result (2026-12-04, backend 0.9.128)

`node scripts/live-security-probe.mjs` (in `backend/gas`) gave `SECURITY_PROBE {"status":"PASS","pass":10,"fail":0}`.

| ID | Check | Result |
|---|---|---|
| SEC-01 | Another site cannot call the core from a browser (CORS) | PASS: preflight 403, POST `ORIGIN_NOT_ALLOWED` |
| SEC-02 | A request with no origin (a script) is refused | PASS: 403 `ORIGIN_NOT_ALLOWED` |
| SEC-03 | Protected operations need a session; a made-up token gets no data | PASS: `INVALID_SESSION_PAYLOAD` / `UNAUTHENTICATED` |
| SEC-04 | Broken requests (bad JSON, `__proto__`, wrong version, unknown op) get a fixed code and no stack trace or path | PASS |
| SEC-05 | A 3 MB body is refused and the core keeps answering | PASS: `REQUEST_TOO_LARGE` |
| SEC-06 | Answers are `no-store` and `nosniff`; no `x-powered-by` header | PASS |
| SEC-07 | A public lookup without a proof is refused; with a proof it passes the gateway and the core | PASS: `BOT_CHECK_FAILED` without, `RECEIPT_NOT_FOUND` with |
| SEC-08 | Firestore cannot be read without Google credentials | PASS: HTTP 403 |
| SEC-09 | The photo bridge refuses a request the core did not sign | PASS |
| SEC-10 | Web site: CSP present, HTTPS forced (HSTS), no source maps, no secret-like text in the scripts | PASS |

The web app itself was also checked on the live site: the status page (`#/register/status`) sends a proof and gets the
normal "not found" answer for a synthetic receipt.

## 3. Already in place before this round (not changed)

- **Sign-in:**
  - passwords are stored as salted hashes with a server pepper (Secret Manager);
  - login takes constant work and gives one answer for wrong user or wrong password;
  - repeated failed logins hit a limit (`LOGIN_RATE_LIMIT`);
  - sessions are 64-hex tokens, stored only as a digest, with idle and absolute expiry;
  - an RBAC matrix test covers every operation.
- **Two envelope checks:**
  1. The gateway on Cloud Run checks origin, size, known fields, known operations, DTO shape and session shape.
  2. The core checks the DTO, the session and the role again.
- **Per-IP and per-campaign limits** on the public path. Duplicate registrations are not disclosed.
- **Keyless deploys:** GitHub signs in to Google Cloud through Workload Identity Federation, so there is no service-account key to leak or rotate.
- **Audit logs** of administrative actions (`vc_change_audit`), redacted summaries only.

## 4. Known gaps / accepted risks

| Item | Why it stays | Mitigation |
|---|---|---|
| `frame-ancestors` (clickjacking) cannot be set from a `<meta>`, and GitHub Pages cannot send headers | Hosting limit | The app has no one-click dangerous action: deletes and restores need typed phrases, codes and passwords. Revisit if the app moves to a host that can send headers. |
| A determined attacker can still pay the proof-of-work cost | By design: it raises the cost; it does not block a well-resourced attacker | Per-IP limits plus one-time proofs; maintenance mode can close the public pages |
| Photo links in Google Drive | Photos are served through the core, never as public Drive links. The risk is a person sharing the Drive folder by hand. | Owner's Drive folder stays private; the on-demand audit job `drive-photo-audit` compares rows and files |
| A missing session and a made-up session give different error codes on some operations | The codes reveal only "no session" versus "bad session"; never data | Accepted |
| Brute-force login is tested only offline | A live brute-force test would lock real accounts and fill the logs | The login failure limit (`LOGIN_RATE_LIMIT`, AuthFlows.js) and the constant-work login, both tested offline |
| No external penetration test | Cost (owner pays, no new costs) | This probe and the RBAC tests; reconsider before go-live if a budget appears |
| Google account and GitHub organization security (2FA, recovery) | Outside the code | Owner task: keep 2FA on both; see `MAINTENANCE_RUNBOOK.md` |

## 5. How to run it again

Run the probe after any change to the gateway, the core's public operations or the web app's hosting:

```
cd apps/vehicle-contact/backend/gas
node scripts/live-security-probe.mjs
```

Each run writes `test-results/p6vc-live-security-probe.json`.
