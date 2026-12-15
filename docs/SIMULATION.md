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

The shared simulation planner and unit test cases exist on this branch. Persistent ledger, authenticated endpoints, scheduling, UI, statements and end-to-end verification are outstanding. Do not describe the simulator as operational until those stages pass.
