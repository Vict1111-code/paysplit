# PaySplit product requirements

[README](../README.md) · [Implementation roadmap](IMPLEMENTATION_ROADMAP.md)

**Scope** — Web assessment, Nigeria first, NGN, sandbox only. This engineering summary follows product requirements v1.2, the full-stack role brief, the project scope and the supplied design references. Requirement IDs preserve traceability. The [roadmap](IMPLEMENTATION_ROADMAP.md) tracks delivery separately.

## Product outcome

A salaried customer can decide once how to distribute income, then verify exactly what happened on payday. An authorized administrator can demonstrate the same flow with a test deposit and inspect the result. The system must account for every kobo even when a provider is slow or an event arrives twice.

A customer verifies their email, sets up their profile, completes identity checks and receives dedicated salary account details. They create wallets and beneficiaries, configure rules and review the expected result. When a salary credit becomes available, PaySplit executes eligible rules and presents the outcome, remaining funds and transaction records.

## Scope boundaries

- Deliver a responsive web app and a separate admin experience. Use the desktop landing page, modal authentication, dashboard and admin designs as the web reference. Use mobile onboarding screens to guide narrow layouts.
- Fund splits only from confirmed salary in the dedicated account. Exclude linked-card funding, external wallet top-ups, direct wallet withdrawals and automatic sweeping of the remainder.
- Limit the first release to monthly salary use. Exclude arbitrary schedules, sender filters, minimum-credit triggers, credit products and unsupported cross-border transfers.
- Use real sandbox integrations with synthetic data. The assessment excludes live money and real identity documents. The international verification path depends on approved regions and provider support.

## Functional acceptance criteria

All items are required except the provider-dependent FR-11. Each criterion describes observable product behavior.

### Account and verification

| ID | Acceptance criterion |
| --- | --- |
| FR-01 | Collect first and last names, email and matching passwords. Display password rules, validate input and handle duplicates safely. Require email confirmation and support resend, sign-in, recovery and sign-out. |
| FR-02 | After email confirmation, offer the dashboard or continued onboarding. Show outstanding steps and resume from saved progress. |
| FR-03 | Capture and validate country and phone number. Use the country to select a supported verification path. |
| FR-04 | In Nigeria accept either BVN or NIN and require liveness. Handle cancellation, provider errors and retries. Route other supported markets to their configured checks. |
| FR-05 | Display current verification status and an appropriate next step. Preserve status across sessions and process provider updates safely. |
| FR-06 | Allow preparatory setup while unverified. Enforce eligibility, permissions and limits on the server before any restricted movement, including manual and automatic splits. |
| FR-07 | Provision a dedicated collection account for an eligible customer. Show copyable account details and recover from delayed provisioning without creating duplicates. |
| FR-08 | Save and edit the expected monthly payday. For a missing calendar day use the month’s last day. The estimate supports reminders and forecasts only. |

### Destinations and rules

| ID | Acceptance criterion |
| --- | --- |
| FR-09 | Create and manage named wallets with optional savings targets. Show balance and progress. Protect balances and linked rules during edits or removal. |
| FR-10 | Show each wallet’s activity, available balance, target and linked rule with a path to edit it. |
| FR-11 | Where supported, review and confirm a wallet return to the salary account. Enforce available balance and record both sides. Hide or explain unavailable transfers. |
| FR-12 | Add and manage bank beneficiaries. Resolve account details before confirmation, prevent duplicate destinations and protect linked rules. |
| FR-13 | Show beneficiary details, transfer history, totals and the linked rule with an edit action. |
| FR-14 | Select one owned wallet or beneficiary per rule. Redirect an existing destination to its current rule. Enforce uniqueness on the server. |
| FR-15 | Choose a positive fixed amount or percentage and priority 1–10. Validate amounts and show execution order. |
| FR-16 | Review the destination, amount or rate, priority, estimated allocation and remainder before activation. Reject invalid or overallocated configurations against known income. |
| FR-17 | List, edit, pause, resume and remove rules. Preserve historical instructions for completed runs. |

### Execution and records

