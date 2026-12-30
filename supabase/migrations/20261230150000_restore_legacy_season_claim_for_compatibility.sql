-- Testing compatibility mirror for already-released clients.
-- Legacy clients receive the 5,000 coins locally; this RPC intentionally does
-- not set the wallet-claim flag, so record_finale_grant() does not create a
-- second server grant for the same claim.

create or replace function public.claim_season_reward(p_season_id text)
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

  update public.season_progress
    set reward_claimed = true, updated_at = now()
    where user_id = v_user_id and season_id = p_season_id;

  return jsonb_build_object('claimed', true, 'already_claimed', false, 'coins', 5000, 'reason', 'claimed');
end;
$function$;

revoke all on function public.claim_season_reward(text) from public, anon;
grant execute on function public.claim_season_reward(text) to authenticated;
