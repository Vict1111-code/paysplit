# Functional acceptance matrix — 15 December 2026
**Historical matrix:** retained as development evidence. For the current deployed assessment status, including native KYC, unified simulation and PRs #129–132, see [project status](PROJECT_STATUS.md) and [submission](SUBMISSION.md). The current hosted assessment permits isolated sandbox onboarding but holds actual financial execution.

Scope: docs/PRD.md FR-01–33, Nigeria-first sandbox. Evidence refers to repository implementations and previous CI, not live provider acceptance. "Candidate" is not a release approval. All real identity and money flows remain off until explicit sandbox approval.
| ID | Code-level evidence | Remaining acceptance |
|---|---|---|
| FR-01 | Account auth, email OTP and recovery | Actual email/resend/recovery and invalid/duplicate registration |
| FR-02 | Dashboard and persisted onboarding | Reload/resume authenticated browser and Figma |
| FR-03 | Nigerian profile validation | Confirm supported market scope; international path not enabled |
| FR-04 | Native KYC / hosted fallback, local fixture | Real sandbox BVN/NIN/liveness and anti-spoof review |
| FR-05 | KYC status and recovery | Actual provider callback, retries and reload |
| FR-06 | Owner RLS and accounting fences | Live unverified-user denial and preparatory editing |
| FR-07 | Durable wallet provisioning and safe account projection | Sandbox provider account creation/recovery |
| FR-08 | Payday calculation and settings | Browser save/reload; month-end check |
| FR-09 | Destination directory, savings progress | Actual create/edit/remove with balances and linked rules |
| FR-10 | Wallet activity and linked-rule views | Authenticated visual and workflow checks |
| FR-11 | Conditional, withdrawals unavailable | Provider support not confirmed; remain unavailable |
| FR-12 | Beneficiary resolve and owner-bound editor | Real sandbox resolution and duplicate rejection |
| FR-13 | Beneficiary projection and history | Actual settlement and reversal, edit workflow |
| FR-14 | Unique destination rule and database constraint | Browser redirect and concurrent insert |
| FR-15 | Integer fixed/percentage and priority | Live editor and priority checks |
| FR-16 | Reviewed plan and estimate validation | Browser stale revision and over-allocation with actual DB |
| FR-17 | Rule editor and immutable run snapshots | Pause/resume/remove history browser |
| FR-18 | Reconciled manual and automatic savings | Real confirmed salary trigger; external beneficiary plans held pending fees |
| FR-19 | Integer planner and skipped-rule logic | Verify recorded available amount per wallet-mode shortfall; do not claim full parity |
| FR-20 | Run history and salary preview | Complete source/trigger/reference and remaining fields against PRD |
| FR-21 | Shared dashboard candidate PR #92 and analytics | Actual authenticated render against Figma; zero/unverified states |
| FR-22 | Wallet directory and statement export | Pending/failed history/status filter and selected-period exports live |
| FR-23 | Posted movement detail and receipt | Receipt semantics for failed/pending payouts and destination detail |
| FR-24 | Transactional notices, owner inbox and optional email preference | SMTP delivery and mixed split final summary |
| FR-25 | Profile, salary, security, account details | Browser full settings and recovery |
| FR-26 | RLS, masked projections, session checks and audits | Final threat-model review, hosted configuration and cross-owner tests |
| FR-27 | Balanced journal, precise summaries, reversal tests | Real sandbox statement reconciliation |
| FR-28 | Stable references, reserves and reconciliation | Provider ambiguity, duplicate events and payout fees in isolated sandbox |
| FR-29 | Admin membership/session checks and audited RPCs | Actual admin login/recovery and customer denial |
| FR-30 | Admin directory and wallet overview candidate PR #96 | CI of latest report, global legacy server-side paging, visual acceptance |
| FR-31 | Mode-aware customer details PR #95 | Integrated wallet detail browser and masked output |
| FR-32 | Reviewed sandbox funding, synthetic lifecycle | Explicitly approved real sandbox funding and end-to-end trace |
| FR-33 | Admin profile, password recovery, sign-out | Actual browser/OTP acceptance |
## Release gates
1. All active PRs based on the current integration branch; combined build/CI green.
2. Compare actual rendered authenticated desktop and mobile screens to exported designs; do not equate a fixture with visual parity.
3. Dedicated isolated sandbox and approved synthetic identities, test credentials, callback and email configuration; no real personal data.
4. Authoritative HePaid transfer/top-up fee policy and quote capability; external allocation remains held until resolved.
5. Reconciled test deposit -> journal -> savings split -> history -> notification -> administrator inspection, plus negative and replay tests.
6. Final documentation, demonstration and review before main/production merge.
