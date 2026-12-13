# PaySplit

React and TypeScript salary planner for the Nigerian sandbox assessment. This branch implements an interactive preview of the allocation rules in FR-18 and FR-19. It does not collect credentials, persist data or execute payments.

## Local development

Use Node.js 24 and npm. Run `npm install`, then `npm run dev`. No provider keys are needed for this preview. Run `npm test` for the allocation tests and `npm run build` for type checking and the Vite production build. Vercel uses the repository root and the dist output directory.

## Allocation policy

Use integer kobo and basis points. Each active rule has a unique priority. Apply percentages to the original salary and round down to the nearest kobo. Skip unaffordable amounts in full, continue in priority order and leave any residue in the salary account. The example salary of ₦600,000 leaves ₦190,000. The planner assumes all planned allocations succeed.

## Remaining assessment work

- FR-01–08: Supabase Auth, onboarding, identity and liveness checks, dedicated collection accounts and salary dates.
- FR-09–17: Persistent wallets, beneficiaries, rule validation, review and activation.
- FR-18–20 and FR-26–28: Server-side eligibility, authenticated sandbox events, deduplication, double-entry ledger, manual execution, reconciliation and history.
- FR-21–25: Dashboard, transaction details, receipts, notifications and settings.
- FR-29–33: Admin access controls, user inspection and sandbox salary pay-ins.
- Verify accessible responsive layouts against the design, run integration tests, deploy and prepare the demo and tool-choice writeup.

Keep credentials in server-only environment variables. Never include provider secrets in VITE_ variables or repository files.
