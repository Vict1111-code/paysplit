# PaySplit implementation roadmap

[README](../README.md) · [Product requirements](PRD.md)

## Latest checkpoint

See [project status](PROJECT_STATUS.md) for current evidence, [simulation](SIMULATION.md) for assessment execution, and [production readiness](PRODUCTION_READINESS.md) for the remaining operational and regulatory gates. The original plan below is retained as development history; its earlier status claims are superseded by the latest checkpoint.

## Starting point

The [salary preview](https://github.com/Vict1111-code/paysplit/tree/feature/salary-preview) contains a Vite and React interface and a pure TypeScript allocation function. Twenty-two tests cover allocation, priority ties, phone normalization and password validation. Type checking and production builds passed with account features disabled and with placeholder public configuration. Profile and onboarding migrations are applied. Payday planning and dashboard setup are implemented. The Dojah and HePaid adapters require live sandbox verification. SQL owner-isolation tests passed and the REST API denied anonymous access. A configured build passed. Email delivery, code verification, recovery and browser session persistence remain open. The [hosted sandbox](https://paysplit-weld.vercel.app) serves the web interface. The payment API requires the server configuration listed in the [release review](RELEASE_REVIEW.md).

The assessment allows five to seven days. The sequence below is a target, with completion measured by the exit checks. If provider access slips, document the blocked paths and demonstrate verified flows. Do not count a simulated UI response as a provider integration.

## Financial management checkpoint

Wallets, targets, account resolution code, split-rule review and journal posting constraints are on the working branch. Database tests verified owner isolation, linked-wallet protection, rejection of duplicate references, salary overdrafts and unauthorized postings. A fixture-backed browser test covered wallet creation through rule activation, pause and resume. Live bank lookup and full authenticated browser integration remain unverified. The payment handler now processes signed test events, reserves pending allocations and reconciles by reference. Database tests cover replays, reversals, manual review, failed settlement and reservation protection. PDF and CSV statement downloads and PDF receipts passed synthetic browser checks. Provider delivery, deployed cron, email and admin-initiated pay-ins still require end-to-end verification.

## Admin checkpoint

The [admin console](ADMIN.md) covers restricted access, customer search, masked destination inspection, signed-credit history, sandbox funding requests, settings and audit logs. SQL role and session tests passed. Browser checks used synthetic data. The project still needs a designated operator and a controlled provider test to verify incoming salary delivery.

## Delivery sequence

| Target | Requirements | Work | Exit check |
| --- | --- | --- | --- |
| Day 1 | FR-01–03, FR-26 | Install dependencies, commit the lockfile, add CI for tests and build, create migrations, establish session and ownership checks, implement landing page and email onboarding. Start sandbox capability checks immediately. | A clean checkout builds. A synthetic user verifies email, signs in, recovers access and resumes onboarding. A second user cannot read the first user’s data. |
| Day 2 | FR-04–08 | Implement regional verification, liveness, status processing, account provisioning and payday estimates. | An unverified user cannot send funds. A verified user receives one sandbox account even after repeated callbacks. Test February and month-end dates. |
| Day 3 | FR-09–17 | Build wallets, beneficiary resolution, rule review and lifecycle controls. Add destination uniqueness, priorities 1–10 and earlier-created-first ordering. | Verify tied priorities, paused rules, duplicate destinations, invalid rates and reconfiguration. Confirm FR-11 support or document the provider limitation. |
| Day 4 | FR-18–20, FR-26–28 | Build signed event ingestion, journal posting, reservations, automatic execution, Run Now review and reconciliation. | Replay a deposit and race manual confirmation against it. Show one economic effect, balanced postings, no overspend and no duplicate transfer after timeout. |
| Day 5 | FR-20–25 | Wire dashboard, salary and wallet balances, history, receipts, CSV/PDF exports, settings and notifications to persisted records. | Compare screens and exports with journal totals. Verify pending and partial results, ownership enforcement and notification deduplication. |
| Day 6 | FR-29–33 | Deliver restricted admin sign-in, user search, detail views, sandbox salary pay-ins, audit records and profile settings. | Deny customer access and ineligible deposits on the API. Follow one admin pay-in through the same confirmation path as a regular salary. |
| Day 7 | All | Run end-to-end, accessibility, failure and deployment checks. Prepare the submission package. | Verify the deployed flow with synthetic data. Publish a checklist of passed, failed and blocked criteria with evidence. |

## Engineering decisions

| Proposed component | Reason and verification |
| --- | --- |
| React, TypeScript and Vite | Keep the customer and admin UI in one web project. Check narrow mobile layouts and desktop modals against the design references. |
| Vercel Functions | Serve a same-origin TypeScript API. Persist work before acknowledging events so no outcome depends on an in-memory timer. Verify free-plan limits and eligibility. |
| Supabase Auth and PostgreSQL | Use verified sessions, database transactions, ownership policies and uniqueness constraints. Test access with two customers and an administrator. |
| Drizzle and versioned SQL migrations | Make schema changes reviewable. Test migrations against a fresh database and verify constraints under concurrent requests. |
| Scheduled reconciliation | Evaluate Supabase Cron for pending work. Confirm availability, retry intervals and limits. Salary confirmation remains the automatic trigger. |
| Payment, verification and email adapters | Evaluate HePaid, Dojah and ZeptoMail against sandbox requirements. Keep provider SDKs outside the allocation and ledger code. Record verified capabilities and any replacement choices. |

## First integration checks

- Verify that the selected payment sandbox supports dedicated accounts, test pay-ins, beneficiary resolution, signed notifications, transfer status lookup and stable transaction references.
- Check the Nigeria BVN or NIN path and liveness with provider-issued test data. Map provider states to pending, in review, approved or rejected. Verify duplicate and out-of-order callbacks.
- Confirm email delivery, authorized sender configuration and authentication redirect URLs for local and deployed environments. Keep credentials server-side.
- Record results with redacted references. If a capability is unavailable, evaluate another free sandbox before building a dependent screen.

## Data and reliability plan

- Link profiles, verification records, salary accounts, wallets and beneficiaries to an owner. Store provider references and minimal status data.
- Keep one rule per destination. Snapshot rule values and ordering for each execution so later edits cannot rewrite history.
- Deduplicate incoming events by provider and event ID. Independently enforce one claim on the underlying salary credit and applicable cycle. Lock funds during reservation and use a stable per-allocation payout reference.
- Commit journal entries and work records atomically. Require equal debit and credit totals per currency. Use compensating entries for reversals and retain the original reference.
- Reconcile pending payouts by reference. Exercise crashes before and after provider submission. Record attempts and alerts for unresolved outcomes.
- Use durable notification records so an email outage cannot change payment status. Exclude credentials and identity payloads from logs, exports and screenshots.

## Release checklist

- [x] Link each FR-01–33 criterion to a passing test or a documented blocker. Record the conditional FR-11 decision.
- [ ] Run unit, database, provider sandbox and browser tests. Include access denial, duplicate events, simultaneous runs, rounding, shortfalls, timeouts and reversals.
- [ ] Review landing, onboarding, dashboard, rules, destinations, history, settings and admin on desktop and mobile. Check keyboard navigation, focus, contrast and error recovery.
- [ ] Verify a clean build, migration, environment configuration, deployment URL and callback delivery. Check that the browser bundle contains no secrets.
- [ ] Document setup, architecture, verified tools and trade-offs in the final README and tool-choice writeup. Record remaining limitations and metric owners.
- [ ] Record a 3–5 minute demo covering onboarding, a rule, an admin test deposit, the resulting split and a receipt. Use synthetic records only.

## Functional closure plan — 14 December 2026
Prioritize the original FR-01–33 workflow over additional infrastructure. Wallet-mode customer account details and plan editing are the first gap being closed; previously the wallet dashboard was read-only and the legacy Finance component used legacy ledger balances.
| Priority | Product gap | Exit evidence |
| --- | --- | --- |
| 1 | FR-07, FR-09–17: wallet account display, destination/rule management | Owner-bound salary coordinates, wallet ledger balances, create/edit/pause/resume; browser and SQL acceptance. |
| 2 | FR-04–07: wallet-native onboarding | Verified Dojah evidence, single durable provisioning operation, safe recovery, no competing legacy account; actual provider test. |
| 3 | FR-18–20: wallet Run Now, split outcome and automatic trigger | Reviewed manual savings-only allocation, first verified eligible credit, exact per-rule run history, monthly idempotency; beneficiary execution held until authoritative fees. |
| 4 | FR-21–25, FR-30–32: full dashboard/admin reporting, receipts and notifications | Compare customer/admin projections with canonical ledger; email and status tests. |
| 5 | FR-01–33: deployed complete workflow and assessment | Real sandbox acceptance, accessibility, design parity and documented provider-dependent exceptions. |
FR-11 remains conditional. No feature is accepted based only on a screenshot or mocked provider response. Existing candidate release/CI gates remain; separate hosted sandbox provisioning is deferred, not a new project scope. Actual provider fees, credentials, runtime isolation and approved test transactions remain release blockers.

### Figma-guided salary setup (FR-08–17)
Four stages from dashboard-2.svg, dashboard-4.svg, dashboard-5.svg and dashboard-6.svg: Income, Wallets, Recipients, Rules. Salary and payday save together using existing owner RLS; destinations and rules reuse existing editors; recipient lookup remains provider-backed. Each step saves independently, explicit activation in the rule editor is preserved, and final confirmation rechecks persisted plan inputs. No bulk activation or financial transaction at completion. Missing provider fee policy remains an execution hold. Figma employer/source label, card funding, wallet-color metadata are not added to the data model; only the dedicated salary account is supported under the original PRD. Browser/CI and visual parity acceptance pending.

Salary setup browser acceptance exercises the real wizard with an in-memory plan port and fixture editors: income persistence, back/next, optional recipient step, no-rule completion denial, saved-rule review, concurrent plan change and mobile overflow. It does not exercise actual Finance editor writes or provider lookup.

### Reviewed wallet Run Now (FR-18–20)
Manual internal savings review selects the earliest current-month posted credit without a split run. Server-only snapshot, revision, provider statement/balance reconciliation, fresh owner lock and exact reviewed plan guard a single internal ledger execution. Automatic and manual share the same payment uniqueness; manual can target additional current-month salary after a prior run. No provider POST, beneficiary fees or prior-month allocation enabled. Recent 25 split runs show immutable planned amounts and recorded outcome states, not bank coordinates. New feature disabled by default; SQL integration and projection tests pending CI. Real provider acceptance and full browser coverage remain open.

Manual split browser acceptance: actual WalletSplitRuns component with local mocked transport covers disabled/no credit/no rules/beneficiary hold, preview/cancel, stale confirmation, exact revision, recorded history, balance refresh and duplicate UI prevention. Actual server/DB verification remains the integrated SQL lifecycle gate.

### Ledger-backed dashboard analytics (FR-21–25)
Reopened Analytics.svg and dashboard.svg. Implement dark welcome, blue metric cards, six-month cohort chart, salary partition ring, exact-value table, current savings target attainment and expected payday. One read-only owner-locked SQL projection; exact kobo strings, posted salary only, net savings/settled transfers/fees attributed to original credit month (including reversals). Success denominator includes all recorded rule instructions; skipped and other outcomes explicit. No data means not available, not 100%. Cohort remainder before reservations is distinct from current spendable balance. No fictional monthly target or live provider balance. Existing savings, beneficiary, history and setup interfaces retained. Wallet mode only; legacy remains unchanged. Analytics export and screenshot/browser acceptance still pending. No hosted schema change.

### Destination directory refinement (FR-09–17)
Match exported wallet card and beneficiary table structure. Existing Finance editors remain authoritative; shared directory adds category and linked-rule filters, name/bank/suffix search, bounded pagination, exact target progress and posted-balance totals, masked bank coordinates, and details/edit/remove actions. Linked rule state is not beneficiary account state. Detail activity preserves kobo strings and shows Lagos dates, settled principal, reservations and posted fees. No withdrawals or direct beneficiary payment actions enabled. Browser fixture uses actual directory with synthetic records and callback assertions; real editor persistence and provider lookup acceptance remain separate.
