# Assessment release — 15 December 2026

All previously CI-passing UI and bug-fix workstreams through #122 are included. The application uses the native PaySplit profile, Nigerian BVN/NIN consent and camera flow at /api/kyc; production-hosted assessment use requires explicit PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT=true plus the distinct isolated project, PAYSPLIT_SANDBOX_STAGE=onboarding, required flags, test-only Dojah credentials and pinned HePaid product and organization. Do not set these on the existing shared database. All hosted financial execution and legacy hosted verification callbacks are held even if stage flags are missing. Real provider acceptance is not established; no simulated identity approvals. Existing sessions preserved.

## Demonstration
1. Public salary calculator (no sign-in or money movement).
2. Sign up, confirm email, profile and in-app verification availability (configured sandbox only).
3. Create savings destinations, configure salary/payday and draft or active rules where account permissions allow; show the calculated estimates.
4. Review existing recorded transaction history, analytics CSV and journal receipts where present; no actual transfer or fake settlement.
5. Admin inspection for authorized test administrator; show reporting and held execution.

## Release boundaries
CI proves synthetic browser and database workflows, not actual provider verification. Hosted Vercel build availability, isolated credentials and real test provider acceptance remain external dependencies. Do not call this a live-money launch. See #105, #117, #119–122 and combined release CI. No paid resources authorized.

## Production database cutover
Vercel does not permit sensitive environment variable renaming. For the explicit isolated production assessment mode, server APIs select the production-only `PAYSPLIT_SANDBOX_SERVER_KEY_PENDING` secret directly, never fall back to the old secret, and refuse a mismatched target. The original credential remains available for rollback only (and legacy preview). Run `npm run sandbox:config-check && node scripts/check-assessment-connection.mjs && npm run build` for the reviewed production cutover. The connection gate reads no user rows and makes no financial submissions. Do not remove the original database or migrate users without separate review.

## Simulation addition (PR #129)

The simulator adds test-only admin credits, review/confirm immediate splitting, daily Lagos-date scheduling, internal savings and simulated beneficiary allocations, separate history and PDF/CSV statements. Its SQL was installed on the existing assessment database, not a new project. See [current status](PROJECT_STATUS.md), [simulation operation](SIMULATION.md), [architecture and trade-offs](ARCHITECTURE_DECISIONS.md), [production readiness](PRODUCTION_READINESS.md) and [recording script](DEMO_SCRIPT.md). Do not describe simulated funds as provider settlement. Browser CI passed synthetic acceptance; the final hosted authenticated test and video are separate deliverables.