| ID | Acceptance criterion |
| --- | --- |
| FR-18 | Start automatically on confirmed available salary. Run Now requires a review and confirmation, rechecks eligibility and uses only unallocated eligible funds. Record the trigger and prevent overlapping executions. |
| FR-19 | Apply the calculation policy below. Record requested and available amounts for each shortfall and continue with lower priorities. |
| FR-20 | Show upcoming estimates and past runs. Each run exposes its source, trigger, rule outcomes, amounts, references and remaining salary. |
| FR-21 | Distinguish received salary, allocations, available remainder and wallet balances. Show onboarding, next expected payday, recent activity and meaningful empty states. |
| FR-22 | Search and filter transaction history by date, type and status. Export statements in CSV and PDF for the selected period. |
| FR-23 | Open a transaction to inspect its reference, timestamp, amount, destination and status. Download a receipt reflecting the actual outcome. |
| FR-24 | Manage notification preferences. Provide in-app and email notices for key events including completed splits and transfer failures. Avoid duplicate notices on retries. |
| FR-25 | Manage profile, security, salary account details, expected payday and notification settings. Protect sensitive changes. |
| FR-26 | Enforce ownership and role checks on every protected operation. Validate inputs, mask sensitive fields and exclude credentials and raw identity data from logs. |
| FR-27 | Record each posted movement in a balanced double-entry journal. Derive or reconcile account balances against postings. Preserve a traceable reversal history. |
| FR-28 | Deduplicate provider events and operations, reserve pending funds, reconcile uncertain results before retry and prevent duplicate payouts. |

### Administration

| ID | Acceptance criterion |
| --- | --- |
| FR-29 | Provide restricted admin sign-in, secure recovery and session controls. Deny customer access and audit sensitive activity. |
| FR-30 | Show platform counts and confirmed salary totals. Search customers and inspect verification and account eligibility. |
| FR-31 | Inspect a customer’s salary transactions, wallets, beneficiaries, rules and execution outcomes with appropriate masking. |
| FR-32 | Allow a sandbox salary deposit only for a verified customer with a provisioned account. Validate the amount, confirm the action and trace the administrator, provider reference and resulting split. |
| FR-33 | Let administrators manage their own profile and security settings and sign out. |

## Calculation and settlement policy

1. Identify a confirmed salary credit and its pay cycle. Validate the source account, customer eligibility and available funds. An expected date alone never authorizes a transfer.
2. Snapshot active rules. Sort by ascending priority, then earlier creation time. The current preview rejects ties. Align it with this policy before release and confirm the tie rule with the product owner.
3. Use integer kobo. For a percentage, multiply the original confirmed salary by the rate in basis points and divide by 10,000, rounding down. Keep residual kobo in the salary account.
4. Compare each request with spendable funds after posted and reserved amounts. Skip an unaffordable rule in full and continue. A zero-kobo result produces no transfer.
5. Reserve funds before external submission. Use a stable reference per allocation. A timeout remains pending until reconciliation establishes the outcome. Release a reservation only on a confirmed failure or settlement adjustment.
6. Show **Pending** while any outcome is uncertain. Otherwise report **Successful** when all applicable allocations succeed, **Partially completed** for mixed success and failure or skips, and **Failed** when nothing succeeds and execution cannot complete. Distinguish a run with no active rules from a failed payout.

### Acceptance examples

| Scenario | Expected result |
| --- | --- |
| ₦600,000 with 10%, ₦100,000, ₦50,000 and ₦200,000 | ₦410,000 allocated and ₦190,000 left |
| ₦100 with ₦50, ₦60 and 30% | Allocate ₦50, skip ₦60, allocate ₦30 and retain ₦20 |
| ₦0.03 with two 50% rules | Each receives one kobo and one kobo remains |
| Manual confirmation races a repeated salary event | Only one allocation of the same funds can commit |
| Provider times out after accepting a payout | Keep the amount reserved, query its reference and avoid resubmission until resolved |

## Release evidence

Test keyboard access, focus restoration, readable errors, responsive layouts and WCAG 2.2 AA contrast. Cover loading, empty, blocked, pending, failed and retry states. Trace each test deposit from provider event through journal, execution, payout and receipt.

Track onboarding completion, verification success, account provisioning, first active rule, split completion, transfer failure and pending age. For each metric document its denominator, owner and reporting window before launch. Set targets after baseline measurements. Require zero duplicate payouts and zero unbalanced journal entries in release tests.

## Decisions to confirm

Confirm which provider event proves salary availability, how salary credits are identified, what defines a pay cycle, and how fees and limits affect spendable funds. Confirm supported identity checks, wallet returns, statement fields and export periods. Keep unsupported functions unavailable until verified.
