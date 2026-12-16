# PaySplit

**Salary planning, automated allocation and transparent financial records.**

PaySplit is a Nigeria-first full-stack fintech assessment MVP. Users configure salary rules, build savings destinations, add beneficiaries, and review how income is allocated each pay cycle.

[Watch demo (4:27)](https://drive.google.com/file/d/1C68X8Py_ab7CyUBx3RMMf5by9K522Hie/view?usp=drivesdk) · [Live assessment](https://paysplit-weld.vercel.app) · [Admin console](https://paysplit-weld.vercel.app/admin) · [Submission guide](docs/SUBMISSION.md) · [CI evidence](https://github.com/Vict1111-code/paysplit/actions/runs/49670575250)

> **Assessment mode — test funds only.** Supabase authentication, Dojah sandbox identity verification and HePaid sandbox salary-wallet provisioning are integrated. The hosted funding and allocation demonstration uses an isolated simulation ledger. Actual provider funding, transfers and settlement remain held. This is not a licensed or live-money service.

## Demo video

[Watch the 4-minute 27-second assessment walkthrough](https://drive.google.com/file/d/1C68X8Py_ab7CyUBx3RMMf5by9K522Hie/view?usp=drivesdk) (MP4, Google Drive). The captioned recording shows the deployed customer and admin interfaces, expected salary and rules, a ₦1,000,000 simulated salary deposit, manual allocation, updated balances, transaction history and a PDF statement. All demonstrated financial movements are simulated. Google Drive metadata confirms anyone-with-the-link viewer access. Independent signed-out playback should be checked before submission.

## How it works

1. Sign up, confirm email and complete the profile.
2. Complete the native BVN/NIN and consented selfie/liveness flow with Dojah; eligible customers receive a HePaid test salary wallet.
3. Configure expected salary, payday, savings wallets, beneficiaries and fixed or percentage split rules.
4. An authorized administrator credits an eligible customer with test funds.
5. The customer reviews **Run Now** or the authenticated daily scheduler processes an eligible deposit on or after payday.
6. The same PaySplit dashboard, Destinations and Transactions pages show the resulting test balances, movements and downloadable receipts/statements.

![PaySplit system architecture showing shared user interface, isolated simulation and held provider ledger](docs/visuals/system-architecture.svg)

[Architecture decisions and alternatives](docs/ARCHITECTURE_DECISIONS.md) · [Simulation workflow](docs/SIMULATION.md) · [Provider and tool choices](docs/TOOL_CHOICES.md)

## Worked example

An illustrative salary of ₦250,000 has two active rules: 20% to savings, then ₦50,000 to a beneficiary. The remainder stays in the salary account. All movements shown in the hosted assessment are simulated; no bank credit occurs.

![Salary allocation example: 250000 naira received, 50000 savings, 50000 beneficiary, 150000 remaining](docs/visuals/salary-example.svg)

| Allocation | Rule | Amount |
| --- | --- | ---: |
| Savings | 20% of original salary | ₦50,000 |
| Beneficiary | Fixed amount | ₦50,000 |
| Salary remainder | Unallocated funds | ₦150,000 |

Money is stored as integer kobo; percentages are integer basis points (100 basis points = 1%). Active rules are evaluated by priority, creation time and destination ID. If a rule exceeds the remaining funds, it is skipped rather than partially paid. A rule below one kobo is skipped. Example: a ₦30,000 credit with these same rules saves ₦6,000, skips the ₦50,000 rule and leaves ₦24,000.

## Features and release boundaries

| Area | Assessment implementation |
| --- | --- |
| Authentication | Supabase email verification, sign-in and password recovery |
| Identity | Native PaySplit camera, face-position guidance, consented capture and Dojah sandbox BVN/NIN/liveness integration |
| Collection account | HePaid sandbox wallet and virtual bank-account provisioning |
| Planning | Expected salary/payday; fixed and percentage rules; savings and beneficiaries |
| Execution | Admin test credits, reviewed immediate splits and daily scheduled simulation |
| Financial views | Original dashboard, analytics, destination balances and transaction details; PDF/CSV exports |
| Administration | Customer directory, expected salary/payday, funding, overview, transactions and audit |
| Safety | Separate ledgers, session-bound administrator RPCs, owner restrictions, integer-kobo conservation and idempotency |
| Not complete | Real sandbox inbound credit and beneficiary settlement; authoritative fees, callback and reversal acceptance; full notification lifecycle |

## Quick start

### Prerequisites
Node.js **24.x**, npm and Git. Internet access is required for dependencies and the pinned face-detector model fetched by the camera asset preparation script.

```bash
git clone https://github.com/Vict1111-code/paysplit.git
cd paysplit
npm ci
npm test
npm run dev
```

Open the printed local URL. The public salary calculator needs no credentials. Vite alone serves the frontend, not the Vercel server API.

| Command | Purpose |
| --- | --- |
| `npm test` | Run Node unit and integration-fixture tests |
| `npm run dev` | Vite development server |
| `npm run build` | TypeScript checks and production build |
| `npm run preview` | Serve the built frontend |
| `npm run sandbox:config-check` | Offline release configuration checks (not provider authentication) |

### Full-stack assessment configuration

Use an explicitly authorized isolated Supabase project, test provider accounts and a Vercel-enabled development or deployment environment. Do not connect to the original shared database or create paid resources without approval.

- Copy [.env.example](.env.example) into an ignored local environment file as needed. Only the Supabase URL and publishable key are browser-facing. Server keys, SMTP credentials and callback/cron secrets belong in trusted server configuration; never commit or print them.
- Configure Supabase Auth for email confirmation and six-digit OTP recovery, with email templates containing the token and authorized redirect origins. See [sandbox configuration](docs/SANDBOX.md).
- Review and apply the eight [versioned baseline migrations](supabase/migrations) in filename order on a **new disposable database only**. Do not reapply them to the hosted assessment. The wallet release is generated from a pinned manifest via `node scripts/build-wallet-release.mjs`; review and install it atomically only on the approved isolated target. [Wallet release guide](docs/WALLET_RELEASE_CANDIDATE.md).
- The assessment adds the SQL in [simulation ledger](supabase/drafts/simulation-ledger.sql), [admin overview](supabase/drafts/simulation-overview.sql), [expected salary](supabase/drafts/admin-expected-salary.sql) and [global transactions](supabase/drafts/simulation-admin-transactions.sql). The hosted database already has these changes; use migration history rather than reapplying them. For a fresh isolated installation, review the dependency order in [CI](.github/workflows/checks.yml).
- For authenticated APIs, use a linked Vercel development environment or approved deployment. Follow [sandbox configuration](docs/SANDBOX.md), [native KYC](docs/CUSTOM_KYC.md) and [admin setup](docs/ADMIN.md). Production-hosted assessment simulation requires the explicit server flag and isolated onboarding fence; local Vite does not enable it.

## Repository map

```text
src/                  React customer and administrator UI
api/                  Vercel HTTP entry points
server/               Authorization, provider adapters and simulation routing
shared/               Allocation, money, projection and reporting contracts
supabase/migrations/  Versioned baseline
supabase/staging/     Pinned wallet release candidate sources
supabase/drafts/      Reviewed additive assessment SQL
supabase/tests/       Disposable PostgreSQL regression suites
tests/                Node and Playwright acceptance tests
docs/                 Architecture, decisions, operation and release evidence
.github/workflows/    CI checks
```

## Validation and deployment

```mermaid
flowchart LR
  A["Feature branch"] --> B["Pull request"]
  B --> C["Unit and TypeScript build"]
  B --> D["Disposable PostgreSQL tests"]
  B --> E["Playwright browser fixtures"]
  C --> F["Reviewed merge"]
  D --> F
  E --> F
  F --> G["Vercel production deployment"]
  G --> H["Verify commit and public routes"]
  H --> I["Authenticated assessment walkthrough"]
```

The application snapshot `82b68a6` passed all four required CI jobs and was verified READY on the production alias through the Vercel connector. Assessor access should be checked in a signed-out browser. Automated browser tests use synthetic HTTP fixtures; database tests verify the transactional behavior separately. Neither alone establishes successful external provider settlement. [Current evidence and limitations](docs/PROJECT_STATUS.md).

## Documentation index

| Document | Purpose |
| --- | --- |
| [Submission guide](docs/SUBMISSION.md) | Deliverables, evidence and final checklist |
| [Project status](docs/PROJECT_STATUS.md) | Verified progress, limitations and next steps |
| [Architecture decisions](docs/ARCHITECTURE_DECISIONS.md) | System diagram, decisions, trade-offs and provider comparison |
| [Tool choices](docs/TOOL_CHOICES.md) | Required assessment write-up |
| [Simulation](docs/SIMULATION.md) | Ledger, execution and unified-interface workflow |
| [Admin guide](docs/ADMIN.md) | Authorized operator and test-credit procedure |
| [Demo script](docs/DEMO_SCRIPT.md) | 3–5 minute recording plan |
| [Product requirements](docs/PRD.md) and [roadmap](docs/IMPLEMENTATION_ROADMAP.md) | Product scope and development history |
| [Production readiness](docs/PRODUCTION_READINESS.md) | Provider, security and regulatory gates |

**Next release:** resolve the HePaid console, signed webhooks, fees and settlement constraints; independently test provider money flows; complete production security, operational and legal review. Disabling the simulator does not enable real transfers.
