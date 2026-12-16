-- 공개 방: 게임 로비의 방 목록에 보입니다. 비공개 방은 방 코드로만 들어옵니다.
alter table public.matches add column is_public boolean not null default false;
create index matches_open_rooms_idx on public.matches (game, created_at desc) where status = 'waiting' and is_public and seat1 is null;

-- 방 목록: 대국 설정·시드 같은 내부 정보는 빼고 필요한 것만 돌려줍니다.
create or replace function public.list_open_rooms(game_id text)
returns table (id uuid, code text, host text, config jsonb, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.invite_code, p.nickname, m.config - 'first', m.created_at
  from public.matches m
  join public.profiles p on p.id = m.seat0
  where m.game = game_id and m.status = 'waiting' and m.is_public and m.seat1 is null
    and m.created_at > now() - interval '6 hours'
  order by m.created_at desc
  limit 50;
$$;
revoke all on function public.list_open_rooms(text) from public;
grant execute on function public.list_open_rooms(text) to authenticated;
