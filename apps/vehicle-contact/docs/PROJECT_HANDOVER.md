# P6 Vehicle Contact — Project Handover / Next AI

**Document ID:** P6VC-HANDOVER-001
**Last verified live:** 2026-11-28 (Asia/Bangkok) — backend **0.9.74** / FE **0.9.25**. **p6vc-core is the only backend** (64/64); p6vc-api is deleted; full automated test PASS 12/12. Session handoff: [HANDOFF_NEXT_SESSION_20261128.md](HANDOFF_NEXT_SESSION_20261128.md).
**Status:** current. Read [CURRENT_DELIVERY_STATUS.md](CURRENT_DELIVERY_STATUS.md) (what runs, last proof) with this page (how to work, next steps).

## 1. Ready-to-paste next-AI prompt

```text
You take over P6 Vehicle Contact (repo p6-vehicle-contact/p6-vehicle-contact.github.io — moved from idev006/MT-Agency-Super-App-Framework 2026-12-04; web app https://p6-vehicle-contact.github.io/; app apps/vehicle-contact) as senior engineer /
tech lead. Answer the owner in Thai, concisely; end every answer with a section "สิ่งที่ owner ต้องทำ".

Read first, in order: CLAUDE.md (repo root) → .mt-studio/project.yaml (commands, deploy order, proof gates, gotchas) →
apps/vehicle-contact/docs/CURRENT_DELIVERY_STATUS.md → PROJECT_HANDOVER.md (this) → ROADMAP.md → KANBAN_BOARD.md →
NODE_CORE_FINISH_PLAN.md → DECISION_LOG.md (VC-ADR-046..057) → the generated maps docs/generated/DATA_ACCESS_MAP.md +
CHANGE_CHECKLIST.md. Then verify the live state yourself: git fetch origin main; gh pr list; gh issue list --label
status:in-progress; CI; curl the core "/" for backendVersion.

Shape (VC-ADR-056): FE shell (GitHub Pages) → p6vc-core (Node, Cloud Run) → Firestore; ops not yet on the core are
forwarded to the frozen legacy engine p6vc-api; core → GAS image manager (signed bridge). Photos shown straight from Drive
links; uploads go through the core (owner chose option A); image processing on the device only.

Where things stand: backend 0.9.72 / FE 0.9.24 are live and proven (suite 112/112 + DATA_PROOF 7/7 after every slice); GAS is the photo bridge only and the bridge is the deploy default (#348). The Node core (p6vc-core) answers ALL 64 operations itself (health too) and forwards nothing to
the frozen legacy engine (p6vc-api). The owner decided (VC-ADR-051) to move the whole backend to native async Node:
N1a, N1b, N2, N3, N4a, N4 PR 1, W1, G1, R11 complete → rest of N4 (remove p6vc-api from Cloud Run and the deploy chain, move the shared rules the core imports from backend/gas/src into the core — done 0.9.75: backend/core/src/lib) — that removal needs the owner's confirmation first. Each DEV item = small PRs → green CI →
deploy → proof → evidence in DECISION_LOG → ROADMAP + issue updated.

Hard rules (owner): every merge and every deploy needs the owner's OK for that round (owner prompt 2026-11-28 — stricter
than VC-ADR-052's one-time DEV approval, and wins); never merge with red CI; never claim PASS without independent evidence (live suite through the core + DATA_PROOF fresher than the suite,
Firestore read-back); synthetic DEV data only; never read, print or commit secrets (SA key, pepper, tokens, passwords — env
var NAMES only); never create a new version of / lose secret p6vc-auth-pepper; permanent deletes need a dry run + the
owner's confirmation; deploy order: Firestore indexes before the backend; there is no Cloudflare Worker any more (W1); do not type passwords into the hosted web app (the owner checks screens); PDPA must not
block development (legal at go-live). Windows/Git Bash: write code with the Write/Edit tools (heredocs and python strings
break backslashes); stop local dev servers before `npm run check` in backend/gas (fixed-port test).
```

## 2. Document precedence

1. Code on `main` + the owner's explicit decisions (in chat; recorded in [DECISION_LOG.md](DECISION_LOG.md)).
2. Generated, CI-checked facts: [DATA_ACCESS_MAP](generated/DATA_ACCESS_MAP.md), [CHANGE_CHECKLIST](generated/CHANGE_CHECKLIST.md), `contracts/`, `schema/database.schema.json`, `.mt-studio/project.yaml`.
3. [CURRENT_DELIVERY_STATUS.md](CURRENT_DELIVERY_STATUS.md) (now) → [ROADMAP.md](ROADMAP.md) (order, status) → [NODE_CORE_FINISH_PLAN.md](NODE_CORE_FINISH_PLAN.md) (how).
4. Dated evidence / older plans (`*_20261121.md`, `HANDOFF_FIRESTORE_*`, `PROJECT_MANAGEMENT_PLAN_*` …): true only for their date. Sheets-era and GAS-runtime-era statements are superseded.

