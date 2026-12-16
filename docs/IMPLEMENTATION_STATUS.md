# PaySplit implementation status

Last inspected: 2026-12-16 16:46 Africa/Lagos
Repository: https://github.com/Vict1111-code/paysplit
Integration branch: `feature/salary-preview`
Observed branch HEAD: `c13093b15f59dc050ffc8f0743696dbfa4a3ab5b`

## Verified repository state

- PR #18 (staged wallet account registry) is **merged** at `f39505495a26f91b19ff3553fdecf8299ad9214a`.
- CI run [49338501602](https://github.com/Vict1111-code/paysplit/actions/runs/49338501602) completed successfully for candidate `71a396b4add6a354e0440100364878127e3caa7b`. The `checks` and isolated `database` jobs passed; configuration was skipped. The database job applied the candidate registry only to disposable CI and passed wallet registry regression tests. This is implementation/fixture evidence, not provider or cutover acceptance.
- PR #18 preserves the original onboarding `account_id`; candidate registry SQL remains outside versioned production migrations. No active-account switch is provided.
- Current integration branch HEAD remains `c13093b15f59dc050ffc8f0743696dbfa4a3ab5b`; no branch mutation was made in this inspection.
- Open UI follow-ups observed: PR #119 contrast, #120 wallet activity/destination detail, #121 analytics layout. Each has no submitted review. Their commit combined status reports only a Vercel check failure linking to the build-rate-limit upgrade page; do not merge on that evidence.
- PR #105 and #117 are draft release/UI candidates with explicit HOLD gates. Their descriptions require hosted preview verification, real sandbox provider acceptance and visual review. Keep originals and candidates unmerged until exact-head checks and review are complete.

## Infrastructure snapshot

- Vercel production deployment is READY at commit `dae95c69f1869d546947a428390104cc5ed671fb` (master). This does not prove the integration branch is deployed or authenticated acceptance passed.
- Supabase `paysplit-sandbox` (`hyekuuldnucqubcbekgb`) is ACTIVE_HEALTHY. Its schema inspection showed owner RLS enabled on the inspected public tables and existing profile/onboarding records. Candidate wallet accounting tables are present; do not infer provider reconciliation from schema presence or row counts.
- No database writes, migrations, provider calls, financial submissions or balance changes were performed in this run.
- Required connector skills were queried; none are installed/available in this workspace.

## Roadmap state and next gates

1. **Wallet registry staging — implementation passed:** PR #18 and isolated CI 49338501602. Still blocked from activation by independent provider history checks, linked-status/zero-balance checks, unresolved legacy failed/pending movement reconciliation, and a reviewed rollback/cutover plan.
2. **Admin wallet-credit funding — next implementation gate:** issue #19. Inspect any existing candidate branch/PR first. Keep immutable request creation, single claimant, provider authoritative receipt persistence and unique provider payment identity isolated in CI. No provider POST, active route or automated retry.
3. **External deposit ingestion/recovery:** issues #21, #33, #35, #37, #39. Require authenticated transaction lookup and statement evidence; movement IDs are not payment IDs. Preserve distinct direct-credit and bank-deposit sources.
4. **Payout accounting/recovery:** issues #23, #25, #27, #31, #41, #43, #45. Require authoritative fee rules, gross/net separation, reservations, global movement deduplication, statement-backed debit/return/reversal and fail-closed reconciliation.
5. **Salary splits/manual execution:** issues #29 and related acceptance; retain deterministic plans and one execution per credit. Keep external dispatch disabled pending all prior gates.
6. **Receipts/statements/notifications, admin/customer acceptance, security, visual parity and submission:** use PRD FR-01–33 and docs/RELEASE_REVIEW.md evidence matrix. Fixture-only evidence must be labeled as such.

## Exact next actions

1. Search all open PRs/branches for an existing implementation of issue #19; do not create a duplicate.
2. Fetch the exact candidate diff, head SHA, reviews and workflow runs. Run/re-run isolated checks only if needed.
3. Review immutable request schema and transaction boundaries for replay, concurrent claims, ambiguous provider outcomes and privilege boundaries. Keep provider submission unreachable in deployed routes.
4. Continue with the next dependency-ready CI-only task; do not activate a customer accounting mode, change legacy account routing, or migrate customer data.
5. Before any sandbox deployment, require exact-head code review, clean CI, migration compatibility against an isolated database, and independently verified preview settings. No production promotion in this stage.

## Safety and release decision

**HOLD — no financial cutover or provider execution.** Use only synthetic fixtures and HePaid/Dojah test environments. Do not use real identity data, create provider financial movements, fabricate confirmations, enable unsafe retries, change balances, or switch existing accounts. A provider action or account migration requires its separately verified gates and explicit authorization. Keep existing legacy accounts, historical failures and customer records intact.

Test counts are not asserted here because the workflow job summaries did not expose numeric test totals.

## Issue #19 candidate branch inspection (16 December, 16:46)

- Existing branch `feat/wallet-admin-submission` points to `f93fe49f9fdf65604c95d73c6c73a00c144e64e0`, parent `cc093b0f39d806b6f70a16a2d9e7d7091a98520e`. It is **diverged/stale** against the integration branch (25 commits behind, one commit ahead at inspection); do not merge or open a PR from this tip without rebasing/reconstructing and a fresh review.
- That candidate wires `wallet_submit` into the authenticated admin handler and adds a final staging SQL privilege fence. Its exact-head GitHub workflow run 49388151804 completed successfully; the Vercel commit status is success. CI success alone is not code review or authorization to invoke provider funding.
- No review submissions were recorded for UI PRs #119–121. Their Vercel statuses at inspected heads report build-rate-limit failure; keep open.
- Issue #19 remains open. Do not repeat the candidate's provider submission operation on the deployed environment. First reconcile the stale branch against current source, inspect all changed server/SQL paths, prove the submit adapter remains disabled in deployed configuration, and run full combined isolated regression on a rebased candidate. Keep all provider POSTs out of this run.
- Latest integration status-doc commit: `50d11b33268033b451efcb09d793c957d5e9004b`. No tests were executed by this automation run; the CI evidence above belongs to the historical candidate commit.


## Automation inspection update (16 December 2026, 17:42 Africa/Lagos)

- Fresh GitHub branch read confirms `feature/salary-preview` HEAD is `4931553a3217aec07160152f4f63959699270cce` (documentation-only commit `docs: record wallet funding candidate review gate`). This supersedes the earlier `c13093b` checkpoint recorded above.
- PR #18 remains merged. No application code or database migration was changed in this run.
- Open PR inventory includes #105 (draft isolated release candidate), #117 (draft consolidated UI candidate), and follow-ups #119–121. #105 head `87c4f12c16d893f08f7bf1cc57a60e72e23dbdfd`; #117 head `86557a9c6345cb7f1509761c2d25074830fa51b4`; #119 head `a82e40e1ce4c9a51508bb864b1799f88767f5035`. #117 and #105 have no submitted reviews.
- Fresh CI runs: #105 run 49444797987 passed checks, database, browser and wallet_release_candidate; configuration skipped. #117 run 49451910381 passed the same four jobs; configuration skipped. #119 run 49452662064 passed the same four jobs; configuration skipped. These are isolated workflow results, not hosted authentication/provider acceptance. PR #117 retains the explicit visual gaps in issue #118 and no submitted review; do not merge yet.
- PR #105 remains a draft, mergeable=false, with its financial routes deliberately held and preview target configuration unresolved. Do not deploy/promote it to the shared customer sandbox.
- Vercel now reports a READY preview deployment for the current integration branch commit `4931553a3217aec07160152f4f63959699270cce` at `https://paysplit-71nf0ztxe-ejeh-victor-s-projects.vercel.app`. Production remains READY on `master` commit `dae95c69f1869d546947a428390104cc5ed671fb`. Deployment READY alone is not runtime acceptance.
- Issue #19 candidate branch `feat/wallet-admin-submission` remains diverged from the current integration branch: 1 commit ahead, 26 behind; merge base `cc093b0f39d806b6f70a16a2d9e7d7091a98520e`. The changed-file set spans admin route, wallet funding services, staging SQL and tests. It has no open PR and must be reconstructed/rebased and reviewed against current files; do not merge the stale tip or duplicate its old CI result.
- Supabase project listing was unavailable because the connector rejected the linked-account selector. No Supabase write or SQL was attempted. Previously recorded sandbox health remains historical evidence, not a fresh health check.
- No review submissions, merges, code changes, migrations, database writes, provider calls or test executions were performed in this inspection. CI jobs listed above are existing completed runs; numeric test totals were not available from job summaries.

### Exact next actions

1. Re-read issue #19 and inspect the full `feat/wallet-admin-submission` commit diff against its merge base, then map each changed hunk to current `feature/salary-preview` files.
2. Reconstruct the candidate on a fresh branch from current HEAD, retaining only changes still required by issue #19. Keep the provider submission path unreachable from customer routes and preserve single-claim, immutable request, authoritative receipt uniqueness and fail-closed ambiguous outcome semantics.
3. Run isolated unit, HTTP authorization, SQL privilege, concurrency and migration tests; inspect exact-head CI and request independent review. Do not merge until the new PR head has passing CI and review.
4. Keep issue #21 external credit ingestion blocked from salary allocation until signed/source-bound ingestion and authoritative statement recovery are proven. Do not enable provider retries or any financial dispatch.
5. Independently open the current READY preview for non-financial smoke checks only after confirming the deployed environment is the intended preview; no hosted KYC or provider write is authorized by this inspection.
