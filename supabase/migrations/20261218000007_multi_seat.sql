-- 3~4인 게임(넘버 트릭)을 위한 좌석 확장.
-- 2인 게임은 지금처럼 seat0·seat1만 쓰고, seats가 3 이상인 대국만 seat2·seat3을 씁니다.
-- 비동기 대국·알림·휴가는 2인 게임(스도쿠 듀얼)에만 있으므로 그대로 둡니다.

alter table public.matches add column seats smallint not null default 2 check (seats between 2 and 4);
alter table public.matches add column seat2 uuid references auth.users (id) on delete set null;
alter table public.matches add column seat3 uuid references auth.users (id) on delete set null;
alter table public.matches add column deadline2 timestamptz;
alter table public.matches add column deadline3 timestamptz;
create index matches_seat2_idx on public.matches (seat2) where seat2 is not null;
create index matches_seat3_idx on public.matches (seat3) where seat3 is not null;

drop index public.matches_deadline_idx;
create index matches_deadline_idx on public.matches (least(deadline0, deadline1, deadline2, deadline3)) where status = 'playing';

alter table public.match_moves drop constraint match_moves_seat_check;
alter table public.match_moves add constraint match_moves_seat_check check (seat between 0 and 3);

-- 참가자(좌석 넷 중 하나 또는 방장)만 대국 줄을 읽고 실시간 알림을 받습니다
drop policy "matches: 참가자만 읽기" on public.matches;
create policy "matches: 참가자만 읽기" on public.matches
  for select to authenticated
  using ((select auth.uid()) in (seat0, seat1, seat2, seat3, created_by));

