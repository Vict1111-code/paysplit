# Sandbox deployment checklist

The assessment release targets `master`. Use a separate isolated sandbox for native KYC.

## CI and hosting

- GitHub Actions runs Node 24, npm ci, the unit tests and the production build. A separate job on the application branch checks presence in the GitHub environment named `.env`. It uses only boolean flags and reports missing entries as warnings. It does not deploy or copy secrets.
- The Vercel project is `paysplit`. Configure the server-only values in [.env.example](../.env.example) in the trusted deployment environment. Only the Supabase URL and publishable key should be public. Never make privileged credentials available to untrusted preview branches.
- Supply the Supabase server secret for the same project as the public client. Use a HePaid test secret and, only for callbacks, the signing secret of a **test** endpoint. Set a separate random CRON_SECRET. Configure an authorized sandbox mail sender on TLS port 465 or STARTTLS port 587. Use test identities and addresses you control.
- Deploy with the repository root, Vite and Node 24. Verify that the webhook endpoint is reachable by the provider without an interactive login. A protected preview can block webhooks. Do not disable protection on unrelated deployments.

## Current assessment mode

The deployed assessment uses native Dojah sandbox onboarding and HePaid test wallet provisioning, plus the explicit server-controlled simulation mode. Actual provider credit recovery, submissions and financial callbacks remain held. The cron route processes simulation-only due credits when the assessment flag is valid; it does not reconcile provider payments. See [the current simulation workflow](SIMULATION.md) and [submission evidence](SUBMISSION.md).

## Historical provider integration checks — not authorized on current hosting

These checks describe the future reviewed provider-acceptance path, not the current demonstration. Do not run them against the hosted assessment or enable financial flags to bypass the hold.

1. Without console access, the daily job checks [credits for each dedicated account](https://hepaid-docs.tobee.dev/api-reference/virtual-accounts/list-virtual-account-transactions). For an immediate check, use **Recent activity → Check deposits** on an active customer account or **Pay-ins → Check transfer & deposits** on the admin request. Never resubmit a transfer to refresh its status. Polls and signed callbacks share the same transaction ID and database duplicate protection.
   Optionally configure [HePaid webhooks](https://hepaid-docs.tobee.dev/webhooks) to POST to `/api/payments`. The handler processes virtual_account.credited, transfer.succeeded, transfer.failed and transfer.reversed. Only a correctly signed test event should be accepted. The signature covers the timestamp and raw body with a five-minute tolerance.
2. Use an eligible customer with an active sandbox account. Confirm the provider can fund transfers from its test balance. The sandbox assumes all full dedicated-account credits are salary, with one eligible split per calendar month. The organization absorbs gateway fees. Validate these assumptions before any wider use.
3. Verify the resulting deposit, wallet postings and queued bank payments against the provider. Replay a delivery and verify no duplicate deposit. Confirm a fresh monthly credit received without rules can be split manually exactly once. Test concurrent submissions before release.
4. A transfer reference is ps_ followed by the allocation UUID. A worker claims a queued allocation before sending it. Pending funds are reserved. Later checks use GET by reference only. Investigate unresolved references with the provider, including a crash between the claim and submission. Never blindly reset a pending row to queued.
5. The [cron configuration](../vercel.json) requests one daily reconciliation pass at 06:00 UTC. A GET to /api/payments requires the configured cron bearer token. Each pass checks up to eight transfers per active account and five queued emails. Provider callbacks also perform work. Check for backlogs, unresolved transfers and failed or interrupted mail attempts. Email errors do not undo completed payments.
6. Inspect the customer activity panel and compare the text record with ledger and provider results. Monitor actual email delivery separately. No live money is supported.

The automated tests exercise synthetic events and transactional database fixtures. They do not prove connectivity to HePaid, Dojah, SMTP or the hosted application.

## Isolated native onboarding stage

The offline checker defaults to the disabled baseline. To check a dedicated onboarding-only configuration, run `npm run sandbox:config-check` with `PAYSPLIT_SANDBOX_STAGE=onboarding` in a trusted local environment (Node 24). Supply the distinct expected sandbox and shared project refs, matching client/server credentials, pinned HePaid test product/organization, Dojah sandbox base URL and test credentials. The three required flags are `PAYSPLIT_ACCOUNTING_FENCE`, `PAYSPLIT_WALLET_ONBOARDING`, and `PAYSPLIT_CUSTOM_KYC`. All other wallet flags and simulated biometrics remain false or unset. Financial recovery is independent of provisioning; recovery of an already claimed provisioning operation is still available via the native onboarding endpoint.

This offline check does not authenticate keys, confirm that their project matches, verify provider availability or establish runtime route acceptance. The server now holds financial processing whenever PAYSPLIT_SANDBOX_STAGE is explicitly set, including malformed values. Read-only customer and administrator reporting remain available; cron, signed financial callbacks, manual split/recovery and administrator financial operations are held, with additional legacy service-layer guards. Unset preserves the existing shared deployment behavior. Before a hosted onboarding test, separately verify deployment isolation, runtime financial-route restrictions, test-only provider credentials and authorization to provision a test wallet. Do not enable funding, submission, worker or allocation flags. No financial submissions are authorized by a passing check.

## Public assessment hosting

All Vercel-hosted builds hold financial execution even if the stage variable is absent. The optional `PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT=true` permits native onboarding on a production URL ONLY with every existing isolated onboarding prerequisite, distinct exact database reference and disabled simulated biometrics and financial flags. Do not set this against the shared project. Hosted KYC status and callbacks are held on Vercel; existing records require review. Real provider acceptance is not implied.
