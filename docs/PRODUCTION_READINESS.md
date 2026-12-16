# Roadmap to a fully functional, compliant PaySplit
15 December 2026. Engineering readiness checklist, not legal advice or a certification of compliance.

**Current release: sandbox assessment only.** Do not accept real customer funds, claim that a virtual account is live, or remove the financial hold until the accountable operator, regulated provider and qualified Nigerian legal/compliance advisers approve the operating model.

## Release progression

```mermaid
flowchart TD
  A["Deployed assessment MVP"] --> B["Authorized sandbox console and signed callbacks"]
  B --> C["Verified inbound credit, fees, payouts and reconciliation"]
  C --> D["Failure/reversal tests and notification acceptance"]
  D --> E["Security, operational and legal review"]
  E --> F{"Approved live pilot?"}
  F -->|No| G["Keep financial hold"]
  F -->|Yes| H["Separately authorized staged live release"]
```

Every gate requires evidence and approval. Disabling simulation alone is not permission to move money.

## 1. Provider and operational acceptance

- Obtain authorized HePaid console access; verify the legal entity, licensing/regulated partners, product contract, custody and safeguarding responsibilities, fees and limits, payout destinations, settlement timing, refunds, reversals, dispute SLA, incident contacts and whether bank credits can be received into each issued wallet.
- Obtain a test webhook signing secret through the provider's trusted process; keep it separate from API credentials. Verify raw-body HMAC, timestamp/replay checks, retries, event ordering and exact transaction identity. Polling can provide recovery but must not falsely confirm an unverified credit.
- Establish independently observed end-to-end test cases for inbound credit, duplicate callback, delayed/partial credit, manual and scheduled allocation, savings, payout success/pending/failure/reversal and statement reconciliation. Confirm per-transaction fee calculation and reserves before external submission.
- Keep test and live credentials, accounting records and environments distinct. Never migrate simulated balances to real wallet balances. Build live rollout as a new, reviewed release with a kill switch and rollback plan.

## 2. Financial correctness and production engineering

- Define business semantics for multiple credits in a cycle, late salary, partial salary, insufficient funds, changes to active rules, immediate versus scheduled trigger, fees and reversals. Require explicit reviewed customer authorization and immutable plan/version snapshots.
- Verify every balance against external provider records. Implement double-entry or equivalent balanced journal invariants, atomic idempotency, concurrency tests, reservation release, reconciliation and compensating entries. Never retry uncertain submissions blindly.
- Add durable queue/worker and bounded retry/backoff, dead-letter process, alerting, reconciliation backlog monitoring, rate limits, load tests, backup and restore drills, disaster recovery, deployment approval and rollback rehearsals.
- Add independent penetration testing, dependency and secret scanning, MFA/step-up for sensitive admin actions, least privilege, dual approval where required, audit retention and tamper protection, session revocation, abuse prevention and privacy-preserving observability.
- Review design accessibility (WCAG target), performance, error recovery, mobile/device KYC, data export and deletion rights. Test real provider callbacks separately from mocked CI.

## 3. Nigerian regulatory and privacy gates

Consult the relevant regulators and counsel for the actual product model before live operation. The applicable obligations depend on whether PaySplit is a software service acting through a licensed provider or itself holds funds, issues wallets, initiates payments or performs another regulated activity.

- **CBN authorization and partner model:** Confirm the permitted activities, licensed entity and contractual allocation of responsibilities. Do not infer that a provider API key or sandbox access is a license. Review the [CBN payment service provider categories](https://www.cbn.gov.ng/PaymentsSystem/PSPs.html) and [payments supervision](https://www.cbn.gov.ng/PaymentsSystem/index.html). If controlled live testing is appropriate, investigate the [CBN regulatory sandbox](https://sandbox.cbn.gov.ng/) with the accountable operator.
- **Customer due diligence and AML/CFT:** Determine applicable customer identification, risk tiers, sanctions/PEP screening, ongoing monitoring, suspicious-activity escalation/reporting, record retention and transaction limits with the regulated partner. The [CBN BVN guidance](https://www.cbn.gov.ng/PaymentsSystem/BVN.html) and [CBN publications](https://www.cbn.gov.ng/documents/) are starting points; sandbox BVN/NIN and liveness do not by themselves satisfy the complete obligations.
- **Nigeria Data Protection Act 2023 and NDPC GAID 2025:** Identify controller/processor roles and lawful bases, provide transparent notices, conduct a data protection impact assessment where required (especially identity and biometric processing), minimize collection and retention, establish processor agreements, review cross-border transfers, data-subject rights, incident response and applicable registration/DPO/audit obligations. Use the [NDPC information management portal](https://services.ndpc.gov.ng/) and official NDPC guidance. Obtain a written compliance review.
- **Consumer protection:** Establish clear terms, consent for automatic splitting, transparent fees, accurate balance and settlement disclosures, complaints and dispute resolution, refund/reversal processes and escalation contacts. Assess applicable CBN consumer protection and any other legal requirements with counsel.
- **Security and governance:** Verify third-party security obligations, access control and audit procedures, change management, safeguarding and continuity. Determine whether card data or other regulated data is handled before claiming any PCI DSS or other certification.

## 4. Live go/no-go

A live pilot requires approved legal/partner model, provider contract and successful settlement evidence, completed privacy/security reviews, operational runbooks, incident owner, backups and reconciliation, verified fees and reversals, explicit product acceptance, and a staged live release with authorization. Every gate must have an owner and evidence. No claim of CBN authorization, NDPC registration, production certification, or lawful custody is made by this repository.