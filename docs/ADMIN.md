# Admin sandbox

Open `/admin` on a deployment with the Vercel API enabled. Admin and customer sessions use separate browser storage. Supabase Auth verifies identities. The database checks current administrator membership and session ownership for every console request. No default administrator or shared password exists.

## Authorize an operator

Create a dedicated test operator using Supabase Auth and confirm its email. Check its UUID against the approved operator. In the PaySplit SQL editor, replace the placeholder with that UUID and use the operator’s display names.

```sql
insert into paysplit_private.administrators(user_id, first_name, last_name)
select id, 'Sandbox', 'Operator' from auth.users
where id = '<approved-user-uuid>'::uuid and email_confirmed_at is not null
returning user_id;
```

Expect exactly one row. Never grant access from user-controlled metadata. To revoke access delete only that operator’s membership, then revoke their Auth sessions. The membership check blocks further console requests even if a token has not yet expired.

## Current hosted assessment workflow

The current production-hosted assessment uses the existing admin console with test funds only. Open **Manage users**, view an eligible customer, and inspect their expected salary/payday. Under **Wallet salary funding**, choose **Review wallet account**, enter a test amount, review it and confirm the simulated credit once. The user's normal dashboard, Transactions, Destinations and split-run dialog reflect the test deposit and allocations. Global Overview, Pay-ins and Transactions show simulated records; the customer is not credited at HePaid or an external bank. See [the visual simulation guide](SIMULATION.md).

## Historical provider-backed workflow — held on Vercel

The steps below document the provider-backed design for future reviewed sandbox acceptance. They are not instructions to submit actual transfers on the current assessment release.

1. Follow [sandbox setup](SANDBOX.md). The server needs SUPABASE_SECRET_KEY. Pay-ins also require HEPAID_SECRET_KEY in test mode. HEPAID_WEBHOOK_SECRET is optional for signed callbacks. Apply [the admin migration](../supabase/migrations/20261213141254_admin_console.sql) on fresh databases. PaySplit already has it.
2. Confirm that a normal customer cannot enter the console. Sign in as an authorized test operator. Use Settings to update contact details or request a password reset via email code.
3. Search for a test customer. Inspect verification, wallets, beneficiaries and active rules. Only verified customers with a provisioned account and bank code can receive a test pay-in. Names and account identifiers come from the server. Account and customer phone numbers are masked.
4. Review the target, amount and rules, then confirm once. The server records the actor and request before looking up the recipient and initiating a [HePaid sandbox transfer](https://hepaid-docs.tobee.dev/api-reference/transfers/create-transfer) to the dedicated account. It never directly posts a salary. Use **Check transfer & deposits** to query an existing reference when the response is uncertain. Do not submit another request to resolve an uncertain transfer.
5. Check **Transactions** for the separate provider-confirmed virtual-account credit. The outgoing test transfer alone cannot establish that the salary arrived. Verify that the selected sandbox gateway supports crediting its own test accounts. The documented incoming event does not guarantee a shared transfer reference. The console keeps the two histories separate and never automatically matches on amount alone.
6. Inspect confirmed transactions for per-rule results and remaining salary. Check the last 100 admin actions in **Audit**. The overview reads all sandbox customers and receipts in one request. Add server-side pagination before serving large datasets.

## Access tests

Run [the rollback-only SQL suite](../supabase/tests/admin.sql) in a disposable test project. It uses synthetic identities, membership, session and account fixtures. The admin_payins table intentionally has row security without client policies. Only the trusted server can read its unmasked recipient fields. Supabase may report this as an informational advisory.

## Hosted assessment preparation

When `PAYSPLIT_ASSESSMENT_FUNDING_PREPARATION=true` on the isolated production assessment, authorized operators can review, prepare and cancel unclaimed wallet salary requests. The operation is a database staging record, not a deposit. The general hosted financial hold remains active; `wallet_submit`, legacy submissions, recovery, worker processing and external transfers remain blocked. Do not enable financial flags to bypass the hold. A separate reviewed provider-acceptance stage is required for any credit.
