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