-- 방 목록: 자리 수와 들어온 사람 수도 돌려줍니다
drop index public.matches_open_rooms_idx;
create index matches_open_rooms_idx on public.matches (game, created_at desc) where status = 'waiting' and is_public;
drop function public.list_open_rooms(text);
create function public.list_open_rooms(game_id text)
returns table (id uuid, code text, host text, config jsonb, time_control jsonb, seats integer, filled integer, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (
    select m.id, m.invite_code, p.nickname, m.config - 'first', m.time_control, m.seats::integer,
      ((m.seat0 is not null)::int + (m.seat1 is not null)::int
        + (m.seats > 2 and m.seat2 is not null)::int + (m.seats > 3 and m.seat3 is not null)::int) as filled,
      m.created_at
    from public.matches m
    join public.profiles p on p.id = m.created_by
    where m.game = game_id and m.status = 'waiting' and m.is_public
      and m.created_at > now() - interval '6 hours'
  ) r
  where r.filled < r.seats
  order by r.created_at desc
  limit 50;
$$;
revoke all on function public.list_open_rooms(text) from public, anon;
grant execute on function public.list_open_rooms(text) to authenticated;

-- 시간 초과: 2인은 예전과 같고, 3인 이상은 가장 먼저 넘긴 사람이 꼴찌, 나머지는 공동 1위로 끝냅니다.
-- (보통은 접속해 있는 사람의 화면이 먼저 알아차려 서버 함수가 점수 순위로 끝냅니다. 이것은 모두 떠났을 때의 대비책입니다)
create or replace function public.expire_matches()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record; n integer := 0; d timestamptz[]; lo integer; first_dl timestamptz; places jsonb; i integer;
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
      places := '[]'::jsonb;
      for i in 1..r.seats loop
        places := places || to_jsonb(case when i = lo then r.seats else 1 end);
      end loop;
      update public.matches set
        status = 'over',
        result = jsonb_build_object('winner', null, 'reason', 'timeout', 'places', places, 'detail', jsonb_build_object('loser', lo - 1)),
        deadline0 = null, deadline1 = null, deadline2 = null, deadline3 = null, updated_at = now()
      where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.expire_matches() from public, anon, authenticated;

-- 레이팅: 2인은 예전과 같은 엘로(K=32).
-- 3인 이상은 최종 순위로 모든 상대와 1:1 승부를 본 것으로 치고(같은 순위는 무승부), K=32를 상대 수로 나눠 더합니다.
create or replace function public.apply_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r0 integer; r1 integer; e0 numeric; s0 numeric; d0 integer; d1 integer; w text;
  ids uuid[]; pl integer[]; rt integer[]; dl integer[]; k integer; i integer; j integer; acc numeric; ones integer;
begin
  if not new.ranked or new.status <> 'over' or old.status = 'over' or new.rating_change is not null then
    return new;
  end if;

  if new.seats > 2 then
    ids := (array[new.seat0, new.seat1, new.seat2, new.seat3])[1:new.seats];
    if array_position(ids, null) is not null or jsonb_typeof(new.result -> 'places') <> 'array' then return new; end if;
    k := new.seats;
    select array_agg(x::integer order by o) into pl from jsonb_array_elements_text(new.result -> 'places') with ordinality as t(x, o);
    for i in 1..k loop
      insert into public.ratings (user_id, game) values (ids[i], new.game) on conflict do nothing;
    end loop;
    rt := array[]::integer[];
    for i in 1..k loop
      rt := rt || (select rating from public.ratings where user_id = ids[i] and game = new.game for update);
    end loop;
    ones := (select count(*) from unnest(pl) p where p = 1);
    dl := array[]::integer[];
    for i in 1..k loop
      acc := 0;
      for j in 1..k loop
        if i <> j then
          acc := acc + (case when pl[i] < pl[j] then 1 when pl[i] = pl[j] then 0.5 else 0 end)
                     - 1 / (1 + power(10, (rt[j] - rt[i]) / 400.0));
        end if;
      end loop;
      dl := dl || round(32 * acc / (k - 1))::integer;
    end loop;
    for i in 1..k loop
      update public.ratings set rating = rating + dl[i], games = games + 1,
        wins = wins + (pl[i] = 1 and ones = 1)::int,
        draws = draws + (pl[i] = 1 and ones > 1)::int,
        losses = losses + (pl[i] > 1)::int,
        updated_at = now()
        where user_id = ids[i] and game = new.game;
    end loop;
    new.rating_change := to_jsonb(dl);
    return new;
  end if;

  if new.seat0 is null or new.seat1 is null then
    return new;
  end if;
  insert into public.ratings (user_id, game) values (new.seat0, new.game), (new.seat1, new.game) on conflict do nothing;
  select rating into r0 from public.ratings where user_id = new.seat0 and game = new.game for update;
  select rating into r1 from public.ratings where user_id = new.seat1 and game = new.game for update;
  w := new.result ->> 'winner';
  s0 := case when w = '0' then 1 when w = '1' then 0 else 0.5 end;
  e0 := 1 / (1 + power(10, (r1 - r0) / 400.0));
  d0 := round(32 * (s0 - e0));
  d1 := -d0;
  update public.ratings set rating = rating + d0, games = games + 1,
    wins = wins + (s0 = 1)::int, losses = losses + (s0 = 0)::int, draws = draws + (s0 = 0.5)::int, updated_at = now()
    where user_id = new.seat0 and game = new.game;
  update public.ratings set rating = rating + d1, games = games + 1,
    wins = wins + (s0 = 0)::int, losses = losses + (s0 = 1)::int, draws = draws + (s0 = 0.5)::int, updated_at = now()
    where user_id = new.seat1 and game = new.game;
  new.rating_change := jsonb_build_array(d0, d1);
  return new;
end;
$$;
revoke all on function public.apply_rating() from public, anon, authenticated;

-- 랜덤 매칭: 인원(size)별로 따로 기다리고, size명이 모이면 대국을 만듭니다
alter table public.match_queue add column size smallint not null default 2;
drop function public.try_pair(text, uuid, jsonb, integer, jsonb);
create function public.try_pair(p_game text, p_user uuid, p_config jsonb, p_seed integer, p_time jsonb, p_size integer)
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
  delete from public.match_queue where user_id = any(ppl);
  insert into public.matches (game, config, seed, seat0, seat1, seat2, seat3, seats, status, ranked, time_control, created_by)
    values (p_game, p_config, p_seed, ppl[1], ppl[2], ppl[3], ppl[4], p_size, 'playing', true, p_time, ppl[1])
    returning id into mid;
  return mid;
end;
$$;
revoke all on function public.try_pair(text, uuid, jsonb, integer, jsonb, integer) from public, anon, authenticated;
