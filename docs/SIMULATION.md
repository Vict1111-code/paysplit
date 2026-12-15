# Assessment simulation contract

This mode is test-only. Existing HePaid integration, authentication and KYC remain unchanged. Do not create a new Supabase project or enable real financial submissions.

## Acceptance requirements

- Admin credits a selected eligible customer with a positive integer-kobo amount, using a unique request ID and current authorized session.
- Customer sees a separately labelled simulated salary balance, savings balances, transaction history and statement exports.
- Customer can review and execute a split immediately; scheduled execution uses Africa/Lagos calendar and clamps payday to the last day of short months.
- Both triggers claim the same eligible credit atomically. A completed credit cannot be split twice. Additional credits must have distinct references; unused remainder is not a new salary credit.
- Reuse shared allocation rules and their priority ordering; preserve integer-kobo conservation.
- Savings and beneficiary postings are simulated only; never call the provider or post to the real journal. Show simulated status explicitly, including in exports.
- Persist split results and individual skipped allocations. Record administrator actor, request reference and time. Never trust browser-supplied ownership, rules or execution status.
- Scope all customer reads to authenticated owner. Only current authorized administrators can fund; scheduled runner requires independent server authorization.
- Test manual/scheduled races, retries, cross-account denial, invalid amounts, month boundaries, insufficient funds, ledger conservation and absence of provider calls.
- Keep real financial execution disabled on every hosted deployment.

## Implementation status

The candidate implements a separate credit/run/allocation ledger, service-only session-bound RPCs, isolated production flag, admin funding, customer review/confirm, test balances and history, and CSV/PDF exports. The existing daily authenticated Vercel cron runs only the simulation batch when enabled; the actual financial hold remains unchanged. PostgreSQL computes the atomic posting plan using the same integer-kobo priority and rounding policy as the TypeScript preview, with regression fixtures for parity. No real provider calls are made. PR #129 passed CI run 49660897733, and the exact additive SQL in supabase/drafts/simulation-ledger.sql was installed as Supabase migration 20261215221513 on the existing assessment database. Production-only flag PAYSPLIT_ASSESSMENT_SIMULATION=true was configured. Hosted acceptance and deployment verification are tracked in PROJECT_STATUS.md. A completed credit is split once; subsequent deposits are separate credits. Automatic processing is daily, not at midnight, and catches overdue deposits. Simulated beneficiary postings assume zero fees and successful transfers; insufficient rules are skipped. Pending/failure/reversal lifecycle simulation is not implemented in this candidate. PDF and CSV exports explicitly distinguish test balances from bank settlement. The CSV contains the latest 200 credits and allocations and explicitly marks each row as simulated.


## Assessment operation

Sign in to /admin, open Manage users, inspect an eligible wallet customer, and find Simulated salary funding. Enter a test amount and review/confirm the credit. The customer signs in, refreshes the Assessment simulation panel on Dashboard or Transactions, expands the deposit, reviews Run Split Now, and confirms. Saved active rules and payday are authoritative. The history, totals and exports are separate from provider reporting. Existing provider-backed balances can remain zero.

Disable PAYSPLIT_ASSESSMENT_SIMULATION and redeploy to hide the mode without deleting records. Never copy its amounts into provider tables. The existing cron route uses the simulation-only batch while enabled.

## Unified interface

The application selects the assessment simulation data source on the server for wallet-mode customers. Dashboard, Transactions, Destination, Analytics and Run Now use their existing components and API contracts. The administrator uses the existing wallet funding form and customer inspection. A small assessment notice, simulated references/statuses and labelled exports distinguish test records. Turning the simulation flag off and redeploying restores provider-backed read models without deleting simulation records; it does not authorize real financial execution. The isolated test ledger is never copied to the provider journal. Complete projections currently require at most 200 credits, and statements at most 500 postings; exceeding a limit fails closed rather than displaying incomplete totals.

The existing admin Wallet financial overview and Pay-ins report use a separate admin-session-authorized simulation aggregate RPC when the flag is enabled; provider recovery monitoring is hidden in this mode. The simulator remains test-only.

The administrator's global Transactions page and recent activity on Overview now use the same existing financial table with a bounded, read-only admin-authorized simulation transaction projection (latest 100 entries). Pay-ins uses the unified wallet overview rather than the legacy provider requests while assessment mode is enabled. This follow-up requires its own migration, CI and deployment verification.
