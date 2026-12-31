do $migration$
declare
  v_definition text;
begin
  select pg_get_functiondef(p.oid)
  into v_definition
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'claim_activity_reward'
    and pg_get_function_identity_arguments(p.oid) = 'p_action text'
  order by p.oid desc
  limit 1;

  if v_definition is null then
    raise exception 'claim_activity_reward(p_action text) was not found';
  end if;

  if position('v_season_points_awarded boolean' in v_definition) > 0 then
    raise notice 'claim_activity_reward already returns Season Points status';
    return;
  end if;

  v_definition := replace(
    v_definition,
    '  v_claim_id uuid;',
    '  v_claim_id uuid;
  v_season_points_awarded boolean := false;'
  );
  v_definition := replace(
    v_definition,
    'return jsonb_build_object(''claimed'', false, ''already_claimed'', false, ''points'', 0, ''coins'', 0);',
    'return jsonb_build_object(''claimed'', false, ''already_claimed'', false, ''points'', 0, ''coins'', 0, ''season_points_awarded'', false);'
  );
  v_definition := replace(
    v_definition,
    'return jsonb_build_object(''claimed'', false, ''already_claimed'', true, ''points'', 0, ''coins'', 0);',
    'return jsonb_build_object(''claimed'', false, ''already_claimed'', true, ''points'', 0, ''coins'', 0, ''season_points_awarded'', false);'
  );
  v_definition := replace(
    v_definition,
    '  perform public.add_season_points(v_user, v_points, v_event_time);',
    '  perform public.add_season_points(v_user, v_points, v_event_time);

  select exists (
    select 1
    from public.seasons s
    where s.starts_at <= v_event_time
      and v_event_time <= s.ends_at
      and now() <= s.ends_at + s.sync_grace
  ) into v_season_points_awarded;'
  );
  v_definition := replace(
    v_definition,
    '    ''coins'', v_coins,',
    '    ''coins'', v_coins,
    ''season_points_awarded'', v_season_points_awarded,'
  );

  if position('v_season_points_awarded boolean' in v_definition) = 0
    or position('''season_points_awarded'', v_season_points_awarded' in v_definition) = 0
    or position('''season_points_awarded'', false' in v_definition) = 0 then
    raise exception 'Could not safely add Season Points status to claim_activity_reward';
  end if;

  execute v_definition;
end;
$migration$;

revoke all on function public.claim_activity_reward(text) from public, anon;
grant execute on function public.claim_activity_reward(text) to authenticated;
