# Phase 3H.10.7a — HePaid sandbox acceptance runbook

Status: **NOT EXECUTED**. Previous evidence in WALLET_SALARY_MIGRATION.md describes a standalone 10,000-kobo Test wallet credit, not acceptance of this integrated branch. No sandbox or production configuration was changed by this PR.

## Gate A: environment and read-only evidence

- Use a dedicated disposable Supabase project and HePaid Test product, authorized synthetic identities and a fresh unlinked NGN wallet. Never reuse a customer/live wallet or expose secret values. Verify the deployment commit and environment isolation.
- Apply reviewed versioned migrations only to the dedicated test project after separate approval; staged SQL must first be converted to reviewed migrations and installed in the same dependency order as isolated CI, including final submission privilege fence. Verify RLS, grants, mode fences and no legacy history.
- Keep all feature flags false while establishing the baseline. Supply the sandbox key, pinned product and organization UUIDs, dedicated wallet owner and wallet UUID through local secret environment; do not place actual values in Git or issue comments.
- From the trusted local checkout on Node 24, explicitly opt in to `PAYSPLIT_SANDBOX_READONLY_PREFLIGHT=true` then run `npm run sandbox:preflight`. This CLI permits GET only to the pinned Test API host. It verifies product mode/secret key identity, active unlinked wallet ownership, stable zero available/in-transit balances and empty statement. It emits only check names and sanitized status. Nonempty or changing wallets are held. This is not local ledger verification or a live acceptance result.
- Verify actual administrator Auth session, customer mode and empty ledger separately. Confirm provider wallet funding fees and transfer fee policy through the provider; no external beneficiary transfer until documented fees and reversal policy are verified.

## Gate B: separately approved bounded financial execution

- Record operator, authorized disposable environment, test budget and exact maximum amount (propose 10,000 kobo only; not authorized by this document), expected fee and balance, and stop criteria. Obtain explicit approval before activating any flag or sending a provider credit.
- Configure an isolated deployment with the reviewed release fence, pinned Test identity and the minimum required flags. Keep automatic savings worker and beneficiary dispatch disabled during the first funding trial.
- Review one customer, configure one 25% internal savings rule and prepare exactly one immutable funding request. Record redacted request identity and amount. Before submission verify no other financial operations are in progress.
- Submit once through the administrator UI only; record status and provider reference securely. If ambiguous, stop writes, recover the original reference and statement; never blindly replay or reset the claim.
- Compare provider receipt, matching statement movement, inbox, global movement identity, unique posted credit, balanced journal and exact local balance. Independently recover the same reference again using GET only; verify unchanged posting count and balance. Do not intentionally issue a duplicate provider POST without separately approved provider idempotency testing.
- After verified credit, independently authorize internal savings allocation and compare expected 2,500 kobo savings and 7,500 kobo remaining salary if gross and net both equal 10,000 kobo and no fees. Verify one split run, no beneficiary payout. Record actual amounts instead of asserting expected amounts if they differ; hold any unexplained mismatch.
- Restore disabled flags and retain redacted evidence. Do not delete financial records. Record any unresolved payment; disable further writes pending resolution.

## Evidence register (all pending)

| Gate | Evidence required |
| --- | --- |
| Test credentials and product | Sanitized preflight pass, approved environment |
| Wallet baseline | Empty statement, zero balance and empty local ledger |
| Authentication | Real authorized session; unauthorized rejection |
| Funding | One approved credit, immutable reference and matching receipt |
| Recovery | Matching movement, one posted credit and duplicate read-only recovery |
| Savings | One monthly split, exact ledger totals, no external payout |
| Fees | Written provider confirmation of wallet funding/transfer fees and reversals |
| Release | Security review, throughput capacity, operational rollback/hold plan |

No actual payment or feature activation is part of this PR. The preflight tests are synthetic and do not prove live connectivity. Do not represent this runbook as a successful provider acceptance.
