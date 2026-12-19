-- 랭크전 정비 (사용자 결정 2026-12-19)
-- 1) 시즌제: 3개월(1·4·7·10월 1일, 한국 시간) 시즌. 새 시즌이 되면 지난 시즌 기록과 순위를 rating_seasons에 남기고
--    점수를 1500 쪽으로 절반 되돌린 뒤(소프트 리셋) 승패와 배치 판 수를 0으로 합니다.
-- 2) 배치 경기 3판: 시즌 첫 3판은 점수가 두 배(K=64)로 움직이고, 3판을 마쳐야 순위표에 오릅니다.
-- 3) 순위표: 게임별 순위표와 전체 통합 순위표(게임별 레이팅을 판 수로 가중 평균) 둘 다.
-- 4) 매칭: 비슷한 레이팅끼리(처음 ±100, 기다린 10초마다 ±50씩 넓힘), 직전 랭크전 상대와는 바로 다시 붙지 않음.
-- 5) AI: 배치 3판은 쉬움·보통·어려움 AI와, 배치 뒤에는 원하면 레이팅 구간 AI와. AI는 고정 점수(1300·1500·1700),
--    AI 자리는 seatN이 비어 있고 matches.bots에 수준이 적힙니다. 순위표에는 오르지 않습니다.
-- 6) 연결 끊김: 랭크전 중 45초 넘게 화면이 서버에 연락하지 않으면 패배. 서버 함수가 먼저 알아차리고,
--    모두 떠난 경우를 대비해 1분 확인 작업(expire_matches)도 같은 판정을 합니다.

alter table public.matches add column bots jsonb; -- 좌석별 AI 수준 ["easy", null] (사람 자리는 null)

-- 시즌 이름: '2027-1' (연도-분기, 한국 시간)
create or replace function public.current_season()
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(now() at time zone 'Asia/Seoul', 'YYYY') || '-' || extract(quarter from now() at time zone 'Asia/Seoul')::text;
$$;
grant execute on function public.current_season() to authenticated;

alter table public.ratings add column season text not null default public.current_season();
alter table public.ratings add column season_games integer not null default 0;
-- 지금까지의 기록은 이번 시즌 기록으로 봅니다 (이미 판 수가 있으면 배치를 마친 것으로 침)
update public.ratings set season = public.current_season(), season_games = games;
drop index if exists public.ratings_board_idx;
create index ratings_board_idx on public.ratings (game, season, rating desc);

-- 지난 시즌 기록 (최종 점수와 순위)
create table public.rating_seasons (
  user_id uuid not null references auth.users (id) on delete cascade,
  game text not null,
  season text not null,
  rating integer not null,
  games integer not null,
  wins integer not null,
  losses integer not null,
  draws integer not null,
  rank integer, -- 배치를 마치지 못했으면 null
  primary key (user_id, game, season)
);
alter table public.rating_seasons enable row level security;
create policy "rating_seasons: 로그인한 사람은 볼 수 있음" on public.rating_seasons for select to authenticated using (true);

/** 배치 판 수 */
create or replace function public.placement_games() returns integer language sql immutable set search_path = '' as $$ select 3 $$;

-- 시즌이 바뀐 줄을 모두 넘깁니다: 기록·순위를 남기고 점수를 절반 되돌립니다
create or replace function public.season_rollover()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur text := public.current_season(); n integer;
begin
  if not exists (select 1 from public.ratings where season <> cur) then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('season_rollover'));
  insert into public.rating_seasons (user_id, game, season, rating, games, wins, losses, draws, rank)
    select r.user_id, r.game, r.season, r.rating, r.season_games, r.wins, r.losses, r.draws,
      case when r.season_games >= public.placement_games()
        then rank() over (partition by r.game, r.season, (r.season_games >= public.placement_games()) order by r.rating desc)::integer end
    from public.ratings r
    where r.season <> cur and r.games > 0
    on conflict do nothing;
  update public.ratings set
    rating = round((rating + 1500) / 2.0)::integer,
    season = cur, season_games = 0, wins = 0, losses = 0, draws = 0, updated_at = now()
    where season <> cur;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.season_rollover() from public, anon, authenticated;
