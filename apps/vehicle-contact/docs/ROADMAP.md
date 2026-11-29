# P6 Vehicle Contact — roadmap to finish (tracked)

Owner, 2026-11-27: *"จงวางแผน เพื่อดำเนินการให้ครบ และ track ได้"*. One ordered list; every item is a GitHub issue with its done
criteria. Owner 2026-11-28 approved the local-first DEV plan (VC-ADR-052); the owner's later prompt (2026-11-28) requires the owner's OK for every merge and every deploy round.
Work goes top to bottom unless the owner reorders. Each item = small PRs → local tests + green CI → DEV deploy → proof (live suite
through the core + DATA_PROOF fresher than the suite, dual call, Firestore read-back, load test on hot paths).

**Where to look:** milestones [Node core](https://github.com/idev006/MT-Agency-Super-App-Framework/milestone/1) ·
[Photos](https://github.com/idev006/MT-Agency-Super-App-Framework/milestone/2) ·
[Go-live readiness](https://github.com/idev006/MT-Agency-Super-App-Framework/milestone/3) — each shows % done.
From a terminal: `gh issue list --label status:in-progress` · `gh issue list --milestone "Photos (VC-ADR-049/050)"`.
Status labels: `status:todo` → `status:in-progress` → closed (with the evidence in the decision log).

## The list

| # | Item | Issue | Depends on | Status |
|---|---|---|---|---|
| R01 | Prove the per-vehicle photo folders live (0.9.55) | [#294](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/294) | — | **done** (evidence VC-ADR-046 0.9.53–0.9.55) |
| R02 | Photos by Drive link instead of base64 (PR B) | [#295](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/295) | R01 | **done** (0.9.56: 5 photos 3.5–5.6 s → 0.7–1.5 s) |
| R03 | Photo rules by the system admin, applied on the device: size, quality, max bytes, min size, orientation (VC-ADR-055); replace compresses; admin fields | [#296](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/296) | — | **done** — BE 0.9.64 + FE 0.9.24, suite 112/112 + DATA_PROOF; owner phone check passed |
| R04 | Move existing photos into their vehicle folders (PR C, dry run first) | [#297](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/297) | R01 | todo |
| N1a | Foundation + system / list ops as native async Node (7 ops; system.health stays legacy until N4) — VC-ADR-051 | [#311](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/311) | — | **done — 0.9.60 proven** (PRs 1–3 + fix #323; core 22/64; 126/126 live suite, DATA_PROOF 7/7; system.health deferred to N4) |
| N4a | Browser calls the core directly; no Worker route in the web build (VC-ADR-052) | [#322](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/322) | N1a core front door | **done — FE 0.9.23 live** (PR #324, Pages run 46050309613; public browser and core gateway proof) |
| N1b | Vehicles, QR, change requests, registration review (16 ops) | [#312](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/312) | N1a | **done — 0.9.61–0.9.69 proven** (PRs 1–5: #326 #328 #351 #352 #353; each 112/112 + DATA_PROOF 7/7) |
| N2 | Photos, retention, audit (10 ops) | [#313](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/313) | N1a | **done — 0.9.70 proven** (#354; 112/112 + DATA_PROOF 7/7; retention.execute stays off) |
| N3 | Users, organizations, campaigns (15 ops) | [#314](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/314) | N1a | **done — 0.9.71 proven** (#355; 112/112 + DATA_PROOF 7/7) |
| T1 | Code map covers the Node core (acorn) + LSP config for core + README current + Kanban board document (VC-ADR-056) | [#336](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/336) | — | **done** — #339 |
| L1 | Web app + Node core on localhost with stub adapters — test without deploying (VC-ADR-056) | [#337](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/337) | — | **done** — #340 (proven on localhost; smoke test in CI) |
| W1 | Retire the Cloudflare Worker: out of the live suite / CI / docs, then delete it (owner approved deletion) | [#338](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/338) | — | **done** — #341 + Worker deleted from Cloudflare (workers.dev 404); suite 112/112 |
| G1 | Reduce GAS clasp project to signed photo bridge only | [#329](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/329) | R10, R11, trigger retirement, separate source-removal confirmation | **done** — GAS @117 = MediaBridge.gs + appsscript.json only; suite 112/112 + DATA_PROOF; bridge is the deploy default (#348) |
| R10 | GAS 2c-3b — reference seed as a core job | [#303](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/303) | — | in progress — native async job + manual workflow deployed; DRY_RUN execution succeeded on 0.9.63, independent Firestore COUNT 645; recovery workflow still withheld because it deletes rows |
| R11 | GAS 2c-3c — first admin + admin reset as core jobs (security review) | [#304](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/304) | owner security OK | **done** — 0.9.66: RESET_PREVIEW proven live (nothing written, read back); APPLY only when the owner needs it |
| N4 | Cut-over: last ops to the core (incl. `system.health`); delete p6vc-api + legacy use-case code (Worker already gone — W1; GAS already bridge only — G1) | [#255](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/255) | N1b–N3, R10 | **done (runtime)** — 0.9.72 nothing forwarded; 0.9.73/0.9.74 no legacy engine; p6vc-api deleted 2026-11-28 after full test PASS 12/12; shared rules moved into the core as `backend/core/src/lib` (0.9.75, code only; full test PASS 12/12 2026-11-29) — **N4 done** |
| R14 | Capacity for 100 simultaneous logins (sustained test, min-instances decision) | [#306](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/306) | owner cost decision | **done — owner: min-instances stays 0 (VC-ADR-059)**; load test on 0.9.75 (2026-11-29, `backend/core/scripts/load-test.mjs`, from one office connection): **login** 100 at once 0/300 errors p50 1.3 s p95 1.6 s (0.9.51: 2.4 s / 5.1 s), sustained 1,000 logins 0 errors p50 1.1 s; **lookup** 100 at once × 20 waves (2,000 each): 0 errors warm (p95 1.7 s), 0 errors after 16 min idle (p95 2.9 s), 2 errors right after the login run (both client-side: one network failure, one 60 s timeout — the core returned no HTTP error; p95 6.5 s), and one earlier run 58 errors before the report recorded the error kind. Mitigation in FE 0.9.28: one automatic retry for read-only operations after a network or gateway failure, and for every operation after HTTP 429. min-instances stays 0 in DEV; for go-live the owner decides min-instances 1 (steady first-request latency, monthly cost) after a load run from inside GCP |
| R16 | Production switches + owner actions (reset off, Drive storage, legal, pepper, Google login; GAS trigger already deleted 2026-11-28) | [#307](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/307) | before real data | **done (technical, 2026-11-29)** (VC-ADR-061/062): Drive kept (free), Google link card hidden, pepper 30-day delayed destroy, GAS trigger removed, DEV test data cleared (owner OK: 24,517 rows deleted, 557 Drive files to the trash, read-back 1 row = the reset audit), `P6VC_SYSTEM_RESET` = DISABLED (repo variable + core redeploy run 46246130449; preview answers OPERATION_DISABLED); go-live init = UC-ADMIN-05 job; PDPA deferred by the owner |
| R17 | Apply the new log retention to old rows (preview + confirm) | [#308](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/308) | — | **done — nothing to apply** (2026-11-29, VC-ADR-058): read-only preview `backend/gas/scripts/log-retention-preview.mjs` scanned 6,777 log rows; 615 lack expire_at (synthetic DEV rows written 2026-11-25 before VC-ADR-040), **0 would be deleted now**, all would expire later; every row written since carries expire_at, and DEV data is reset before real data, so no apply step is needed. Re-run the preview after the go-live reset (expect missingExpiry 0). |

Progress of the engine move: **64 of 64 operations live** on the core (2026-11-28, 0.9.72): shared flows 16 (officer path, auth,
public registration), native async use cases for the rest (N1a, N1b, N2, N3) and `system.health` (N4 PR 1). p6vc-api receives nothing;
its removal is the rest of N4 ([NODE_CORE_FINISH_PLAN.md](NODE_CORE_FINISH_PLAN.md), VC-ADR-051).

## Done (evidence in DECISION_LOG.md)
- Node core phases 0–2: front door, Integration Manager, shared flows, store rules, async Firestore (gRPC), officer path.
- Wave 0–2: transactions, one password hash rule; auth; public registration (validate, references, upload, submit).
- Performance: login 2,970 → 271 ms at 1 in flight, 0/300 errors at 100 (2 vCPU + thread pool, peppered 60k hashes
  VC-ADR-048, rate-limit 6 rows); submit duplicate check by plate.
- GAS clean-up 2c-1 / 2c-2 / 2c-3a: housekeeping + photo audit as core jobs, daily start from GitHub.
- Photos: size policy set by the admin (VC-ADR-049 PR 1); folder per vehicle shared by link (VC-ADR-050 PR A).

## How the list is kept current
When an item starts: its issue gets `status:in-progress`. When its proof passes: the evidence goes into DECISION_LOG.md, the
issue is closed with a link, and this table's status column is updated in the same docs PR.

## Agile Kanban execution (VC-ADR-052)

GitHub Issues and their existing `status:*` labels are the live board: `status:todo` → `status:in-progress` → `status:review`
→ closed with `status:done-evidenced`; use `status:blocked` or `status:on-hold` only when their condition applies. Keep one
primary implementation slice in progress at a time; local unit, generated acceptance and mocked browser E2E run before a
PR. CI, deploy, independent live proof and Firestore read-back are separate gates. Record the SHA and evidence in the issue
and DECISION_LOG; a green local or CI result alone does not mark a runtime change done. The older AGILE_KANBAN.md is a
dated historical board, not a second status source.
