# PaySplit demo recording plan (4 minutes 40 seconds)

The assessment requires a **3–5 minute** demo. Record the actual hosted browser; do not present generated imagery or fixture screenshots as live application evidence. Use a dedicated authorized test customer/admin and redact credentials, full identity numbers, biometrics, bank details and personal email addresses.

## Storyboard

| Time | Show | Suggested narration |
| --- | --- | --- |
| 0:00–0:25 | Public landing page and salary calculator | PaySplit helps salaried users distribute income across savings and beneficiaries while preserving the remainder. |
| 0:25–1:00 | Sign-in and completed test onboarding | Supabase handles authentication. The native KYC flow integrates Dojah's sandbox, and HePaid provides test salary-wallet provisioning. No real money is accepted. |
| 1:00–1:40 | Expected salary, payday, destinations and split rules | A customer can configure fixed or percentage allocations, priorities and savings targets. Amounts use integer kobo. |
| 1:40–2:20 | Admin → Manage users → customer → Wallet salary funding | The administrator sees expected salary/payday. Review the wallet and credit a new fictional ₦250,000 test deposit. This is explicitly simulated, not HePaid funding. |
| 2:20–3:15 | Customer dashboard → Manage split runs → Run Now | Review the 20% savings rule and fixed ₦50,000 beneficiary rule, confirm once, and show a ₦150,000 remainder for this deposit. Existing balances may differ if earlier test activity exists. |
| 3:15–3:55 | Destination balances, Transactions, receipt and PDF/CSV statement | The existing interface reflects persisted allocations. Simulated bank transfers are labeled; no real beneficiary account was credited. |
| 3:55–4:20 | Architecture diagram and scheduled execution | A shared API selects an isolated test ledger; manual and daily scheduled runs claim each credit once. CI verifies scheduled logic, but hosted invocation evidence is separate. |
| 4:20–4:40 | GitHub README and limitations | HePaid console access, authoritative fees, signed callbacks and end-to-end settlement are unresolved. Real funding/transfers are held. The implementation and next production gates are documented. |

![Example test allocation shown in the recording](visuals/salary-example.svg)

## Recording checklist

- [ ] Verify current live URL and sign in using an authorized test account.
- [ ] If using the example, start with a known baseline or describe balance changes rather than claiming the total equals the new deposit.
- [ ] Activate only the intended example rules and choose a future payday so the scheduler cannot preempt manual review.
- [ ] Review admin amount, confirm once, and verify the customer's balance and persisted history.
- [ ] Check PDF and CSV downloads and redact sensitive details.
- [ ] Keep simulation labeling visible. Do not claim full provider payment execution or regulatory certification.
- [ ] Record 3–5 minutes, upload with appropriate assessor access, and test the link in a private browser window.

See [architecture](ARCHITECTURE_DECISIONS.md), [submission](SUBMISSION.md), [simulation](SIMULATION.md) and [production readiness](PRODUCTION_READINESS.md).

This is a script and storyboard, not a recorded video or a submission receipt.
