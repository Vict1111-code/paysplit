# Sandbox release readiness — 14 December 2026

## Verified evidence
- PR #82 and CI run 49391676379 passed. Merge 759afde includes bounded worker and aggregate monitoring. Prior PG15 and PG17 candidate acceptance and browser checks are isolated/simulated.
- Connected Supabase shared PaySplit project healthy, PostgreSQL 17, eight baseline migrations recorded, no development branches listed (earlier read-only inspection). No separate authorized hosted database identified.
- Vercel project paysplit reports Vite, Node 26.x, deployment protection all_except_custom_domains. Latest observed READY preview was branch feat/wallet-operational-readiness at a960b92, not proof of runtime payment acceptance or latest integration-branch release.
- Vercel metadata (decrypt=false, 36 entries, hidden production count 0): public Supabase URL and publishable key, Supabase secret, HePaid secret, cron secret, Dojah app/widget/secret/webhook and SMTP settings present for production and preview. Development public Supabase entries not listed. Values, validity, actual test-key mode, project mapping and environment equivalence not verified.
- HEPAID_PRODUCT_ID, HEPAID_ORGANIZATION_ID, HEPAID_WEBHOOK_SECRET and all wallet feature flags are absent from listed metadata. Missing flags default disabled in the wallet code. Signed callbacks cannot be verified without an authorized test signing secret; read-only polling is a separate path. Privileged credentials exist in preview; confirm scope and restrict to trusted isolated preview before use. No settings changed. READY builds do not prove security or provider availability.

## Offline preflight
From Node 24, using trusted local environment variables, independently supply PAYSPLIT_EXPECTED_SANDBOX_PROJECT_REF and PAYSPLIT_SHARED_PROJECT_REF. Run npm run sandbox:config-check. It rejects missing/equal project refs, mismatched canonical Supabase URL, wrong credential classes, non-Test HePaid key prefix, missing pinned product/org UUIDs, insufficient cron secret length, enabled/malformed baseline flags and invalid worker batch. It emits only check codes. Legacy JWT role parsing checks format only, not authenticity. Explicit target comparison is not proof of isolation or valid credentials. Optional integration warnings remain blockers for their associated acceptance paths. No network or writes.

## Approval sequence
1. Identify and approve a dedicated Supabase project/branch and isolated Vercel target. Verify preview protection, credential scope, provider product and permitted test budget. Do not use the existing shared database merely because it is healthy.
2. Align Node 24, verify offline configuration and actual Auth/Data API behavior. Review generated migration and atomic CI evidence; separately authorize installation only on the isolated target. Keep wallet flags disabled until schema and mode safety verified.
3. Run GET-only provider preflight on a dedicated empty wallet, verify provider fee and reversal policy. Confirm local registry/ledger and real admin identity independently.
4. Obtain explicit approval for one proposed 100 NGN sandbox credit and the bounded test scenario in WALLET_SANDBOX_ACCEPTANCE.md. Enable only required flags on isolated target after approval; never blind retry.
5. Recover original receipt and statement, verify one posting and expected savings/salary balances, verify signed callback and replay separately. Capture redacted evidence; stop on mismatch.
6. Complete real Auth, Dojah, SMTP, browser/accessibility, security review, load and operator alert response. Keep beneficiary transfer held until fees confirmed; no production activation.

## Status
Formal Phase 3H.10: 6/8 accepted; actual provider acceptance and full operational readiness outstanding. The application code/isolated checks are advanced, but not a production-ready financial system. No hosted changes, provider requests or payment transactions executed in this review.
