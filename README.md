# PaySplit

[Open the sandbox](https://paysplit-weld.vercel.app) · [Release review](docs/RELEASE_REVIEW.md) · [Tool choices](docs/TOOL_CHOICES.md)

PaySplit helps people plan how much of each salary goes to savings and beneficiaries, and how much stays available. Try the browser-based salary planner without signing in. It uses sample amounts and moves no money. The sandbox can check HePaid directly without a webhook signing secret. After verification and account provisioning, choose **Check deposits** under Recent activity. Scheduled checks run daily at 06:00 UTC (07:00 Lagos).

[Product requirements](docs/PRD.md) · [Implementation roadmap](docs/IMPLEMENTATION_ROADMAP.md) · [Preview code](https://github.com/Vict1111-code/paysplit/tree/feature/salary-preview)

## Administration

Open `/admin` on a server-enabled deployment. Follow the [admin guide](docs/ADMIN.md) to authorize a test operator, inspect split results and review sandbox pay-ins. Only confirmed HePaid credits trigger automatic splits.

## Try the preview

The application lives on `feature/salary-preview`. The default branch currently contains project documentation.

Use Node.js 24 and npm. From a new checkout, run

```sh
git clone --branch feature/salary-preview https://github.com/Vict1111-code/paysplit.git
cd paysplit
npm ci
npm test
npm run dev
```

Open the local URL printed by Vite. Change the salary or any of the four rules. Set a rule to zero to disable it. Use **Reset example** to restore the starting values.

| Example on ₦600,000 | Amount |
| --- | ---: |
| Emergency fund at 10% | ₦60,000 |
| Mum | ₦100,000 |
| Brother | ₦50,000 |
| Savings | ₦200,000 |
| **Left in salary account** | **₦190,000** |

Try ₦120,000. The first two rules allocate ₦12,000 and ₦100,000. Both remaining rules are skipped and ₦8,000 stays available.

## Development

| Command | Purpose |
| --- | --- |
| `npm test` | Run the allocation tests with Node’s built-in test runner |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Type-check and build the frontend into `dist/` |
| `npm run preview` | Serve a completed local build |

The preview uses React, TypeScript and Vite. The form lives in `src/main.tsx`, styles in `src/style.css`, calculation logic in `shared/allocate.ts` and tests in `tests/allocate.test.mjs`. Amounts use integer kobo. Rates use basis points, where 100 basis points equals 1%.

The planner accepts priorities 1–10, sorts equal priorities by creation time and uses the ID for identical timestamps. Account screens use Supabase Auth when configured. Owner isolation passed transactional SQL tests. End-to-end email delivery and session flows still need verification. Live KYC and collection accounts, transfer execution, and live admin pay-in verification remain open. See the [roadmap](docs/IMPLEMENTATION_ROADMAP.md) for verification steps and release criteria.

## Enable account screens

1. Select a dedicated PaySplit Supabase project. Apply [the profile migration](supabase/migrations/20261213124902_profiles.sql) once in a fresh project. It creates the Nigeria-only profile table and restricts access by authenticated user ID.
   Apply [the trigger privilege migration](supabase/migrations/20261213125032_restrict_rls_trigger.sql) next. Both migrations are already applied on the PaySplit sandbox.
2. Enable email and password authentication with email confirmation required. Set the email OTP length to six digits. Include `{{ .Token }}` in both the confirmation and password recovery email templates. The UI expects codes and ignores link sessions. Configure the password policy to require at least 12 characters.
3. Copy the two variable names in [the example environment](.env.example) into an ignored local environment file. Use the project URL and public publishable key beginning with `sb_publishable_`. Restart Vite after changing values. Configure the same public variables before building on Vercel.
4. Test sign-up, resend, invalid code, successful verification, profile save, reload, sign-out, sign-in and password recovery with authorized test accounts. Confirm that a second account cannot read or update the first profile. Check that anonymous requests cannot access profiles.

Only the phone and country are stored in the profile table. Names are display metadata in Auth and must never grant permissions. A saved profile does not establish KYC or authorize transfers.

## Customer onboarding

Signed-in users can save their profile, set an expected monthly payday and resume identity verification. The next date follows the Lagos calendar and falls on the final day of shorter months. Wallet balances are derived from posted journal movements. Customer-wide activity and live settlement are pending. The laptop on the public page is an illustration.

1. Apply [the onboarding migration](supabase/migrations/20261213125350_customer_onboarding.sql) after the profile migrations on fresh projects. The PaySplit sandbox already has all three. Run [the onboarding isolation test](supabase/tests/onboarding.sql) in a disposable test database.
2. Use a server-enabled Vercel environment for the authenticated POST handler at `/api/onboarding`. Vite alone serves only the frontend. Configure the server variables listed in [.env.example](.env.example) in the hosting environment. Use the same Supabase project as the client.
3. Publish a [Dojah EasyOnboard flow](https://docs.dojah.io/api-reference/hosted-flows-easyonboard/verification-link) requiring the selected Nigerian ID, selfie matching and liveness. Set its widget ID, sandbox app ID and sandbox secret. Use provider test identities only. The server fetches the result by stored reference and requires successful government and selfie checks. The adapter expects the selected government record to contain the unmasked ID under `bvn` or `nin`, plus `first_name` and `last_name`. Validate this mapping with the configured sandbox. Missing details block provisioning.
4. Configure a [HePaid test secret](https://hepaid-docs.tobee.dev/api-reference/virtual-accounts/create-virtual-account). Completing verification and selecting **Check verification status** requests a sandbox account. Retry via **Request salary account** if provisioning was unavailable. The server reuses the customer-specific idempotency key. It passes the verified ID to HePaid without saving it in the database.
5. Confirm the sandbox account reference, repeat the status request and verify a single account. Check that a different user cannot retrieve the number. No money moves through this endpoint.

Provider integration tests use synthetic fixtures. Live identity checks, provider field mapping, email delivery and salary account issuance require separate end-to-end verification.

## Destinations and rules

Apply [the financial migration](supabase/migrations/20261213130851_financial_foundation.sql) after onboarding on fresh projects. It is already installed on the PaySplit sandbox. Run the [transactional checks](supabase/tests/financial.sql) in a disposable test database.

1. Sign in and complete your profile. Open **Destinations** and create a wallet with an optional savings target. Open **Activity** for its balance and up to 25 posted movements.
2. Under **Split rules**, save your expected monthly salary. Create a fixed or percentage rule for a destination. Review the projected remainder, then activate it or save a draft. Active rules can be paused and resumed. Remove a linked rule before removing a destination. Wallets with financial history are retained.
3. For beneficiaries, configure the server-only Supabase and HePaid test keys in the same environment as the onboarding API. The authenticated [bank lookup endpoint](api/beneficiaries.ts) uses the [HePaid bank directory](https://hepaid-docs.tobee.dev/api-reference/transfers/list-banks) and [name enquiry](https://hepaid-docs.tobee.dev/api-reference/transfers/resolve-bank-account). Check the resolved name before saving. The server repeats the lookup on save. To change bank details, create a new beneficiary.

Amounts use integer kobo or basis points. Each journal row represents one debit and an equal credit under a unique reference. Customers cannot post entries. The journal currently covers salary, wallet and clearing movements. The payment service adds payout reservations, settlement and reversal records.

## Database verification

Run [the access checks](supabase/tests/profile_access.sql) as a single transaction in a disposable Supabase test project after applying the migrations. The script creates two synthetic identities, checks owner upsert, invalid phone handling, cross-user isolation and anonymous denial, then rolls back. It does not send email or exercise the Auth service.

## Payment sandbox

The [salary execution migration](supabase/migrations/20261213134546_salary_execution.sql) follows the financial migration. It is already applied on PaySplit. Run the [payment checks](supabase/tests/payments.sql) in a disposable sandbox. Use the [deployment checklist](docs/SANDBOX.md) for environment settings and provider tests.

The first successful full NGN credit to an active dedicated sandbox account in each Lagos calendar month triggers the active rules. Additional deposits remain in the salary balance. A credit received with no active rules can be reviewed and confirmed using **Run Now** after activation. Rule changes invalidate the previous review. The payday estimate cannot trigger a transfer.

Open **Transactions** to search posted entries, select inclusive Lagos dates, filter movement types and download PDF receipts or PDF and CSV statements. Opening and closing balances include all posted salary movements. Use **My profile** to opt out of split-summary email. Apply the [preferences migration](supabase/migrations/20261213143153_split_email_preferences.sql) after the admin migration on fresh databases.

Open **Recent activity** to refresh results, inspect allocations, read notices and download a text record. The dashboard totals cover the full history. The activity panel displays up to 25 recent credits.

## Deployment and safety

The sandbox uses one Vercel project with Vite at the repository root, build command `npm run build` and output directory `dist`. TypeScript functions will serve the API. Supabase will provide PostgreSQL and authentication. Confirm hosting eligibility and sandbox limits before deploying.

The preview needs no credentials. Keep local secrets in an ignored `.env` and deployment secrets in server-side environment settings. Vite exposes variables prefixed with `VITE_` to the browser. Never put service keys, SMTP credentials or identity data there. Use synthetic test identities and sandbox funds only.
