# PaySplit project overview and release status
16 December 2026 — assessment submission snapshot, Nigeria, NGN. Production URL means the hosted assessment origin, not live-money authorization.

## Product

PaySplit helps salaried customers distribute income across savings and external beneficiaries using saved fixed or percentage rules, priorities and a scheduled payday. It supports account setup, identity verification, dedicated salary-wallet provisioning, financial planning, reporting and a restricted admin console.

## Verified progress

- Public URL: https://paysplit-weld.vercel.app — admin: https://paysplit-weld.vercel.app/admin.
- Repository: master is the release source. Existing assessment Supabase project is retained; the original shared database is not used by the production assessment.
- Authentication: the operator reported passing all eight registration/email/sign-in/recovery/redirect acceptance steps; database and Auth logs supported successful registration, confirmation and sign-in. SMTP settings were not independently inspected.
- Native KYC and HePaid test provisioning: aggregate assessment database evidence after migration showed four registered accounts, one authorized administrator and three completed salary-wallet onboarding records. BVN sandbox evidence was observed; independent NIN and broad device acceptance are still required.
- Customer planning: saved salary/payday, savings destinations, beneficiaries, split rules and reporting are implemented and fixture tested. Bank lookup/production provider behavior is a separate acceptance requirement.
- Simulation: PR [#129](https://github.com/Vict1111-code/paysplit/pull/129) merged after [CI run 49660897733](https://github.com/Vict1111-code/paysplit/actions/runs/49660897733) passed checks/build, database, final wallet schema and browser acceptance. Simulation schema version 20261215221513 was applied to the existing assessment database. Aggregate verification showed zero simulation credits/runs/allocations at installation, zero provider journal/funding/payout records, denied direct client writes and allowed service-only RPCs.
- Simulation browser CI: synthetic admin credit, test balance, manual split, simulated beneficiary result, CSV and PDF downloads. SQL tests cover unauthorized funding, owner isolation, replay, stale confirmation, scheduled batch, conservation and no writes to either provider journal.
- Unified interface: PR #131 merged after browser regression; PR #132 added expected salary visibility and global admin transaction reporting. The production alias is READY at application commit `82b68a651516ba9a4962f396db91345bacbcc4dd`; master CI [49670575250](https://github.com/Vict1111-code/paysplit/actions/runs/49670575250) passed all four required jobs (optional configuration job skipped). Both customer and admin routes returned HTTP 200 through the Vercel connector; independent signed-out access verification remains outstanding. The submission branch matched master at the application snapshot.
- Latest aggregate assessment database check: six registered accounts, one administrator, five completed wallet onboardings, three simulated deposits and three completed manual runs with ten recorded allocations. Provider journal, provider funding and payout-reservation counts were all zero. This confirms persistence, not the exact browser interaction or scheduler trigger. No personal records are published.

- Demo recording: [4:27 captioned MP4](https://drive.google.com/file/d/1C68X8Py_ab7CyUBx3RMMf5by9K522Hie/view?usp=drivesdk) uploaded to Google Drive on 16 December 2026. Sampled footage shows actual customer/admin interfaces, simulated funding, manual allocation and a PDF statement. Anyone-with-the-link viewer permission is verified through Drive metadata; independent signed-out playback remains unverified; no provider settlement or hosted scheduler execution is established by the recording.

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

First complete the authenticated hosted walkthrough: verify the existing dashboard, admin credit, manual split, destination totals and statements. Explain the scheduled logic with CI evidence unless an actual hosted invocation is observed. Review the uploaded recording for sensitive information, test signed-out playback and submit the assessment, explicitly stating limitations. Then obtain provider console access and signed webhook credentials, confirm fees/settlement, implement independent reconciliation and controlled failure/reversal handling, complete provider acceptance and legal/compliance gates in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).

![Current assessment architecture](visuals/system-architecture.svg)

The assessment brief requires real sandbox payments rather than mocked payment execution. HePaid sandbox wallet provisioning is integrated but end-to-end provider funding and settlement acceptance are incomplete. The simulation is a transparent fallback, not full satisfaction of that requirement. The demo video is recorded and uploaded; public viewer permission is verified; signed-out playback and actual submission remain outstanding.
