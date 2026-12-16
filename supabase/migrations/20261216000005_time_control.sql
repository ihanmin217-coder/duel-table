-- 시간 제한과 비동기 대국.
-- 시간 규칙: {"kind":"none"} | {"kind":"move","sec":30|60} | {"kind":"total","sec":180|600} | {"kind":"async","hours":12|24|72}
alter table public.matches add column time_control jsonb not null default '{"kind":"none"}';
alter table public.matches add column clock jsonb;           -- 좌석별 차례 시작 시각, 남은 시간 (서버 함수가 관리)
alter table public.matches add column deadline0 timestamptz; -- 이번 차례 마감 시각
alter table public.matches add column deadline1 timestamptz;
create index matches_deadline_idx on public.matches (least(deadline0, deadline1)) where status = 'playing';

-- 방 목록에 시간 규칙도 보여 줍니다 (반환 형식이 바뀌어 다시 만듭니다)
drop function public.list_open_rooms(text);
create function public.list_open_rooms(game_id text)
returns table (id uuid, code text, host text, config jsonb, time_control jsonb, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.invite_code, p.nickname, m.config - 'first', m.time_control, m.created_at
  from public.matches m
  join public.profiles p on p.id = m.seat0
  where m.game = game_id and m.status = 'waiting' and m.is_public and m.seat1 is null
    and m.created_at > now() - interval '6 hours'
  order by m.created_at desc
  limit 50;
$$;
revoke all on function public.list_open_rooms(text) from public, anon;
grant execute on function public.list_open_rooms(text) to authenticated;

-- 랜덤 매칭: 시간 규칙을 받아 대국을 만듭니다 (시계는 서버 함수가 처음 열 때 겁니다)
drop function public.try_pair(text, uuid, jsonb, integer);
create function public.try_pair(p_game text, p_user uuid, p_config jsonb, p_seed integer, p_time jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  opp uuid; mid uuid;
begin
  perform pg_advisory_xact_lock(hashtext('match_queue:' || p_game));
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
  insert into public.matches (game, config, seed, seat0, seat1, status, ranked, time_control, created_by)
    values (p_game, p_config, p_seed, opp, p_user, 'playing', true, p_time, opp)
    returning id into mid;
  return mid;
end;
$$;
revoke all on function public.try_pair(text, uuid, jsonb, integer, jsonb) from public, anon, authenticated;

-- 마감을 넘긴 대국을 시간 초과로 끝냅니다. 둘 다 넘겼으면 먼저 넘긴 사람이 집니다.
-- 두 사람 모두 화면을 닫아 둔 비동기 대국도 끝나도록 1분마다 돌립니다.
create or replace function public.expire_matches()
returns integer
language sql
security definer
set search_path = ''
as $$
  with done as (
    update public.matches set
      status = 'over',
      result = jsonb_build_object(
        'winner', case
          when deadline1 is null or deadline0 < deadline1 then to_jsonb(1)
          when deadline0 is null or deadline1 < deadline0 then to_jsonb(0)
          else 'null'::jsonb end,
        'reason', 'timeout'),
      deadline0 = null,
      deadline1 = null,
      updated_at = now()
    where status = 'playing' and least(deadline0, deadline1) < now()
    returning 1
  )
  select count(*)::integer from done;
$$;
revoke all on function public.expire_matches() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('expire-matches', '* * * * *', 'select public.expire_matches()');