If two sources disagree, the higher one wins; fix the lower one in the same PR or say so to the owner.

## 3. How the code is laid out

```mermaid
flowchart LR
  WEB[frontend/ Vue 3 + Vite<br/>GitHub Pages] --> CORE
  API[p6vc-api<br/>backend/cloudrun + backend/core/src/lib<br/>deleted 2026-11-28]
  CORE[p6vc-core<br/>backend/core<br/>native async Node] -. forwards ops it has not taken over .-> API
  CORE --> FS[(Firestore)]
  API --> FS
  CORE --> GAS[GAS web app<br/>photo bridge]
  API --> GAS
  GAS --> DR[(Drive photos)]
  JOBS[Cloud Run Jobs<br/>backend/core/src/job.mjs] --> FS
  JOBS --> GAS
```

| Path | What |
|---|---|
| `backend/core/src/facade/operations.mjs` | which ops the core answers: `FLOWS` (shared generator flows) + `USE_CASES` (native async) — an op in both refuses to start |
| `backend/core/src/use-cases/` | native async use cases (N1a+): `vehicle-list.mjs`, `settings.mjs`, `print-state.mjs` (QR print-state rule on the core store) |
| `backend/core/src/adapters/` | Firestore gRPC store + transactions, photo bridge client, node:crypto hasher, runtime monitor |
| `backend/core/tests/` | core tests; `support/core-harness.mjs` = the legacy acceptance harness with the core in front; `generated/` = async copies of legacy tests (do not edit) |
| `backend/core/scripts/gen-core-acceptance.mjs` | writes `tests/generated/` (list `FILES`); `--check` runs inside `npm test` (CI) |
| `backend/core/src/lib/` | the shared rules (moved from `backend/gas/src` in N4, 0.9.75): `domain/policies`, `application/flows`, pure rules exported from `application/use-cases/*`, DTO validator, router checks, store rules; also the sources of the GAS full / bridge builds |
| `backend/gas/tests/` | ~900 legacy tests = the behaviour specification |
| `scripts/gen-system-maps.mjs` | the generated maps + ratchet (`--check` in CI) |
| `scripts/p6vc-deploy-backend.sh` | the deploy chain (refuses without `P6VC_OWNER_OK=MERGE_AND_DEPLOY`) |

Owner clarification 2026-11-28: use LSP to map code; the target backend is native async Node in `p6vc-core`, with Firestore for data and the GAS API for Google Drive photos, **without Cloudflare Worker**. The web app calls the core directly (`VITE_CORE_API_URL`); the Worker was deleted from Cloudflare on 2026-11-28 (W1).

## 4. How to move an operation to the core (the N1a pattern)

1. Read the legacy use case and its tests; split its rules into **pure exported functions** in the legacy module (legacy tests must pass unchanged) — no copied rules.
2. Write the async use case in `backend/core/src/use-cases/` (independent reads in one `readMany` round; writes in one `writeMany` batch or `sequence` transaction). Register it in `USE_CASES`.
3. Add the legacy acceptance test file(s) to `FILES` in `gen-core-acceptance.mjs`, run `node scripts/gen-core-acceptance.mjs`; they now run through the core. A harness call inside a non-test callback is refused — restructure the test, don't hand-edit the copy.
4. Focused core tests (round counts, all-or-nothing, engine = core) in `tests/use-cases-*.test.mjs`. Tests that used a ported op as a "forwarded" example must switch to an op still on the legacy engine.
5. Bump the version in the 3 backend files (`.mt-studio/project.yaml` versioning), note in `expected-live-version.json`, DECISION_LOG entry "BUILT, not deployed", ROADMAP status; `node scripts/gen-system-maps.mjs`.
6. Checks: core `npm test`, legacy `npm run check`, frontend `npx vitest run`, `node scripts/gen-system-maps.mjs --check`, `node scripts/validate-ssot.mjs`, `node scripts/validate-usecase-ssot.mjs`.
7. PR → CI green → ask the owner's OK for this round's merge and deploy → section 5.

