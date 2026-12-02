# P6 Vehicle Contact — Current Delivery Status / Resume Here

**Last verified:** 2026-12-02 (Asia/Bangkok) — backend **0.9.102** (GAS bridge @158) + FE **0.9.46** live, proven through the Node core: **live suite 121/121** (authenticated 89/89 covering **73/73** operations) + DATA_PROOF 7/7 fresher than the suite + SUITE_PURGE (38 rows deleted, 0 left, independent read-back) on the dedicated account `p6vc-live-suite` (VC-ADR-072).
**System initialized 2026-11-29** (UC-ADMIN-05, VC-ADR-062, run 46266156600): test data deleted (903 rows) after a SUCCESSFUL backup to gs://p6vc-init-backup-mt-iam-core-2026/init-20261129; only `systemadmin` remained; the reset is off for good. Since then: demo data set (VC-ADR-068, mode DEMO); the live suite runs again on a dedicated SYSTEM_ADMIN + REGISTRATION_ADMIN account and deletes what each run created (VC-ADR-072, owner option (ข) 2026-12-02). Public registration (VC-ADR-071) is built and **switched OFF**. **Status:** DEV / synthetic data only. **p6vc-core is the only backend** (VC-ADR-051 done 2026-11-28): it answers all operations (73 since VC-ADR-071); **p6vc-api was deleted from Cloud Run** (owner: "ลบ p6vc-api"; workflow retire-vehicle-api.yml run 46152626788; old URL → 404; code backed up on the owner's machine + git history). Not production-ready; go-live items in [ROADMAP.md](ROADMAP.md) R14 / R16 / R17.
**Main:** see `git log origin/main`. Next-session handoff: [HANDOFF_NEXT_SESSION_20261128.md](HANDOFF_NEXT_SESSION_20261128.md). Before any work: `git fetch origin main`, compare, read open PRs / issues / CI.

This page is the **current truth only** (short on purpose). Older proofs live in this file's git history, the
[DECISION_LOG.md](DECISION_LOG.md) evidence column and the dated `*_EVIDENCE_*` documents (they prove only their own date).
Next steps, rules and the ready-to-paste prompt: [PROJECT_HANDOVER.md](PROJECT_HANDOVER.md).

## 1. What runs (DEV, Google Cloud asia-southeast3 + GAS)

