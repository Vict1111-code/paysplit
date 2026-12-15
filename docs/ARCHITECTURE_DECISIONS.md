# PaySplit architecture decisions and provider trade-offs
Updated 15 December 2026 — assessment release. This record distinguishes decisions, evidence, and remaining work. It does not certify a production financial service.

## System context

```mermaid
flowchart TD
  U[Customer browser] --> W[React / TypeScript / Vite]
  A[Admin browser] --> W
  W --> AUTH[Supabase Auth: verified email and sessions]
  W --> API[Vercel Node 24 APIs]
  API --> DB[(Isolated Supabase PostgreSQL)]
  API --> KYC[Dojah sandbox: BVN/NIN and liveness]
  API --> HP[HePaid sandbox: wallet provisioning and bank lookup]
  CRON[Authenticated daily cron] --> API
  DB --> SIM[Simulation credits, runs, allocations]
  DB --> REAL[Provider journal and reconciled financial records]
  API -. financial hold .-> HP
  W --> EXP[Local CSV/PDF statements]
```

The dashed edge is intentionally held for funding and transfer execution. The KYC and test account provisioning routes are separate, authorized onboarding operations. The simulator has no payment-provider dependency or provider-write path.

## Architectural decisions

| ADR | Decision and rationale | Alternative and trade-off | Evidence / consequence |
| --- | --- | --- | --- |
| 01 | One repository for customer UI, admin UI, shared TypeScript domain code, Vercel functions, SQL and CI. Optimizes delivery and review for a small team. | Independent services permit separate scaling but introduce network, deployment and consistency overhead. | Shared contracts and tests; split services only after measured need. |
| 02 | React, TypeScript, Vite and responsive CSS implement the supplied Figma direction. | Next.js or a separate native app would add framework or distribution complexity. | Static frontend plus same-origin APIs; Vite alone is not an API runtime. |
| 03 | Node 24 on Vercel handles authenticated HTTP and provider adapters. | Long-running Go/Node workers or container hosting provide more scheduling and lifecycle control but add operational work. | Serverless time limits require bounded batches and durable state; use a dedicated queue/worker before live volume. |
| 04 | Supabase Auth with email confirmation and OTP recovery; admin membership comes from a private database table, not editable user metadata. | Custom authentication would require implementing password, verification and session security. | Server verifies bearer; privileged RPCs recheck current membership/session. MFA and operational controls are production gates. |
| 05 | PostgreSQL transactions, explicit grants, RLS and immutable accounting records. | Browser-managed balances or document-store counters are easier to demo but weaker for reconciliation. | Integer kobo, basis points, transaction locks, unique references and owner isolation. |
| 06 | Native PaySplit KYC UI with on-device face guidance and consented capture; Dojah performs actual test identity/liveness checks. | Hosted widget reduces capture implementation but interrupts the user journey and limits design control. | Custom flow matches onboarding UX; face position is not identity verification. No simulated identity approvals. Validate real-device accuracy, privacy and provider production requirements. |
| 07 | HePaid test salary wallet and bank accounts; provider-backed execution remains held pending verified fee, reversal, webhook and settlement contracts. | Building payment infrastructure or combining multiple providers increases licensing and reconciliation burden. | Verified sandbox provisioning; not evidence that incoming credits and beneficiary payouts are ready for live use. |
| 08 | Separate simulation accounting in the same isolated assessment database; explicit server flag and strict environment fence. | Faking provider webhooks or updating the real balance would contaminate the provider journal; a new database would duplicate accounts and cost. | Admin credits immutable test requests, customer or scheduler posts allocations once, no HePaid call. Test balances and exports are visibly separate. |
| 09 | Percentage of original salary, priority then creation time then ID, integer-kobo rounding down, skip unaffordable rules. | Floating-point balances or proportional partial payouts are ambiguous. | Shared TypeScript planner and equivalent transactional PostgreSQL policy; fixture parity is required. SQL is authoritative for persistent runs, not the browser. |
| 10 | Date-based simulator uses the Lagos calendar and month-end clamping; immediate execution reviews the same eligible deposit. | Instant execution on every credit mirrors legacy behavior but does not demonstrate the requested payday schedule. | One run per credit, manual or scheduled, review revision and atomic lock. Daily Vercel invocation at 06:00 UTC (07:00 WAT); not an exact-midnight SLA. The original provider-confirmed credit workflow is preserved. |
| 11 | Statement generation in-browser with pdfmake and quoted CSV. | External reporting service adds data exposure and cost. | Separate test statement title and status; CSV formula prefixes neutralized. |
| 12 | Git feature branches, PR reviews, CI with synthetic browser and database acceptance, then Vercel deployment. | Direct production changes are faster but risk exposing incomplete functionality. | Additive database migration before activating the server flag; check exact release SHA and preserve rollback. No paid resource changes without approval. |

## Provider evaluation

The assessment explored Dojah and Prembly for identity, Paystack and Flutterwave test capabilities for payments, and HePaid for the wallet-oriented flow. The comparison is project-specific; it is not a universal feature or pricing ranking.

| Provider | Evaluation / selection | Trade-off and unresolved evidence |
| --- | --- | --- |
| Dojah | Selected for Nigerian BVN/NIN and selfie/liveness test integration. Native API is used in the current flow. | Sandbox test evidence does not prove live coverage or accuracy; verify authorized data use, contract, SLA, retention, device testing and production approval. |
| Prembly | Account/API access was explored; not the active identity adapter. | Would require separate mapping, acceptance and commercial verification. No comparative reliability or price conclusion is asserted. |
| HePaid | Selected for the wallet model, associated virtual bank accounts, test product/organization, bank lookup and intended transfer/reconciliation APIs. | Console invitation access is unavailable; signed webhook key, fee and reversal behavior, full inbound/outbound settlement acceptance and operational limits remain unresolved. |
| Paystack | Test account and keys explored; not wired as the active wallet engine. | A different collection/transfer model requires validating dedicated-account eligibility, custody, fees, API access and reconciliation. |
| Flutterwave | Test wallet balance and virtual-account creation/read were explored. | Test issuance is not proof of full salary-wallet settlement or payout suitability. Switching would require a new adapter and end-to-end evidence. |

Primary technical references: [Dojah sandbox test data](https://docs.dojah.io/api-reference/get-started/sandbox-test-data), [HePaid API documentation](https://hepaid-docs.tobee.dev/), [Supabase database functions](https://supabase.com/docs/guides/database/functions), [Vercel deployments](https://vercel.com/docs/deployments). No credentials belong in documentation.

## Deployment and release evolution

1. Public salary planner and authentication/profile foundation.
2. Legacy provider test collection, plan rules, ledger, admin and reporting.
3. Candidate wallet architecture with durable claims, statement reconciliation, payout reservations, recovery and accounting-mode fence.
4. Isolated assessment database and native KYC; production URL cut over to isolated schema while original database retained for rollback.
5. Automatic face guidance and capture, authenticated onboarding and wallet provisioning; financial execution remained disabled.
6. Simulation-only funding, dated and immediate splits, history and statements added behind a separate flag; exact schema installed on existing isolated database.
7. Live-money readiness remains a separate regulated release, not a flag flip.

See [current project status](PROJECT_STATUS.md), [simulation contract](SIMULATION.md) and [production readiness](PRODUCTION_READINESS.md).