## 4b. Try it on this computer first (L1, VC-ADR-056) — no deploy, no cloud

```bash
npm --prefix apps/vehicle-contact/backend/core run dev        # core on http://localhost:8787/api/frontend (stub adapters, in memory)
VITE_CORE_API_URL=http://localhost:8787/api/frontend npm --prefix apps/vehicle-contact/frontend run dev
```
In the Claude desktop app: `preview_start p6vc-core-dev` then `preview_start p6vc-frontend-local` (`.claude/launch.json`, web app on :5175).
The core is the real one (facade, use cases, flows, browser gateway); the adapters are the acceptance harness's: one in-memory
store, fake Drive (keeps uploaded bytes; the Drive thumbnail links fail → the web app falls back to the API, as designed),
fake password hashing, users `sys` / `reg` / `staff` / `owner` / `worker` (password = `SAMPLE_PASSWORD` in
`backend/gas/tests/acceptance-fixture.mjs`, synthetic), 645 reference rows, an open campaign (token printed at start). Operations
not yet on the core are answered by the legacy engine in the same process, as in production. Data is lost on stop.
Smoke test: `backend/core/tests/dev-server.test.mjs` (in `npm test`, CI). The live suite + DATA_PROOF after a deploy stay the PASS gate.

## 5. Deploy and prove (owner's OK for each round)