select cron.schedule('season-rollover', '5 15 * * *', 'select public.season_rollover()'); -- 매일 00:05 (한국 시간)

-- 레이팅 반영: 배치 중(이번 시즌 3판 전)에는 K=64, 그 뒤로 K=32. 사람마다 자기 K를 씁니다.
-- 2인·3인 이상 모두 같은 식: 최종 순위로 모든 상대와 1:1 승부를 본 것으로 치고(같은 순위는 무승부) K를 상대 수로 나눕니다.
-- (2인이면 예전 엘로와 같습니다.) AI 자리는 고정 점수로 계산하고 AI 점수는 바꾸지 않습니다.
create or replace function public.apply_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ids uuid[]; bl text[]; pl integer[]; rt integer[]; ks integer[]; dl integer[]; k integer; i integer; j integer;
  acc numeric; ones integer; w text; r integer; kk integer;
begin
  if not new.ranked or new.status <> 'over' or old.status = 'over' or new.rating_change is not null then
    return new;
  end if;
  k := new.seats;
  ids := (array[new.seat0, new.seat1, new.seat2, new.seat3])[1:k];
  bl := array[]::text[];
  for i in 1..k loop
    bl := bl || case when jsonb_typeof(new.bots) = 'array' then new.bots ->> (i - 1) end;
    if ids[i] is null and bl[i] is null then return new; end if; -- 빈 자리가 있으면 반영하지 않음
  end loop;
  -- 순위: 3인 이상은 result.places, 2인은 승자로
  if jsonb_typeof(new.result -> 'places') = 'array' then
    select array_agg(x::integer order by o) into pl from jsonb_array_elements_text(new.result -> 'places') with ordinality as t(x, o);
  elsif k = 2 then
    w := new.result ->> 'winner';
    pl := case when w = '0' then array[1, 2] when w = '1' then array[2, 1] else array[1, 1] end;
  else
    return new;
  end if;
  perform public.season_rollover();
  rt := array[]::integer[]; ks := array[]::integer[];
  for i in 1..k loop
    if bl[i] is not null then
      rt := rt || case bl[i] when 'easy' then 1300 when 'hard' then 1700 else 1500 end;
      ks := ks || 0;
    else
      insert into public.ratings (user_id, game) values (ids[i], new.game) on conflict do nothing;
      select rating, case when season_games < public.placement_games() then 64 else 32 end into r, kk
        from public.ratings where user_id = ids[i] and game = new.game for update;
      rt := rt || r; ks := ks || kk;
    end if;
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
    dl := dl || round(ks[i] * acc / (k - 1))::integer;
  end loop;
  for i in 1..k loop
    if bl[i] is null then
      update public.ratings set rating = rating + dl[i], games = games + 1, season_games = season_games + 1,
        wins = wins + (pl[i] = 1 and ones = 1)::int,
        draws = draws + (pl[i] = 1 and ones > 1)::int,
        losses = losses + (pl[i] > 1)::int,
        updated_at = now()
        where user_id = ids[i] and game = new.game;
    end if;
  end loop;
  new.rating_change := to_jsonb(dl);
  return new;
end;
$$;
revoke all on function public.apply_rating() from public, anon, authenticated;

