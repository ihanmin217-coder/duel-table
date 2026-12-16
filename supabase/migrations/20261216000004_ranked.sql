-- 랭크전: 랜덤 매칭으로 만든 대국만 레이팅에 반영합니다 (친구 방·비동기 대국은 반영하지 않음).
alter table public.matches add column ranked boolean not null default false;
alter table public.matches add column rating_change jsonb;  -- [0번 좌석 변화, 1번 좌석 변화]

-- 게임별 레이팅 (엘로, 처음 1500)
create table public.ratings (
  user_id uuid not null references auth.users (id) on delete cascade,
  game text not null,
  rating integer not null default 1500,
  games integer not null default 0,
  wins integer not null default 0,
  losses integer not null default 0,
  draws integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, game)
);
create index ratings_board_idx on public.ratings (game, rating desc);
alter table public.ratings enable row level security;
create policy "ratings: 로그인한 사람은 볼 수 있음" on public.ratings for select to authenticated using (true);

-- 랭크전이 끝나는 순간 두 사람의 점수를 고칩니다 (K=32). 한 번만 반영됩니다.
create or replace function public.apply_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r0 integer; r1 integer; e0 numeric; s0 numeric; d0 integer; d1 integer; w text;
begin
  if not new.ranked or new.status <> 'over' or old.status = 'over' or new.rating_change is not null
     or new.seat0 is null or new.seat1 is null then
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
create trigger on_match_over_rating before update on public.matches
  for each row execute function public.apply_rating();

-- 랜덤 매칭 대기열. 화면이 10초마다 다시 불러 살아 있음을 알립니다.
create table public.match_queue (
  user_id uuid primary key references auth.users (id) on delete cascade,
  game text not null,
  queued_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
alter table public.match_queue enable row level security; -- 정책 없음: 서버 함수만 사용

-- 같은 게임을 기다리는 사람이 있으면 바로 대국을 만들고, 없으면 대기열에 넣습니다.
-- 서버 함수(service role)만 부릅니다. 동시에 불려도 한 사람이 두 대국에 묶이지 않도록 잠급니다.
create or replace function public.try_pair(p_game text, p_user uuid, p_config jsonb, p_seed integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  opp uuid; mid uuid;
begin
  perform pg_advisory_xact_lock(hashtext('match_queue:' || p_game));
  -- 방금 다른 사람이 나와 짝을 지었다면 그 대국으로 보냅니다
  select m.id into mid from public.matches m
    where m.game = p_game and m.ranked and m.status = 'playing' and p_user in (m.seat0, m.seat1)
      and m.created_at > now() - interval '60 seconds'
    order by m.created_at desc limit 1;
  if mid is not null then
    delete from public.match_queue where user_id = p_user;
    return mid;
  end if;
  select q.user_id into opp from public.match_queue q
    where q.game = p_game and q.user_id <> p_user and q.last_seen > now() - interval '25 seconds'
    order by q.queued_at limit 1;
  if opp is null then
    insert into public.match_queue (user_id, game) values (p_user, p_game)
      on conflict (user_id) do update
        set game = excluded.game,
            last_seen = now(),
            queued_at = case when public.match_queue.game = excluded.game then public.match_queue.queued_at else now() end;
    return null;
  end if;
  delete from public.match_queue where user_id in (opp, p_user);
  insert into public.matches (game, config, seed, seat0, seat1, status, ranked, created_by)
    values (p_game, p_config, p_seed, opp, p_user, 'playing', true, opp)
    returning id into mid;
  return mid;
end;
$$;
revoke all on function public.try_pair(text, uuid, jsonb, integer) from public, anon, authenticated;

-- 순위표: 닉네임과 점수만
create or replace function public.leaderboard(game_id text)
returns table (nickname text, rating integer, games integer, wins integer, losses integer, draws integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.nickname, r.rating, r.games, r.wins, r.losses, r.draws
  from public.ratings r join public.profiles p on p.id = r.user_id
  where r.game = game_id and r.games > 0
  order by r.rating desc, r.games desc
  limit 20;
$$;
revoke all on function public.leaderboard(text) from public, anon;
grant execute on function public.leaderboard(text) to authenticated;