```bash
git checkout main && git fetch origin main && git merge --ff-only FETCH_HEAD
P6VC_OWNER_OK=MERGE_AND_DEPLOY scripts/p6vc-deploy-backend.sh <short sha> "<desc>" [--indexes]   # run in background, ~15–20 min
# proof (from apps/vehicle-contact/backend/gas; ~2–10 min):
CORE=https://p6vc-core-46858005337.asia-southeast3.run.app
P6VC_API_BASE_URL=$CORE P6VC_GAS_EXEC_URL=$CORE P6VC_ALLOW_FIRESTORE_DEV_PROBE=RUN_SYNTHETIC_FIRESTORE_PROBE \
  node scripts/run-live-api-suite.mjs --require-authenticated --require-data-proof
```
PASS only when: `LIVE_SUITE status PASS 112/112` (126 before the Worker stage was removed in W1), `LIVE_SUITE_TARGET` = the core, DATA_PROOF `startedAt` later than the
AUTHENTICATED_FULL_INVENTORY `finishedAt` (`test-results/p6vc-live-api-suite.json`, `p6vc-firestore-readback-proof.json`),
`/` shows the new version, and the moved ops answer `x-p6vc-answered-by: core`. Then: DECISION_LOG "DEPLOYED, PROVEN" with
the numbers, ROADMAP, a comment on the issue — in a small docs PR (merge needs the owner's OK too).
Everything in one command: `node scripts/p6vc-full-test.mjs --live` (L0–L5, see CURRENT_DELIVERY_STATUS §2; `--offline` = no cloud). From a git worktree set `P6VC_ENV_DIR` to the folder with the gitignored `.env` for the live UI layer.
Security proof (VC-ADR-088): `node scripts/live-security-probe.mjs` in backend/gas — SEC-01..10 must all PASS after any change to the gateway, a public operation or the hosting ([SECURITY_ASSESSMENT_20261204.md](SECURITY_ASSESSMENT_20261204.md)).
Other proofs: dual call `backend/core/scripts/ported-compare-live.mjs`, load `backend/core/scripts/load-test.mjs`
(gates in `.mt-studio/project.yaml`; owner bar: 100 simultaneous logins, 0 errors).
Rollback: remove the op from `USE_CASES` / `FLOWS` and redeploy the core (the legacy engine answers again); Cloud Run
`rollback-vehicle-cloudrun.yml`; GAS `clasp update-deployment <id> -V <previous>`.

## 5b. Admin tools (R11, VC-ADR-057) — first admin / admin password reset, OWNER-run
The AI never sees the password. Workflow **P6 Vehicle Contact admin tools (manual)** (`admin-tools-job.yml`), from the live core image:
1. Owner creates the temporary password as a Secret Manager secret in the Cloud Console (not in a shell history):
   name `p6vc-admin-temp-password`, project `mt-iam-core-2026`, and grants `p6vc-api-runtime@…` the role *Secret Manager Secret Accessor* on it.
   Policy: 16–128 characters, upper + lower + digit + symbol, no leading/trailing space.
2. (A PREVIEW does not need step 1 — it writes nothing and reports `passwordChecked: false`; APPLY always needs the secret.) Run the workflow with `RUN_ADMIN_TOOLS`, mode `RESET_PREVIEW` (or `BOOTSTRAP_PREVIEW` on an empty system), `expected_user_id`
   (the admin's id from Firestore `vc_users`), a new `run_label` (e.g. `reset-20261128`). PREVIEW writes nothing; the job log
   shows `READY_FOR_RESET` + sessions to revoke, or the refusal code.
3. Same inputs with mode `RESET_APPLY` + approval `RESET_ADMIN_ONCE` (bootstrap: `BOOTSTRAP_APPLY` + `BOOTSTRAP_ADMIN_ONCE`).
   The admin must change the password at the next sign-in; all its sessions are revoked; an audit row is written.
4. Owner deletes the secret right after. A failed APPLY leaves `RECOVERY_REQUIRED` for that run label: investigate, then use a new label.

## 6. Next actions

Plan approved 2026-11-28 (VC-ADR-056), in this order — status on [KANBAN_BOARD.md](KANBAN_BOARD.md):
0. **Done 2026-11-28:** R03, T1, L1, W1, R11, G1 (#348 bridge default proven "Pushed 2 files"), **N1b** #312 (0.9.67–0.9.69), **N2** #313 (0.9.70), **N3** #314 (0.9.71), **N4 PR 1** (0.9.72: health on the core, 64/64). Evidence: CURRENT_DELIVERY_STATUS §2, DECISION_LOG VC-ADR-051.
1. **N4 rest #255 (code only): done 0.9.75** — `backend/gas/src` moved into the core as `backend/core/src/lib` (git mv, history kept); the legacy acceptance tests in `backend/gas/tests` stay as the specification and import from there.
2. R10 recovery gate (#303). Photos R04 (#297, dry run first). Go-live R14 / R16 / R17 are owner decisions.

## 7. Working notes (things that bit before)

- Git Bash heredocs eat backslashes: write files with the Write/Edit tools or python (`chr(92)`), not `cat <<EOF` for code.
- A new field in the request envelope (like `botProof`) must be accepted by the Cloud Run gateway (`backend/cloudrun/frontend-gateway.mjs`, ENVELOPE_FIELDS) and DEPLOYED before the web app sends it — otherwise every such request gets HTTP 403 FIELDS_NOT_ALLOWED (incident 2026-12-04, VC-ADR-088).
- The housekeeping APPLY run needs `-f apply_confirmation=APPLY_DRIVE_HOUSEKEEPING` on deploy-vehicle-jobs.yml, else it is skipped.
- Operations for non-experts (what the system does by itself, what to do on a warning): [MAINTENANCE_RUNBOOK.md](MAINTENANCE_RUNBOOK.md) (VC-ADR-089).
- Do not `git stash` while a background test run is going; long commands → background + wait for the notification.
- The local `.env` points `P6VC_GAS_EXEC_URL` at GAS `/exec`: set BOTH target vars to the core for the live suite.
- Generated maps must be regenerated after any change that moves a table access, an operation or a count; a test literal like `x.length, 64` is picked up as an operation count — avoid it.
- Squash merges: `git branch --merged` does not show merged branches; use the PR state (`gh pr list --state all --head <branch>`).
- Stop the local dev servers (`p6vc-core-dev` :8787, `p6vc-frontend-local` :5175) before `npm run check` in backend/gas: a test there listens on a fixed port and fails while they run.
- Kanban: after an issue changes status run `node scripts/gen-kanban.mjs` (draws docs/KANBAN_BOARD.md from the issues; needs `gh`) and commit it in the same docs PR.
- LSP: `jsconfig.json` in backend/core (the shared rules are in `src/lib`), backend/gas (also lists `../core/src`) and frontend. A jsconfig change is picked up by a new session.
- Code maps: `scripts/gen-system-maps.mjs` scans backend/core/src/lib/application + security and backend/core/src (not adapters); a table name held in a constant (`const SETTINGS = 'vc_settings'`) is followed; names built at run time are not.
- `.claude/launch.json` has the frontend preview servers (`p6vc-frontend` :5173, `p6vc-frontend-preview` :5174).

## 8. Safety rules (summary — the owner's rules in section 1 win)

Synthetic DEV data only · secrets never read, printed or committed (names only) · every merge / deploy / clasp push needs the owner's OK for that round (owner prompt 2026-11-28, stricter than VC-ADR-052)
without repeated requests, but permanent deletes and `system.reset.execute` are outside its scope · no PASS without independent evidence · the system reset stays off
outside its test · real-data go-live is blocked until R16 and legal sign-off.