-- 서버 함수용: 이번 시즌 내 레이팅과 판 수 (시즌이 바뀌었으면 먼저 넘깁니다)
create or replace function public.rank_status(p_user uuid, p_game text)
returns table (rating integer, season_games integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.season_rollover();
  return query select coalesce(max(r.rating), 1500)::integer, coalesce(max(r.season_games), 0)::integer
    from public.ratings r where r.user_id = p_user and r.game = p_game;
end;
$$;
revoke all on function public.rank_status(uuid, text) from public, anon, authenticated;

-- 차단한 사이인지 (운영 준비 작업이 진짜 함수를 만듭니다. 그쪽이 아직 없으면 임시로 늘 false)
do $$
begin
  if to_regprocedure('public.is_blocked_pair(uuid, uuid)') is null then
    create function public.is_blocked_pair(a uuid, b uuid) returns boolean
      language sql stable security definer set search_path = '' as 'select false';
    revoke all on function public.is_blocked_pair(uuid, uuid) from public, anon, authenticated;
  end if;
end;
$$;

-- 게임별 순위표: 이번 시즌, 배치를 마친 사람만
drop function public.leaderboard(text);
create function public.leaderboard(game_id text)
returns table (nickname text, rating integer, games integer, wins integer, losses integer, draws integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.nickname, r.rating, r.season_games, r.wins, r.losses, r.draws
  from public.ratings r join public.profiles p on p.id = r.user_id
  where r.game = game_id and r.season = public.current_season() and r.season_games >= public.placement_games()
  order by r.rating desc, r.season_games desc
  limit 50;
$$;
revoke all on function public.leaderboard(text) from public, anon;
grant execute on function public.leaderboard(text) to authenticated;

-- 전체 통합 순위표: 배치를 마친 게임들의 레이팅을 판 수로 가중 평균합니다
create or replace function public.leaderboard_all()
returns table (nickname text, rating integer, games integer, wins integer, losses integer, draws integer, game_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.nickname,
    round(sum(r.rating * r.season_games)::numeric / sum(r.season_games))::integer,
    sum(r.season_games)::integer, sum(r.wins)::integer, sum(r.losses)::integer, sum(r.draws)::integer, count(*)::integer
  from public.ratings r join public.profiles p on p.id = r.user_id
  where r.season = public.current_season() and r.season_games >= public.placement_games()
  group by p.id, p.nickname
  order by 2 desc, 3 desc
  limit 50;
$$;
revoke all on function public.leaderboard_all() from public, anon;
grant execute on function public.leaderboard_all() to authenticated;

-- 지난 시즌 순위표 (game_id가 null이면 통합)
create or replace function public.season_board(game_id text, season_id text)
returns table (nickname text, rating integer, games integer, wins integer, losses integer, draws integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.nickname, s.rating, s.games, s.wins, s.losses, s.draws
  from public.rating_seasons s join public.profiles p on p.id = s.user_id
  where s.game = game_id and s.season = season_id and s.rank is not null
  order by s.rank
  limit 50;
$$;
revoke all on function public.season_board(text, text) from public, anon;
grant execute on function public.season_board(text, text) to authenticated;

-- 기록이 남은 지난 시즌 목록 (최근 것부터)
create or replace function public.past_seasons(game_id text)
returns table (season text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct s.season from public.rating_seasons s where s.game = game_id and s.rank is not null order by 1 desc limit 8;
$$;
revoke all on function public.past_seasons(text) from public, anon;
grant execute on function public.past_seasons(text) to authenticated;

-- 연결 확인: 랭크전 중 좌석별로 서버 함수에 마지막으로 연락한 시각 (서버 함수만 씁니다)
create table public.match_presence (
  match_id uuid not null references public.matches (id) on delete cascade,
  seat smallint not null check (seat between 0 and 3),
  seen_at timestamptz not null default now(),
  primary key (match_id, seat)
);
alter table public.match_presence enable row level security; -- 정책 없음: 서버 함수만 사용

-- 랜덤 매칭: 비슷한 레이팅끼리, 직전 랭크전 상대는 빼고 짝을 짓습니다.
-- 범위는 처음 ±100이고, 둘 중 더 오래 기다린 사람의 대기 시간 10초마다 ±50씩 넓어집니다.
drop function public.try_pair(text, uuid, jsonb, integer, jsonb, integer, boolean);
create function public.try_pair(p_game text, p_user uuid, p_config jsonb, p_seed integer, p_time jsonb, p_size integer, p_rating_first boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  others uuid[]; ppl uuid[]; mid uuid; my_rating integer; my_wait numeric; last_opps uuid[];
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
  -- 대기열에 넣거나 살아 있음을 갱신합니다
  insert into public.match_queue (user_id, game, size) values (p_user, p_game, p_size)
    on conflict (user_id) do update
      set game = excluded.game,
          size = excluded.size,
          last_seen = now(),
          queued_at = case when public.match_queue.game = excluded.game and public.match_queue.size = excluded.size
            then public.match_queue.queued_at else now() end;
  select coalesce((select rating from public.ratings where user_id = p_user and game = p_game), 1500) into my_rating;
  select extract(epoch from now() - queued_at) into my_wait from public.match_queue where user_id = p_user;
  -- 직전 랭크전(이 게임, 사람과 둔 대국)에서 만난 사람들
  select array_remove(array_remove(array[m.seat0, m.seat1, m.seat2, m.seat3], p_user), null) into last_opps from public.matches m
    where m.game = p_game and m.ranked and m.status in ('playing', 'over') and m.bots is null
      and p_user in (m.seat0, m.seat1, m.seat2, m.seat3)
    order by m.created_at desc limit 1;
  select array_agg(user_id order by diff, queued_at) into others from (
    select q.user_id, q.queued_at, abs(coalesce(rt.rating, 1500) - my_rating) as diff
    from public.match_queue q
    left join public.ratings rt on rt.user_id = q.user_id and rt.game = p_game
    where q.game = p_game and q.size = p_size and q.user_id <> p_user and q.last_seen > now() - interval '25 seconds'
      and not (q.user_id = any(coalesce(last_opps, array[]::uuid[])))
      and not public.is_blocked_pair(p_user, q.user_id)
      and abs(coalesce(rt.rating, 1500) - my_rating)
          <= 100 + 50 * floor(greatest(my_wait, extract(epoch from now() - q.queued_at)) / 10)
    order by diff, q.queued_at
    limit p_size - 1
  ) t;
  if coalesce(array_length(others, 1), 0) < p_size - 1 then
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

-- 1분 확인 작업: 시간 초과에 더해, 랭크전에서 45초 넘게 연락이 없는 사람을 연결 끊김 패배로 끝냅니다.
-- (보통은 남아 있는 사람의 화면이 먼저 알아차려 서버 함수가 끝냅니다. 이것은 모두 떠났을 때의 대비책입니다)
create or replace function public.expire_matches()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record; n integer := 0; d timestamptz[]; lo integer; first_dl timestamptz; places jsonb; res jsonb; i integer; why text;
begin
  for r in
    select m.*, (
        select array[
          max(p.seen_at) filter (where p.seat = 0), max(p.seen_at) filter (where p.seat = 1),
          max(p.seen_at) filter (where p.seat = 2), max(p.seen_at) filter (where p.seat = 3)]
        from public.match_presence p where p.match_id = m.id
      ) as seen
    from public.matches m
    where m.status = 'playing' and (
      least(m.deadline0, m.deadline1, m.deadline2, m.deadline3) < now()
      or (m.ranked and exists (select 1 from public.match_presence p where p.match_id = m.id and p.seen_at < now() - interval '45 seconds'))
    )
    for update of m skip locked
  loop
    -- 누가 먼저 졌는지: 시간 마감과 (랭크전) 연결 끊김 시각(마지막 연락 + 45초) 중 가장 이른 것
    d := array[r.deadline0, r.deadline1, r.deadline2, r.deadline3];
    lo := null; first_dl := null; why := 'timeout';
    for i in 1..r.seats loop
      if d[i] is not null and d[i] < now() and (first_dl is null or d[i] < first_dl) then lo := i; first_dl := d[i]; why := 'timeout'; end if;
      if r.ranked and r.seen[i] is not null and r.seen[i] < now() - interval '45 seconds'
         and (first_dl is null or r.seen[i] + interval '45 seconds' < first_dl) then
        lo := i; first_dl := r.seen[i] + interval '45 seconds'; why := 'disconnect';
      end if;
    end loop;
    if lo is null then continue; end if;
    if r.seats = 2 then
      res := jsonb_build_object('winner', 2 - lo, 'reason', why);
    else
      res := case when jsonb_typeof(r.timeout_results) = 'array' then r.timeout_results -> (lo - 1) end;
      if res is null or jsonb_typeof(res -> 'places') <> 'array' then
        places := '[]'::jsonb;
        for i in 1..r.seats loop
          places := places || to_jsonb(case when i = lo then r.seats else 1 end);
        end loop;
        res := jsonb_build_object('winner', null, 'places', places, 'detail', jsonb_build_object('loser', lo - 1));
      end if;
      res := res || jsonb_build_object('reason', why);
    end if;
    update public.matches set
      status = 'over', result = res,
      deadline0 = null, deadline1 = null, deadline2 = null, deadline3 = null, updated_at = now()
    where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.expire_matches() from public, anon, authenticated;
