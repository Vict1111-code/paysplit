# Assessment simulation — operation and accounting

The current hosted assessment has one customer/admin interface, with a separate test ledger selected by the server. Existing identity verification and sandbox wallet provisioning remain genuine provider integrations. Simulation never calls the provider to fund or pay an account.

![Shared interface and separated ledgers](visuals/system-architecture.svg)

## Demonstrate the flow

```mermaid
flowchart TD
  A["Verified customer with sandbox wallet"] --> B["Save expected salary, payday and active rules"]
  B --> C["Admin: review wallet and confirm test credit"]
  C --> D["Unique credit recorded"]
  D --> E{"Execution trigger"}
  E -->|Manual| F["Review plan and confirm revision"]
  E -->|Scheduled| G["Authenticated daily cron checks Lagos date"]
  F --> H["Atomic owner lock and claim"]
  G --> H
  H --> I{"Eligible and not already run?"}
  I -->|No| J["No duplicate posting"]
  I -->|Yes| K["Calculate integer-kobo allocations"]
  K --> L["Persist run and allocations"]
  L --> M["Same dashboard, destinations and transactions"]
  M --> N["Simulated PDF/CSV statements"]
```

1. Sign in to [/admin](https://paysplit-weld.vercel.app/admin) as an authorized operator. Open **Manage users** and inspect a verified wallet customer. Expected salary and payday appear in the directory and customer details.
2. Under **Wallet salary funding**, click **Review wallet account**. Enter a positive test salary amount, click **Review amount**, then **Confirm simulated credit** once. Retain the request ID if the outcome is uncertain.
3. Sign in to the customer application. Refresh the existing dashboard; there is no separate simulation dashboard. Confirm the available balance increased by the test credit.
4. Save payday and active rules under **Split Rules**. Create test savings and beneficiary destinations as needed. Never use live bank details in the demonstration.
5. Open the dashboard's **Manage split runs** action, choose **Run Now · review**, inspect allocations and confirm **Confirm Run Now**. Alternatively, leave the credit pending for an eligible daily scheduled run.
6. Confirm the salary remainder, savings wallets, beneficiary movements and the original Transactions table. Download a simulated receipt/statement. The admin Overview, Pay-ins and Transactions pages show the same test accounting mode.

## Allocation example

![Synthetic salary split](visuals/salary-example.svg)

A fictional ₦250,000 deposit is allocated ₦50,000 to savings (20%) and ₦50,000 to a beneficiary (fixed), leaving ₦150,000. If only ₦30,000 arrives, the first rule saves ₦6,000; the second is skipped because it cannot be fully funded. The remainder is ₦24,000. Simulation assumes zero provider fees and successful posting for affordable allocations, not actual bank settlement.

## Persistence and access

```mermaid
erDiagram
  SIMULATION_CREDITS ||--o| SIMULATION_RUNS : "one execution per credit"
  SIMULATION_RUNS ||--o{ SIMULATION_ALLOCATIONS : contains
  SIMULATION_CREDITS {
    uuid id PK
    uuid user_id
    uuid actor_id
    bigint amount_kobo
    timestamptz credited_at
    text cycle
  }
  SIMULATION_RUNS {
    uuid credit_id PK
    uuid user_id
    text trigger_kind
    bigint remaining_kobo
  }
  SIMULATION_ALLOCATIONS {
    uuid credit_id PK
    uuid destination_id PK
    text destination_name
    bigint requested_kobo
    bigint amount_kobo
    text status
  }
```

- Funding requires a current admin session, eligible wallet customer, positive integer-kobo amount and unique request reference. A repeated identical request returns the original outcome; conflicting ownership or amount is rejected.
- Manual review is revision-bound. Manual and scheduled runs claim the same credit under an owner transaction lock; a completed credit cannot execute twice. Different credits are distinct inputs. A remaining salary balance is not a new deposit.
- Rules are ordered by priority, creation time and destination ID. Percentages use original credit amount; unaffordable or sub-kobo rules are skipped. Amounts are conserved.
- The daily cron requests 06:00 UTC / 07:00 WAT, processes at most 50 eligible credits per invocation and clamps the saved payday to the final day of short months. Overdue credits can be picked up on later invocations. It is not an exact-time guarantee.
- No ordinary customer or anonymous role can read the global test ledger directly or execute admin RPCs. The server checks session identity and membership. Admin actions are audited. Provider journal writes remain disabled.

## Operational limits and switching

Complete customer projections currently require no more than 200 credits and 500 destinations. History presents the latest 100 movements and statements are bounded at 500 movements; excessive/incomplete projections fail closed. Global admin Transactions shows the latest 100 posted movements. Pending/failed/reversed beneficiary lifecycle simulation and complete email notifications are outstanding. The hosted daily scheduler has database acceptance evidence but needs independently observed hosted execution.

The production-only `PAYSPLIT_ASSESSMENT_SIMULATION=true` flag is accepted only in the explicitly isolated assessment environment. Disabling it and redeploying restores provider-backed reads, without deleting test records. It does **not** authorize provider financial submission. Never transfer synthetic amounts into the provider journal.

## Verification

PR [#129](https://github.com/Vict1111-code/paysplit/pull/129) added the simulation ledger, [#131](https://github.com/Vict1111-code/paysplit/pull/131) unified the UI and admin overview, and [#132](https://github.com/Vict1111-code/paysplit/pull/132) added expected salary and global admin transactions. All additive migrations were installed on the existing assessment database. [Master CI 49670575250](https://github.com/Vict1111-code/paysplit/actions/runs/49670575250) passed build/unit, browser, database and wallet-release jobs. The browser evidence is fixture-based; the final hosted operator walkthrough is separate. See [current evidence](PROJECT_STATUS.md).