| Component | Now | Notes |
|---|---|---|
| Web app | **FE 0.9.46** on GitHub Pages (0.9.28–0.9.46: sticker print profiles + roll PDF VC-ADR-070, public registration form + status page VC-ADR-071 — see DECISION_LOG) (0.9.26 #368: no password in browser storage, pages load on demand — first JS 572 → 207 KB; 0.9.27 #370: UI reaches media only through ports, FE dependency rule, `core-*` repositories; #371 FE ↔ BE request contract test); earlier #357: 3 UI fixes found by the live sweep; the browser calls p6vc-core `/api/frontend` directly | photos shown by Drive link (thumbnail at once, full size on tap, API fallback) |
| **p6vc-core** (Cloud Run, Node 22 ESM, async, gRPC Firestore) | front door; answers **73 / 73** operations itself, health included (N4 PR 1) | 2 vCPU, 512 Mi, cpu-boost, `UV_THREADPOOL_SIZE=2×vCPU`, secrets: media bridge + `p6vc-auth-pepper` (also the key of the registration QR token, `deriveSecret`) |
| p6vc-api (legacy engine) | **deleted 2026-11-28** (Cloud Run service gone, its deploy / rollback workflows removed, the core has no legacy integration) | the shared rules moved into the core as `backend/core/src/lib` (N4, 0.9.75); `backend/gas/tests` stays as the 914-test specification; backup `F:\programming\police6\p6vc-api-backup-20261128` |
| GAS web app (image manager) | **photo bridge ONLY** (`MediaBridge.gs` + `appsscript.json`), pinned **@158** | the deploy chain pushes the bridge by default (#348, proven: "Pushed 2 files"); `--full-api` + RESTORE_GAS_API_FILES = rollback only |
| Cloud Run Jobs | `p6vc-housekeeping` (APPLY: Drive trash, 30-day undo, daily 03:30 Bangkok; rule 3 = journal file-cleanup requests, 0.9.102), `p6vc-photo-audit` (read-only, after each deploy), `p6vc-reference-seed` (manual, DRY_RUN default), `p6vc-admin-tools` (manual, typed approval) | all from the live core image |
| Firestore `(default)` | 26 tables (+ vc_rate_limits), **38** composite indexes (`contracts/firestore-indexes.v1.json`, all live 2026-12-02), TTL on log tables + vc_rate_limits | latest: vc_operation_journal(status, _seq) for housekeeping rule 3 |
| Cloudflare Worker | retired and deleted (W1) | — |

Operations on the core (`backend/core/src/facade/operations.mjs`): shared flows (`FLOWS`, 16: officer path, auth, public registration)
and native async use cases (`USE_CASES`, `backend/core/src/use-cases/`) for everything else; `system.health` from the shared
`systemHealth()` without a store read. `retention.execute` (permanent delete) stays OFF unless `VEHICLE_RETENTION_EXECUTE_ENABLED=true`
(not set on Cloud Run), exactly as the legacy engine.

## 2. Last proof (2026-11-29 Bangkok) — one deploy + proof per slice

| Version (commit) | Slice | Deploy chain (all exit 0) | Live suite through the core | DATA_PROOF 7/7 started … after inventory ended … |
|---|---|---|---|---|
| **0.9.75** (`f1e8137`, #366; tests #367 #369; FE #368 #370 #371 → main `e6870af`) | N4 code move: the shared rules are `backend/core/src/lib` (no behaviour change); FE 0.9.26–0.9.27 | GAS @127 bridge PASS (0.9.75); core 46212654366, jobs 46212888181; Pages 46219191498 | **full test PASS 12/12** (2026-11-29 03:19Z): core 182, spec 914, web 309, E2E 31, 112/112 p50 313 ms, live UI 11/11 + 58 page views | 03:19:08.254Z after 03:19:08.115Z |
| **0.9.74** (`fda2932`, #361) | fix: malformed requests BAD_REQUEST again without the legacy engine (0.9.73 regression LIVE-06, found by the live full test) | GAS @126 bridge PASS; core 46151487282, jobs 46151691977 (no p6vc-api step) | **full test PASS 12/12**: 112/112 p50 100 ms, live UI 11/11 + 58 page views | 13:59:03.080Z after 13:59:02.971Z |
| 0.9.73 (`547148b`, #360) | p6vc-api retired in code: no legacy engine, chain without p6vc-api, uptime scripts on the core | GAS @125 bridge PASS; core 46149543175, jobs 46149780415 | full test FAIL: LIVE-06 (fixed in 0.9.74) + one flaky mocked E2E (31/31 on rerun) | — |
| 0.9.72 (`090da5e`, #356) | N4 PR 1: health on the core (64/64) | GAS @124 bridge PASS; api 46140516591, core 46140708899, jobs 46140915295 | 112/112, p50 324 ms | 11:44:32.206Z after 11:44:32.115Z |
| 0.9.71 (`593ce65`, #355) | N3: users, organizations, campaigns (15) | GAS @123 bridge PASS; api 46139518696, core 46139745481, jobs 46139958627 | 112/112 | 11:31:17.174Z after 11:31:17.074Z |
| 0.9.70 (`f9fcd80`, #354) | N2: photos, retention, audit (9) | GAS @122; api 46138511190, core 46138681682, jobs 46138933503 | 112/112 | 11:18:43.411Z after 11:18:43.314Z |
| 0.9.69 (`48b30cf`, #353) | N1b PR 5: QR issue / revoke / replace / export (4) | GAS @121; api 46137227644, core 46137409267, jobs 46137635760 | 112/112, p50 281 ms | 11:02:34.480Z after 11:02:34.394Z |
| 0.9.68 (`c4797da`, #352) | N1b PR 4: vehicle admin + change requests (7) | ran **twice by mistake** (same commit, every step exit 0); pinned GAS @120 (@119 = identical, unused) | 112/112, p50 483 ms | 10:48:44.225Z after 10:48:44.020Z |
| 0.9.67 (`2f4a74e`, #351) | N1b PR 3: registration review (4) | first deploy on the bridge default: GAS "Pushed 2 files", @118 bridge PASS; api 46134851770, core 46135074798, jobs 46135286825 | 112/112, p50 353 ms | 10:32:08.885Z after 10:32:08.796Z |

Route probe (unauthenticated, header only) on 0.9.67: `registrations.listPending` / `registrations.review` → `x-p6vc-answered-by: core`.
Offline at the last slice: core tests 182/182, legacy `npm run check` 914/914, `gen-system-maps --check`, `validate-ssot`, `validate-usecase-ssot` PASS.
Earlier: 0.9.66 (G1 bridge-only GAS, R11 RESET_PREVIEW) and before — see git history and DECISION_LOG.

**Full automated test (#357):** `node scripts/p6vc-full-test.mjs --offline | --live` — L0 static, L1 unit (core 182 incl. the legacy acceptance through the core, legacy 914, web 301), L2 mocked browser E2E + axe (31), L3 production build aimed at the core, L4 live suite + DATA_PROOF freshness, L5 live UI journey (`frontend/scripts/live-journey-ui.mjs`: approve in the review page → read-back → owner / staff / public QR page; route sweep 4 roles × desktop / phone = 58 page views: renders, no error, every API call to the core, axe clean, no sideways scroll). Report `test-results/p6vc-full-test.{json,md}`. Result: **PASS 12/12** on main `a391d59` (2026-11-28 12:19–12:28 UTC): core 182, legacy 914, web 301, web E2E 31, build → core, live suite 112/112 p50 114 ms, DATA_PROOF 12:24:31.486Z after inventory 12:24:31.380Z, live UI 11/11 checks + 58/58 page views. The sweep first found 3 UI defects (About sideways on the phone + unfocusable tables, QR scanner hint contrast, reset title contrast) — fixed in FE 0.9.25.

## 3. Completed slices and next work

- **N1b** ([#312](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/312)) done — 16 ops (0.9.61–0.9.69). Approval's duplicate check is a plate + province query (no whole-table vehicle read); pending / change lists = one window + COUNT; each write path one commit; the review QR token derived exactly as the legacy engine.
- **N2** ([#313](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/313)) done — 9 ops (0.9.70).
- **N3** ([#314](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/314)) done — 15 ops (0.9.71); `users.assignRoles` now reads THE newest role journal (legacy `.at(-1)` bug on Firestore fixed).
- **N4** ([#255](https://github.com/idev006/MT-Agency-Super-App-Framework/issues/255)) done for the runtime: 0.9.72 nothing forwarded; 0.9.73–0.9.74 no legacy engine in the core or the deploy chain; p6vc-api deleted from Cloud Run (after the live full test PASS 12/12; live suite 112/112 again after the delete). Code move done in 0.9.75: the shared rules are `backend/core/src/lib` (no behaviour change).

## 4. Open owner decisions / actions (not engineering)

**Done 2026-11-29:** core uptime check + alert live (old p6vc-api check removed), Firestore delete protection on, old `p6vc-api` images deleted (VC-ADR-058). R14 capacity **done** (owner 2026-11-29: no always-on instance, min-instances stays 0 also at go-live — VC-ADR-059; load test on 0.9.75 (2026-11-29, `backend/core/scripts/load-test.mjs`, from one office connection): **login** 100 at once 0/300 errors p50 1.3 s p95 1.6 s (0.9.51: 2.4 s / 5.1 s), sustained 1,000 logins 0 errors p50 1.1 s; **lookup** 100 at once × 20 waves (2,000 each): 0 errors warm (p95 1.7 s), 0 errors after 16 min idle (p95 2.9 s), 2 errors right after the login run (both client-side: one network failure, one 60 s timeout — the core returned no HTTP error; p95 6.5 s), and one earlier run 58 errors before the report recorded the error kind. Mitigation in FE 0.9.28: one automatic retry for read-only operations after a network or gateway failure, and for every operation after HTTP 429. min-instances stays 0 in DEV; for go-live the owner decides min-instances 1 (steady first-request latency, monthly cost) after a load run from inside GCP) · R16 production switches (protect the pepper secret, Google OIDC decision, `P6VC_SYSTEM_RESET` off, Drive storage, legal/PDPA at go-live — draft PDPA pack for the lawyer/DPO: [docs/legal/pdpa](legal/pdpa/00-README/README.txt), 14 folders, its go-live gate in 13-go-live-checklist) · R17 old log retention (read-only preview first, apply only after the owner confirms) · Firestore PITR + daily backups before the first real data (VC-ADR-058) · live UI checks of each deployed screen.
