# PaySplit assessment review

Reviewed 13 December 2026. [Public sandbox](https://paysplit-weld.vercel.app) · [Admin entry](https://paysplit-weld.vercel.app/admin) · [Product requirements](PRD.md)

The public calculator is usable without registration. Use only synthetic test information. A reachable page does not establish that the external service behind it is configured.

## Evidence by requirement

| Requirement | Evidence and remaining work |
| --- | --- |
| FR-01 | Signup, verification, password recovery UI and Supabase client calls exist. A browser fixture passed the verification flow. Confirm real email delivery, duplicate registration and recovery on the deployed origin. |
| FR-02 | The verified welcome dialog offers dashboard access or profile setup. Chrome exercised dashboard access with synthetic data. |
| FR-03 | [Account tests](../tests/account.test.mjs) and [profile SQL checks](../supabase/tests/profile_access.sql) cover Nigerian phone validation, profile persistence and isolation. |
| FR-04–06 | [Onboarding tests](../tests/onboarding.test.mjs) check identity, liveness and provider reference matching. [Onboarding SQL](../supabase/tests/onboarding.sql) prevents customer self-approval. Test a published Dojah widget before sign-off. |
| FR-07 | The account adapter rejects non-test keys and reuses the reservation reference. Actual issuance and provider bank codes are unverified. |
| FR-08 | Payday tests cover Lagos time, leap years and month ends. SQL rejects day 32. |
| FR-09–10 | Wallet creation, target tracking and activity are implemented. [Financial tests](../supabase/tests/financial.sql) check balances and deletion protection. |
| FR-11 | Conditional wallet returns are unavailable pending confirmed provider support, costs and settlement rules. |
| FR-12–13 | Beneficiary creation requires provider name lookup. Direct customer insertion is denied. Verify actual lookup and expand the per-beneficiary transfer detail view. |
| FR-14–17 | A browser fixture covered wallet creation, review, activation, pause and resume. [Plan tests](../tests/plan.test.mjs) and SQL cover ordering, amounts, uniqueness and active-plan limits. |
| FR-18–20 | [Payment SQL](../supabase/tests/payments.sql) covers repeated deposits, Lagos cycle boundaries, changed reviews, shortfalls, failure and reversal. Exercise simultaneous live requests and provider callbacks separately. |
| FR-21 | Dashboard shows salary, reservations, wallet balance, payday, setup and recent activity. Full analytics and complete design parity are outstanding. |
| FR-22–23 | [Statement tests](../tests/statements.test.mjs) cover date boundaries, totals, reversals, escaping and precision. Chrome downloaded a receipt and both statement formats from fixtures. Only posted entries have receipts. |
| FR-24–25 | Profile settings support optional split-summary emails. [Preferences SQL](../supabase/tests/preferences.sql) preserves required alerts. Verify real SMTP, email receipts, verification notices and recovery. |
| FR-26–28 | Role and ownership tests, signed-body checks, unique postings and reserved balances are covered by SQL and [payment tests](../tests/payments.test.mjs). Test timeout recovery under provider load before any broader release. |
| FR-29–31 | [Admin SQL](../supabase/tests/admin.sql) checks session ownership, privilege separation, masked responses and audit records. Browser fixtures exercised navigation. A designated operator is required for a live check. |
| FR-32 | Synthetic requests were blocked when ineligible, duplicated or stale. Confirm actual transfer, signed credit and subsequent allocation independently. |
| FR-33 | Admin profile changes are audited. Confirm password recovery with the designated operator’s inbox. |

## Design review

The landing page follows the dark hero and laptop composition. The illustration is rendered in CSS. The calculator replaces unavailable app-store links. The desktop auth dialogs include matching-password validation and a post-verification choice. The mobile experience is responsive web, without native biometric login. The dashboard and admin navigation use the supplied information hierarchy. Complete visual comparison of the authenticated states, chart parity and a full accessibility audit remain open.

## Release gates

1. Configure the remaining server-only entries from [the environment template](../.env.example) on Vercel, then redeploy. The hosted project uses server-side credit polling. Only signed webhook delivery requires HEPAID_WEBHOOK_SECRET. GitHub environment entries do not automatically populate Vercel.
2. Set up [Auth templates](../README.md#enable-account-screens), the Dojah widget, an optional test webhook, SMTP and the scheduler secret. Verify a consenting test inbox and never use real ID data.
3. Follow the [admin guide](ADMIN.md) and [sandbox checklist](SANDBOX.md) with a dedicated operator. Confirm no second payout on retries. Capture redacted provider evidence.
4. Record the final 3–5 minute walkthrough after the integration checks. Show onboarding, a reviewed rule, a confirmed sandbox deposit, the ledger result and a matching receipt. Do not present fixture results as live payments.
