#!/usr/bin/env bash
# Run only after all staged migrations in a disposable CI database.
set -euo pipefail
sql(){ psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
owner=ae000000-0000-4000-8000-000000000001
destination=ae000000-0000-4000-8000-000000000003
tmp=$(mktemp -d)
holder=''
cleanup(){ if [[ -n "$holder" ]]; then kill "$holder" 2>/dev/null || true; wait "$holder" 2>/dev/null || true; fi; rm -rf "$tmp"; }
trap cleanup EXIT
sql -f supabase/tests/wallet_concurrency_fixture.sql >/dev/null
snapshot=$(sql -c "set role service_role; select public.wallet_savings_allocation_snapshot('$owner');")
[[ -n "$snapshot" ]]
# Confirm the other session holds its lock via pg_locks, not guessed startup time.
PGAPPNAME=paysplit_ci_wallet_holder sql -c "begin; select pg_advisory_xact_lock(hashtextextended('$owner',0)); select pg_sleep(8); commit;" >"$tmp/holder" 2>&1 &
holder=$!
locked=f
for i in $(seq 1 80); do
 locked=$(sql -c "select exists(select from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='paysplit_ci_wallet_holder' and l.locktype='advisory' and l.granted);")
 [[ "$locked" == t ]] && break
 sleep 0.1
done
[[ "$locked" == t ]] || { echo 'Owner lock handshake failed'; exit 1; }
# Actual customer RLS role, independent database connection, and short lock timeout.
for mutation in \
 "update public.split_rules set name='Contended' where destination_id='$destination'" \
 "update public.destinations set name='Contended' where id='$destination'" \
 "update public.profiles set expected_kobo=11000 where user_id='$owner'"; do
 if sql -c "set role authenticated; set request.jwt.claim.sub='$owner'; set lock_timeout='300ms'; $mutation" >"$tmp/mutation" 2>&1; then
  echo "Mutation escaped shared owner lock"; exit 1
 fi
 grep -q 'lock timeout' "$tmp/mutation" || { cat "$tmp/mutation"; exit 1; }
done
# A nearly expired observation enters before the lock clears; must be held
# after waiting, even though the ledger and statement did not change.
sql -v snapshot="$snapshot" >"$tmp/expired" <<'SQL'
set role service_role;
select public.allocate_reconciled_wallet_savings('ae000000-0000-4000-8000-000000000001',
 :'snapshot'::jsonb,clock_timestamp()-interval '29 seconds',10000,0,:'snapshot'::jsonb->'movements')->>'state';
SQL
wait "$holder"
holder=''
[[ "$(cat "$tmp/expired")" == held ]] || { echo 'Expired observation accepted after lock wait'; exit 1; }
# Launch two separate processes against the same fresh, immutable snapshot.
snapshot=$(sql -c "set role service_role; select public.wallet_savings_allocation_snapshot('$owner');")
allocate(){
 sql -v snapshot="$snapshot" <<'SQL'
set role service_role;
select public.allocate_reconciled_wallet_savings('ae000000-0000-4000-8000-000000000001',
 :'snapshot'::jsonb,clock_timestamp(),10000,0,:'snapshot'::jsonb->'movements')->>'state';
SQL
}
allocate >"$tmp/first" & first=$!
allocate >"$tmp/second" & second=$!
wait "$first"
wait "$second"
[[ "$(sort "$tmp/first" "$tmp/second" | paste -sd ',' -)" == executed,held ]] || { cat "$tmp/first" "$tmp/second"; exit 1; }
result=$(sql -c "set role service_role; select (select count(*) from public.wallet_split_runs where user_id='$owner')::text || ',' || (select coalesce(sum(amount_kobo),0) from public.wallet_candidate_journal where user_id='$owner' and credit='wallet')::text || ',' || (select count(*) from public.wallet_payout_reservations where user_id='$owner')::text;")
[[ "$result" == 1,2000,0 ]] || { echo "Unexpected financial outcome: $result"; exit 1; }
echo 'Multi-session lock, freshness, and allocation race checks passed'
