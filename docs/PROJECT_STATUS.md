# PaySplit project overview and release status
15 December 2026 — assessment, Nigeria, NGN. Production URL means the hosted assessment origin, not live-money authorization.

## Product

PaySplit helps salaried customers distribute income across savings and external beneficiaries using saved fixed or percentage rules, priorities and a scheduled payday. It supports account setup, identity verification, dedicated salary-wallet provisioning, financial planning, reporting and a restricted admin console.

## Verified progress

- Release update, 16 December 2026: PR #132 merged at `82b68a651516ba9a4962f396db91345bacbcc4dd`; [push CI 49670575250](https://github.com/Vict1111-code/paysplit/actions/runs/49670575250) and [PR CI 49669990015](https://github.com/Vict1111-code/paysplit/actions/runs/49669990015) succeeded. Vercel reports the master production deployment READY. PR #131 unified the simulation and provider-backed interface; PR #132 completed the admin transaction directory and expected salary visibility. These are code/build observations, not independent authenticated hosted acceptance. Verify the relevant database migration and hosted workflow before recording.

- Public URL: https://paysplit-weld.vercel.app — admin: https://paysplit-weld.vercel.app/admin.
- Repository: master is the release source. Existing assessment Supabase project is retained; the original shared database is not used by the production assessment.
- Authentication: the operator reported passing all eight registration/email/sign-in/recovery/redirect acceptance steps; database and Auth logs supported successful registration, confirmation and sign-in. SMTP settings were not independently inspected.
- Native KYC and HePaid test provisioning: aggregate assessment database evidence after migration showed four registered accounts, one authorized administrator and three completed salary-wallet onboarding records. BVN sandbox evidence was observed; independent NIN and broad device acceptance are still required.
- Customer planning: saved salary/payday, savings destinations, beneficiaries, split rules and reporting are implemented and fixture tested. Bank lookup/production provider behavior is a separate acceptance requirement.
- Simulation: PR [#129](https://github.com/Vict1111-code/paysplit/pull/129) merged after [CI run 49660897733](https://github.com/Vict1111-code/paysplit/actions/runs/49660897733) passed checks/build, database, final wallet schema and browser acceptance. Simulation schema version 20261215221513 was applied to the existing assessment database. Aggregate verification showed zero simulation credits/runs/allocations at installation, zero provider journal/funding/payout records, denied direct client writes and allowed service-only RPCs.
- Simulation browser CI: synthetic admin credit, test balance, manual split, simulated beneficiary result, CSV and PDF downloads. SQL tests cover unauthorized funding, owner isolation, replay, stale confirmation, scheduled batch, conservation and no writes to either provider journal.
- Vercel activation: production-only simulation flag was created and source merged at `6ac4493628b7662d242164fba706b4d9bec698f9`. Verify the deployed commit and authenticated browser walkthrough before final submission; no hosted user interaction is claimed by the CI evidence alone.

## Current constraints and why

| Blocker | Consequence |
| --- | --- |
| Invitation-only HePaid console | Cannot independently inspect provider fee settings, configure signed callbacks or confirm contractual settlement behavior. |
| Unconfirmed provider fees and reversals | Cannot reliably reserve, settle or release real money against an authoritative statement. |
| Financial hold on hosted builds | Intentional safety boundary; real provider funding, payout, recovery and automatic execution are not enabled. |
| Simulation scope | Successful test allocations and insufficient-rule skips are implemented. Pending/failed/reversed beneficiary lifecycle events and test email notifications are not yet implemented; simulation is not a bank transaction. |
| Scheduling | Daily bounded cron, 50 candidate credits per invocation. No precise midnight execution, unbounded workload handling or live-money SLA. |
| Acceptance | Automated fixtures are not real-provider settlement. Final authenticated browser walkthrough, real-device KYC and production security/compliance review are still required. |

## Next steps

First demonstrate the simulation: admin credits a test customer, verify simulated balance, execute reviewed manual split and scheduled test, verify savings/beneficiary totals and statements. Capture a redacted recording and submit the assessment, explicitly stating limitations. Then obtain provider console access and signed webhook credentials, confirm fees/settlement, implement independent reconciliation and controlled failure/reversal handling, complete provider acceptance and legal/compliance gates in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).