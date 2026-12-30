-- Separate legacy Season 1 claims from wallet-aware claims.
-- Older clients continue using claim_season_reward(text), which credits their
-- local wallet. Only the new wallet-aware RPC creates a server reward grant.

begin;

create or replace function public.record_finale_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if current_setting('app.wallet_season_claim', true) is distinct from 'true' then
    return new;
  end if;

  insert into public.balance_reward_grants (user_id, season_id, reward_type, coins)
  values (new.user_id, new.season_id, 'season_finale', 5000)
  on conflict do nothing;

  return new;
end;
$function$;

create or replace function public.claim_season_reward_with_wallet(p_season_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_points integer;
  v_claimed boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_season_id is distinct from 'season-01-first-light' then
    raise exception 'Unknown season';
  end if;

  select season_points, reward_claimed
    into v_points, v_claimed
    from public.season_progress
    where user_id = v_user_id and season_id = p_season_id
    for update;

  if not found then
    return jsonb_build_object('claimed', false, 'already_claimed', false, 'coins', 0, 'reason', 'not_ready');
  end if;
  if coalesce(v_claimed, false) then
    return jsonb_build_object('claimed', false, 'already_claimed', true, 'coins', 0, 'reason', 'already_claimed');
  end if;
  if coalesce(v_points, 0) < 6000 then
    return jsonb_build_object('claimed', false, 'already_claimed', false, 'coins', 0, 'reason', 'not_ready');
  end if;

  perform set_config('app.wallet_season_claim', 'true', true);

  update public.season_progress
    set reward_claimed = true, updated_at = now()
    where user_id = v_user_id and season_id = p_season_id;

  return jsonb_build_object('claimed', true, 'already_claimed', false, 'coins', 5000, 'reason', 'claimed');
end;
$function$;

revoke all on function public.claim_season_reward_with_wallet(text)
  from public, anon;
grant execute on function public.claim_season_reward_with_wallet(text)
  to authenticated;

commit;
