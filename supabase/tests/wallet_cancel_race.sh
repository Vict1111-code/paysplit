#!/usr/bin/env bash
# Dedicated isolated CI; two independent psql sessions for each competing operation.
set -euo pipefail
[[ "${PGDATABASE:-}" == paysplit_ci && "${PGHOST:-}" == 127.0.0.1 && "${CI:-}" == true ]]
sql(){ psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
owner=a9000000-0000-4000-8000-000000000001
actor=a9000000-0000-4000-8000-000000000002
session=a9000000-0000-4000-8000-000000000004
wallet=a9000000-0000-4000-8000-000000000006
first=a9000000-0000-4000-8000-000000000008
second=a9000000-0000-4000-8000-000000000009
tmp=$(mktemp -d)
holder=''
trap 'if [[ -n "$holder" ]]; then kill "$holder" 2>/dev/null || true; wait "$holder" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
sql -f supabase/tests/wallet_cancel_race_fixture.sql >/dev/null
prepare(){
 local rev
 rev=$(sql -c "set role service_role; select public.review_wallet_funding('$actor','$session','$owner')->>'review_revision';")
 [[ $(sql -c "set role service_role; select public.prepare_reviewed_wallet_funding('$actor','$session','$owner','$1','$wallet','$rev',100000)->>'state';") == ready ]]
}
wait_lock(){
 for i in $(seq 1 100); do
  if [[ $(sql -c "select exists(select from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='paysplit_cancel_race' and l.locktype='advisory' and l.granted)") == t ]]; then return 0; fi
  sleep 0.1
 done
 echo 'Race handshake failed'; return 1
}
prepare "$first"
# Cancel commits first; the independent claim must be rejected.
PGAPPNAME=paysplit_cancel_race sql -c "begin; set role service_role; select public.cancel_reviewed_wallet_funding('$actor','$session','$owner','$first','stale_review')->>'state'; select pg_sleep(3); commit;" >"$tmp/cancel" &
holder=$!
wait_lock
[[ $(sql -c "set role service_role; select coalesce(public.claim_reviewed_wallet_funding('$actor','$session','$first')->>'id','held');") == held ]]
wait "$holder"; holder=''
grep -qx cancelled "$tmp/cancel"
prepare "$second"
# Claim commits first; the independent cancellation must be held.
PGAPPNAME=paysplit_cancel_race sql -c "begin; set role service_role; select public.claim_reviewed_wallet_funding('$actor','$session','$second')->>'id'; select pg_sleep(3); commit;" >"$tmp/claim" &
holder=$!
wait_lock
[[ $(sql -c "set role service_role; select public.cancel_reviewed_wallet_funding('$actor','$session','$owner','$second','admin_withdrawal')->>'state';") == held ]]
wait "$holder"; holder=''
grep -qx "$second" "$tmp/claim"
[[ $(sql -c "set role service_role; select string_agg(state,',' order by id) from public.wallet_salary_funding where customer='$owner';") == cancelled,submitting ]]
[[ $(sql -c "set role service_role; select count(*) from public.wallet_candidate_journal where user_id='$owner';") == 0 ]]
echo 'Both independent-session cancellation/claim orderings passed'
