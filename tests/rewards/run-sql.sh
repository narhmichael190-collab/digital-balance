#!/bin/sh
# Runs on a throwaway local PostgreSQL only. Usage: sh tests/rewards/run-sql.sh  (as a non-root user)
set -e
cd "$(dirname "$0")"
M=../../supabase/migrations
B=${PGBIN:-/usr/lib/postgresql/16/bin}
D=$(mktemp -d)
"$B/initdb" -D "$D/data" -U postgres >/dev/null 2>&1
"$B/pg_ctl" -D "$D/data" -o "-k $D -h ''" -l "$D/log" start >/dev/null
trap '"$B/pg_ctl" -D "$D/data" stop >/dev/null; rm -rf "$D"' EXIT
P="psql -h $D -U postgres -d postgres -q -t -A -v ON_ERROR_STOP=1"
$P -f schema.sql -f $M/20261226000000_season1_freeze.sql -f $M/20261226000100_season1_wrapped_data.sql >/dev/null
$P -c "insert into season_progress(user_id,season_id,season_points,reward_claimed)
  select uid(n),'season-01-first-light',p,c from (values (1,99,false),(2,100,false),(3,999,false),(4,1000,false),(5,2499,false),(6,2500,false),(7,3999,false),(8,4000,false),(9,5999,false),(10,6000,false),(11,4632,true),(12,1500,false),(13,1500,false),(14,1500,false),(15,1500,false)) v(n,p,c)"
$P -f $M/20261226000200_season1_reward_grants.sql >/dev/null
U="set test.uid='00000000-0000-0000-0000-0000000000"
expect() { if [ "$2" = "$3" ]; then echo "ok race: $1"; else echo "FAIL race: $1 (got $2)"; exit 1; fi; }

# A point write still in progress must be in the frozen score.
$P -c "update seasons set ends_at = now() - interval '4 days'"
$P -c "begin; update season_progress set season_points = 1510 where user_id = uid(15); select pg_sleep(2); commit" >/dev/null &
sleep 0.7; $P -c "select finalize_season('season-01-first-light')" >/dev/null; wait
expect "snapshot waits for an in-flight point write" "$($P -c 'select final_points from season_results where user_id = uid(15)')" 1510
$P -c "delete from season_results; update season_progress set season_points = 1500 where user_id = uid(15)"

status=0
$P -f grants.test.sql > "$D/out" 2>&1 || status=1
grep -E "NOTICE|ERROR|FAIL" "$D/out" | sed 's/.*NOTICE:  //'
[ $status = 0 ] || exit 1
$P -f $M/20261226000200_season1_reward_grants.sql >/dev/null 2>&1 && echo "ok migration can be run twice"

# Two wallets reserving at once.
$P -c "delete from balance_reward_grants where user_id in (uid(13), uid(14))"
$P -c "$U""13'; begin; select count(*) from reserve_reward_grants(dev(1)); select pg_sleep(2); commit" > "$D/a" &
sleep 0.7; b=$($P -c "$U""13'; select count(*) from reserve_reward_grants(dev(2))"); wait
expect "only one of two wallets reserves" "$(head -1 "$D/a")/$b" 1/0
# Takeover in progress while the old wallet commits.
$P -c "update balance_reward_grants set lease_until = now() - interval '1 second' where user_id = uid(13)"
$P -c "$U""13'; begin; select count(*) from reserve_reward_grants(dev(2)); select pg_sleep(2); commit" >/dev/null &
sleep 0.7; b=$($P -c "$U""13'; select commit_reward_delivery(id, dev(1)) from balance_reward_grants where user_id = uid(13)"); wait
expect "takeover first, old commit refused" "$b" f
# Commit in progress while another wallet tries to take over an expired lease.
$P -c "$U""14'; select count(*) from reserve_reward_grants(dev(1))" >/dev/null
$P -c "update balance_reward_grants set lease_until = now() - interval '1 second' where user_id = uid(14)"
$P -c "$U""14'; begin; select commit_reward_delivery(id, dev(1)) from balance_reward_grants where user_id = uid(14); select pg_sleep(2); commit" > "$D/a" &
sleep 0.7; b=$($P -c "$U""14'; select count(*) from reserve_reward_grants(dev(2))"); wait
expect "commit first, takeover refused" "$(head -1 "$D/a")/$b" t/0
