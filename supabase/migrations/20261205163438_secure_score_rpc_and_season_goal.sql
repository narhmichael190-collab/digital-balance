-- Point totals must be changed only by the idempotent focus-session RPC.
-- The legacy RPCs accepted arbitrary client-supplied totals.
revoke all on function public.award_focus_points(integer) from public, anon, authenticated;
revoke all on function public.record_season_points(text, integer) from public, anon, authenticated;

create or replace function public.claim_season_reward(p_season_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_points integer;
  v_claimed boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_season_id <> 'season-01-first-light' then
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

  return jsonb_build_object('claimed', true, 'already_claimed', false, 'coins', 1000, 'reason', 'claimed');
end;
$$;

revoke all on function public.claim_season_reward(text) from public, anon;
grant execute on function public.claim_season_reward(text) to authenticated;
