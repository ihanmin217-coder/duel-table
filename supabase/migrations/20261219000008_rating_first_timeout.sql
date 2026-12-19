-- 사용자 결정(2026-12-19) 두 가지.
-- 1) 1·2·3 포커 랭크전은 레이팅이 높은 사람이 첫 판 선: try_pair가 레이팅 높은 사람부터 0번 좌석에 앉히고(같으면 무작위),
--    서버 함수가 선을 0번 좌석으로 정합니다.
-- 2) 3~4인 시간 초과는 서버 즉시 판정과 같게: 넘긴 사람이 꼴찌, 나머지는 게임의 기권 규칙(지금까지 점수 순).
--    DB는 게임 엔진을 돌릴 수 없으므로, 서버 함수가 수마다 좌석별 결과를 timeout_results에 미리 적어 두고
--    1분 확인 작업은 그 값을 그대로 씁니다.

alter table public.matches add column timeout_results jsonb;

create or replace function public.expire_matches()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record; n integer := 0; d timestamptz[]; lo integer; first_dl timestamptz; places jsonb; res jsonb; i integer;
begin
  for r in
    select * from public.matches
    where status = 'playing' and least(deadline0, deadline1, deadline2, deadline3) < now()
    for update skip locked
  loop
    if r.seats = 2 then
      update public.matches set
        status = 'over',
        result = jsonb_build_object(
          'winner', case
            when r.deadline1 is null or r.deadline0 < r.deadline1 then to_jsonb(1)
            when r.deadline0 is null or r.deadline1 < r.deadline0 then to_jsonb(0)
            else 'null'::jsonb end,
          'reason', 'timeout'),
        deadline0 = null, deadline1 = null, updated_at = now()
      where id = r.id;
    else
      d := array[r.deadline0, r.deadline1, r.deadline2, r.deadline3];
      lo := null; first_dl := null;
      for i in 1..r.seats loop
        if d[i] is not null and (first_dl is null or d[i] < first_dl) then lo := i; first_dl := d[i]; end if;
      end loop;
      res := case when jsonb_typeof(r.timeout_results) = 'array' then r.timeout_results -> (lo - 1) end;
      if res is null or jsonb_typeof(res -> 'places') <> 'array' then
        -- 미리 적어 둔 결과가 없는 예전 대국만: 넘긴 사람 꼴찌, 나머지 공동 1위
        places := '[]'::jsonb;
        for i in 1..r.seats loop
          places := places || to_jsonb(case when i = lo then r.seats else 1 end);
        end loop;
        res := jsonb_build_object('winner', null, 'reason', 'timeout', 'places', places, 'detail', jsonb_build_object('loser', lo - 1));
      end if;
      update public.matches set
        status = 'over',
        result = res,
        deadline0 = null, deadline1 = null, deadline2 = null, deadline3 = null, updated_at = now()
      where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.expire_matches() from public, anon, authenticated;

-- 랜덤 매칭: p_rating_first이면 레이팅이 높은 사람부터 앉힙니다 (기록이 없으면 기본 1500, 같으면 무작위)
drop function public.try_pair(text, uuid, jsonb, integer, jsonb, integer);
create function public.try_pair(p_game text, p_user uuid, p_config jsonb, p_seed integer, p_time jsonb, p_size integer, p_rating_first boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  others uuid[]; ppl uuid[]; mid uuid;
begin
  if p_size < 2 or p_size > 4 then raise exception 'size'; end if;
  perform pg_advisory_xact_lock(hashtext('match_queue:' || p_game));
  -- 방금 다른 사람이 나를 넣어 대국을 만들었다면 그 대국으로 보냅니다
  select m.id into mid from public.matches m
    where m.game = p_game and m.ranked and m.status = 'playing' and p_user in (m.seat0, m.seat1, m.seat2, m.seat3)
      and m.created_at > now() - interval '60 seconds'
    order by m.created_at desc limit 1;
  if mid is not null then
    delete from public.match_queue where user_id = p_user;
    return mid;
  end if;
  select array_agg(user_id order by queued_at) into others from (
    select q.user_id, q.queued_at from public.match_queue q
    where q.game = p_game and q.size = p_size and q.user_id <> p_user and q.last_seen > now() - interval '25 seconds'
    order by q.queued_at limit p_size - 1
  ) t;
  if coalesce(array_length(others, 1), 0) < p_size - 1 then
    insert into public.match_queue (user_id, game, size) values (p_user, p_game, p_size)
      on conflict (user_id) do update
        set game = excluded.game,
            size = excluded.size,
            last_seen = now(),
            queued_at = case when public.match_queue.game = excluded.game and public.match_queue.size = excluded.size
              then public.match_queue.queued_at else now() end;
    return null;
  end if;
  ppl := others || p_user;
  if p_rating_first then
    select array_agg(u order by coalesce(rt.rating, 1500) desc, random()) into ppl
      from unnest(ppl) as u
      left join public.ratings rt on rt.user_id = u and rt.game = p_game;
  end if;
  delete from public.match_queue where user_id = any(ppl);
  insert into public.matches (game, config, seed, seat0, seat1, seat2, seat3, seats, status, ranked, time_control, created_by)
    values (p_game, p_config, p_seed, ppl[1], ppl[2], ppl[3], ppl[4], p_size, 'playing', true, p_time, ppl[1])
    returning id into mid;
  return mid;
end;
$$;
revoke all on function public.try_pair(text, uuid, jsonb, integer, jsonb, integer, boolean) from public, anon, authenticated;
