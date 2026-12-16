# PaySplit assessment video walkthrough

Target 4 minutes 45 seconds (required: 3–5 minutes). Record the actual hosted browser after acceptance checks. Use authorized test accounts, hide identity and banking details, and never expose credentials. No real money moves.

| Time | What to demonstrate |
| --- | --- |
| 0:00–0:25 | Public landing page and salary planner. Explain the salary allocation problem. |
| 0:25–1:00 | Sign in to a test account and show completed onboarding. Explain Supabase Auth, Dojah sandbox identity/liveness and HePaid test wallet provisioning. State that real provider transfer execution remains held. |
| 1:00–1:45 | Set expected salary and payday. Show a savings wallet, a test beneficiary and active rules: 20% savings and fixed ₦50,000 beneficiary. |
| 1:45–2:15 | Authorized admin: inspect the test customer, show expected salary and credit ₦250,000 using the existing wallet funding interface. Identify it explicitly as simulated funding. |
| 2:15–3:05 | Return to the customer dashboard, refresh, review and confirm Run Now. Expect ₦50,000 simulated savings, ₦50,000 simulated beneficiary allocation, ₦150,000 remainder, assuming no other active rules. |
| 3:05–3:40 | Show Transactions, references, balances and a PDF/CSV statement. Explain that the existing UI reads the isolated simulation ledger. |
| 3:40–4:05 | Explain the daily scheduled run, Lagos payday and duplicate prevention. Show automated evidence if the hosted scheduler has not been observed. |
| 4:05–4:45 | Show GitHub, successful CI, README architecture diagram and tool choices. Explain the outstanding HePaid console, fees, signed webhooks and settlement acceptance. |

## Before recording

- Verify the deployed revision is ready and the public URL opens.
- Complete the authenticated walkthrough with dedicated test accounts. Confirm the exact totals and exports; do not claim success if a step fails.
- Keep actual financial execution held, and check for unintended provider-ledger changes.
- Record with no credentials, full ID numbers, selfies, or personal bank details on screen.
- Upload the 3–5-minute recording to a reviewer-accessible location; test its sharing link from a signed-out browser. Add it to the README and reviewer notes.

This file is a recording plan, not a completed video or submission receipt. See [project status](PROJECT_STATUS.md), [architecture decisions](ARCHITECTURE_DECISIONS.md), [simulation contract](SIMULATION.md), and [production readiness](PRODUCTION_READINESS.md).
