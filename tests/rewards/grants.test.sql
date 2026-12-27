create function check_(name text, ok bool) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAIL: %', name; end if; raise notice 'ok %', name; end $$;
-- How many grants wallet w is offered for user n.
create function offer(n int, w int) returns int language plpgsql as $$ begin perform set_config('test.uid', uid(n)::text, false); return (select count(*) from reserve_reward_grants(dev(w))); end $$;
create function each_(n int, f text, w int) returns bool language plpgsql as $$ declare r bool; begin
  perform set_config('test.uid', uid(n)::text, false);
  execute format('select bool_and(%I(id, dev(%s))) from balance_reward_grants where user_id = uid(%s)', f, w, n) into r; return r; end $$;
create function expire(n int) returns void language sql as $$ update balance_reward_grants set lease_until = now() - interval '30 days' where user_id = uid(n) $$;

update seasons set ends_at = now() + interval '1 day';
select check_('no gift before the season is final', offer(9,1) = 0);
update seasons set ends_at = now() - interval '4 days';
select offer(n,1) from generate_series(1,9) n;
select check_('gift tier boundaries', (select array_agg(coalesce(g.coins,0) order by n) from generate_series(1,9) n left join balance_reward_grants g on g.user_id = uid(n)) = array[0,250,250,500,500,750,750,1000,1000]);

update season_progress set reward_claimed = true where user_id = uid(10);
update season_progress set reward_claimed = false where user_id = uid(10);
update season_progress set reward_claimed = true where user_id = uid(10);
select check_('duplicate finale claim records one grant', (select count(*) from balance_reward_grants where user_id = uid(10)) = 1);
select check_('6000: finale and gift offered', offer(10,1) = 2);
select check_('6000: 5000 + 1500', (select sum(coins) from balance_reward_grants where user_id = uid(10)) = 6500);
select check_('same wallet is offered them again', offer(10,1) = 2);
select check_('live lease blocks another wallet', offer(10,2) = 0);
select check_('confirm needs a commit first', not each_(10,'confirm_reward_delivery',1));
select expire(10);
select check_('expired uncommitted lease moves', offer(10,2) = 2);
select check_('the old wallet can no longer commit', not each_(10,'commit_reward_delivery',1));
select check_('commit is idempotent', each_(10,'commit_reward_delivery',2) and each_(10,'commit_reward_delivery',2));
select expire(10);
select check_('a committed reward never moves', offer(10,3) = 0);
select check_('the committed wallet still gets it back', offer(10,2) = 2);
select check_('another wallet cannot confirm', not each_(10,'confirm_reward_delivery',3));
select check_('confirm is idempotent', each_(10,'confirm_reward_delivery',2) and each_(10,'confirm_reward_delivery',2));
select check_('delivered grants are not offered', offer(10,2) = 0);
select check_('delivered grants cannot be released', not (select bool_or(release_reward_grant(id, dev(2), 'test reason long enough')) from balance_reward_grants where user_id = uid(10)));

select check_('earlier claim: gift only', offer(11,1) = 1);
select check_('earlier claim: no automatic finale', (select reward_type from balance_reward_grants where user_id = uid(11)) = 'season_transition_gift');
select check_('correction works once', issue_finale_correction(uid(11)) and not issue_finale_correction(uid(11)));

select offer(12,1), each_(12,'commit_reward_delivery',1);
select check_('release must name the right wallet', not (select release_reward_grant(id, dev(9), 'old PC was destroyed') from balance_reward_grants where user_id = uid(12)));
do $$ begin perform release_reward_grant(id, dev(1), '') from balance_reward_grants where user_id = uid(12); raise exception 'FAIL: release without a reason';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok release needs a reason'; end $$;
select check_('named wallet can be released', (select release_reward_grant(id, dev(1), 'old PC was destroyed') from balance_reward_grants where user_id = uid(12)));
select check_('release is recorded', (select released_from = dev(1) and released_at is not null and device_id is null from balance_reward_grants where user_id = uid(12)));
select check_('released reward goes to the new wallet', offer(12,2) = 1 and not each_(12,'commit_reward_delivery',1));
do $$ begin update balance_reward_grants set delivered_at = now() where user_id = uid(13) or user_id = uid(12); raise exception 'FAIL: delivered without commit';
exception when check_violation then raise notice 'ok table rejects delivery without commit'; end $$;

select check_('users cannot use manual functions', not has_function_privilege('authenticated','release_reward_grant(uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','issue_finale_correction(uuid)','execute') and not has_function_privilege('authenticated','finalize_season(text)','execute'));
select check_('users cannot edit grants', not has_table_privilege('authenticated','balance_reward_grants','insert,update,delete'));
select check_('signed-out callers have no access', not has_function_privilege('anon','reserve_reward_grants(uuid)','execute')
  and not has_function_privilege('anon','commit_reward_delivery(uuid,uuid)','execute') and not has_function_privilege('anon','confirm_reward_delivery(uuid,uuid)','execute'));
select check_('definer functions pin search_path', not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and coalesce(array_to_string(proconfig,','),'') not like 'search_path=%'));
set test.uid = '00000000-0000-0000-0000-000000000010';
set role authenticated;
select check_('row security shows only your own grants', (select count(*) = 2 and bool_and(user_id = auth.uid()) from balance_reward_grants));
reset role;
select check_('points are untouched', (select bool_and(points = 777) from profiles) and (select season_points from season_progress where user_id = uid(11)) = 4632);
select offer(14,1);
