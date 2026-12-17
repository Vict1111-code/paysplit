# Wallet database release candidate — Phase 3H.10.7b

**Historical release record (14 December):** the reviewed candidate was subsequently installed in the isolated assessment project, and additive simulation SQL was applied. The original shared database is not the production assessment target. See [current status](PROJECT_STATUS.md) before acting.

Status at the time of this record: candidate only, not a deployed migration. The connected PaySplit project was observed healthy on PostgreSQL 17 on 14 December 2026. Its eight recorded migration versions match the repository baseline by version/name; that is not a schema or checksum verification. No development branch was listed. No hosted changes were made.

## Reproducibility

- wallet-release.json pins all eight baseline migration blobs and all thirteen candidate scripts in the tested dependency order.
- scripts/build-wallet-release.mjs checks exact SQL file sets and Git blob hashes before emitting a single proposed versioned migration, 20261214205200_wallet_financial_release.sql. It emits only the candidate and final catalog/empty-state audit, not the already-applied baseline.
- The output is deliberately outside supabase/migrations until explicitly reviewed and approved. No automatic remote db push is configured.
- The independent PostgreSQL 17 CI job builds the candidate, applies the baseline in a disposable database, applies the whole generated candidate in a single transaction, checks wallet RLS/role grants, raw claim revocation and empty candidate tables, then runs the integrated simulated lifecycle. Existing PostgreSQL 15 staged regression suite remains intact.

Generate for review only from the repository root:
```sh
node scripts/build-wallet-release.mjs > /tmp/20261214205200_wallet_financial_release.sql
```

## Hosted sandbox gates (not executed)

1. Approve and identify a dedicated test project/branch, explicitly excluding the shared PaySplit project unless separately authorized. Confirm backups, migration history, actual schema and platform Auth/Data API role behavior. Review any schema drift.
2. Keep all wallet flags false. Review the generated SQL and dependency manifest. A changed staged blob or baseline requires a reviewed manifest refresh, then both CI suites again.
3. Only after approval, promote the generated file into a separate reviewed versioned-migration PR, inspect the remote migration list and dry-run against the exact authorized target. Supabase CLI v3 uses explicit remote targeting; verify installed CLI and its help. Never use reset/repair or apply to an unknown target.
4. Install as a single transaction; no customer mode activation or provider POST. Inspect actual grants/RLS, service-role RPC routing and Auth session claims. An empty schema check is not a hosted acceptance result.
5. Run read-only HePaid preflight with authorized credentials and the dedicated test wallet, verify fee policy, and obtain separate approval for the proposed bounded test credit. Stop on mismatched identities, unexplained balances, ambiguous payment or missing fee evidence.

## Rollback/hold

Failed atomic DDL must roll back before commit. After successful install, disable/keep disabled all feature flags and freeze affected accounts via an approved incident plan. Do not drop wallet financial tables or delete records once provider evidence exists. Any subsequent remediation requires a reviewed forward migration and reconciliation; restore only under an approved recovery plan with evidence preservation.

The catalog audit is targeted rather than a full security audit. It assumes a fresh candidate installation; do not run the empty-state check against an already populated wallet schema. No live provider request, deployment, migration, or feature activation is included.
