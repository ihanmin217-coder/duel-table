-- 내 차례 알림(웹 푸시·이메일)과 휴가 모드. 비동기 대국에만 적용합니다.

-- 서버끼리만 쓰는 값(웹 푸시 VAPID 키, 알림 함수 호출 토큰). 정책이 없어 브라우저에서는 읽을 수 없습니다.
create table public.app_secrets (name text primary key, value text not null);
alter table public.app_secrets enable row level security;

-- 사용자 설정: 이메일 알림, 휴가. 바꾸는 것은 아래 함수로만 합니다.
create table public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  notify_email boolean not null default false,
  vacation_until timestamptz,
  vacation_year integer,
  vacation_days_used integer not null default 0
);
alter table public.user_settings enable row level security;
create policy "user_settings: 내 설정 보기" on public.user_settings for select to authenticated using ((select auth.uid()) = user_id);

-- 웹 푸시 구독 (기기·브라우저마다 하나)
create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "push: 내 구독 보기" on public.push_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
create policy "push: 내 구독 추가" on public.push_subscriptions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "push: 내 구독 삭제" on public.push_subscriptions for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.set_notify_email(on_off boolean)
returns void language sql security definer set search_path = '' as $$
  insert into public.user_settings (user_id, notify_email) values ((select auth.uid()), on_off)
  on conflict (user_id) do update set notify_email = excluded.notify_email;
$$;
revoke all on function public.set_notify_email(boolean) from public, anon;
grant execute on function public.set_notify_email(boolean) to authenticated;

-- 휴가: 한 번에 1~14일, 1년에 모두 30일까지. 0일을 주면 휴가를 끝냅니다.
-- 휴가 중에는 내 차례인 비동기 대국의 마감이 '휴가 끝 + 한 수 시간'까지 늘어납니다.
create or replace function public.set_vacation(days integer)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  s public.user_settings;
  yr integer := extract(year from now() at time zone 'Asia/Seoul')::integer;
  used integer;
  until_ts timestamptz;
begin
  if me is null then raise exception 'login'; end if;
  if days < 0 or days > 14 then raise exception 'vacation_range'; end if;
  insert into public.user_settings (user_id) values (me) on conflict do nothing;
  select * into s from public.user_settings where user_id = me for update;
  used := case when s.vacation_year = yr then s.vacation_days_used else 0 end;
  if days = 0 then
    -- 일찍 끝내도 늘어난 마감은 그대로라서, 쓴 휴가일은 돌려주지 않습니다
    update public.user_settings set vacation_until = null where user_id = me;
    return null;
  end if;
  if s.vacation_until is not null and s.vacation_until > now() then raise exception 'vacation_active'; end if;
  if used + days > 30 then raise exception 'vacation_budget'; end if;
  until_ts := now() + make_interval(days => days);
  update public.user_settings set vacation_until = until_ts, vacation_year = yr, vacation_days_used = used + days where user_id = me;
  -- 지금 내 차례인 비동기 대국의 마감을 늘립니다
  update public.matches m set
    deadline0 = case when m.seat0 = me and m.deadline0 is not null
      then greatest(m.deadline0, until_ts + make_interval(hours => (m.time_control ->> 'hours')::integer)) else m.deadline0 end,
    deadline1 = case when m.seat1 = me and m.deadline1 is not null
      then greatest(m.deadline1, until_ts + make_interval(hours => (m.time_control ->> 'hours')::integer)) else m.deadline1 end,
    updated_at = now()
  where m.status = 'playing' and m.time_control ->> 'kind' = 'async' and me in (m.seat0, m.seat1);
  return until_ts;
end;
$$;
revoke all on function public.set_vacation(integer) from public, anon;
grant execute on function public.set_vacation(integer) to authenticated;

-- 대국 참가자가 휴가 중인지 (상대 화면에 표시)
create or replace function public.match_vacations(match_id uuid)
returns table (seat integer, vacation_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.seat, s.vacation_until
  from public.matches m
  cross join lateral (values (0, m.seat0), (1, m.seat1)) as x(seat, uid)
  join public.user_settings s on s.user_id = x.uid
  where m.id = match_id and (select auth.uid()) in (m.seat0, m.seat1)
    and s.vacation_until > now();
$$;
revoke all on function public.match_vacations(uuid) from public, anon;
grant execute on function public.match_vacations(uuid) to authenticated;

-- 비동기 대국에서 새 차례가 시작될 때: 휴가 중이면 마감을 늘립니다
alter table public.matches add column reminded jsonb not null default '[false,false]';
create or replace function public.async_turn_adjust()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v timestamptz; h integer;
begin
  if new.status <> 'playing' or new.time_control ->> 'kind' <> 'async' then return new; end if;
  h := (new.time_control ->> 'hours')::integer;
  if new.deadline0 is not null and new.deadline0 is distinct from old.deadline0 then
    select vacation_until into v from public.user_settings where user_id = new.seat0 and vacation_until > now();
    if v is not null then new.deadline0 := greatest(new.deadline0, v + make_interval(hours => h)); end if;
    new.reminded := jsonb_set(new.reminded, '{0}', 'false');
  end if;
  if new.deadline1 is not null and new.deadline1 is distinct from old.deadline1 then
    select vacation_until into v from public.user_settings where user_id = new.seat1 and vacation_until > now();
    if v is not null then new.deadline1 := greatest(new.deadline1, v + make_interval(hours => h)); end if;
    new.reminded := jsonb_set(new.reminded, '{1}', 'false');
  end if;
  return new;
end;
$$;
revoke all on function public.async_turn_adjust() from public, anon, authenticated;
create trigger async_turn_adjust before update on public.matches
  for each row execute function public.async_turn_adjust();

-- 알림 보내기: 서버 함수 notify를 부릅니다 (pg_net)
create extension if not exists pg_net with schema extensions;
create or replace function public.send_notify(p_match uuid, p_seat integer, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://tumamlcgwyltywybtijx.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-notify-token', (select value from public.app_secrets where name = 'notify_token')),
    body := jsonb_build_object('match_id', p_match, 'seat', p_seat, 'kind', p_kind)
  );
end;
$$;
revoke all on function public.send_notify(uuid, integer, text) from public, anon, authenticated;

-- 새 차례가 시작되면 그 사람에게 알립니다 (비동기 대국만)
create or replace function public.async_turn_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'playing' or new.time_control ->> 'kind' <> 'async' then return null; end if;
  if new.deadline0 is not null and new.deadline0 is distinct from old.deadline0 and old.deadline0 is null then
    perform public.send_notify(new.id, 0, 'turn');
  end if;
  if new.deadline1 is not null and new.deadline1 is distinct from old.deadline1 and old.deadline1 is null then
    perform public.send_notify(new.id, 1, 'turn');
  end if;
  return null;
end;
$$;
revoke all on function public.async_turn_notify() from public, anon, authenticated;
create trigger async_turn_notify after update on public.matches
  for each row execute function public.async_turn_notify();

-- 마감 3시간 전 한 번 더 알립니다 (15분마다 확인)
create or replace function public.async_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select id, deadline0, deadline1, reminded from public.matches
    where status = 'playing' and time_control ->> 'kind' = 'async'
      and (deadline0 < now() + interval '3 hours' or deadline1 < now() + interval '3 hours')
  loop
    if r.deadline0 < now() + interval '3 hours' and not (r.reminded ->> 0)::boolean then
      perform public.send_notify(r.id, 0, 'reminder'); n := n + 1;
      update public.matches set reminded = jsonb_set(reminded, '{0}', 'true') where id = r.id;
    end if;
    if r.deadline1 < now() + interval '3 hours' and not (r.reminded ->> 1)::boolean then
      perform public.send_notify(r.id, 1, 'reminder'); n := n + 1;
      update public.matches set reminded = jsonb_set(reminded, '{1}', 'true') where id = r.id;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.async_reminders() from public, anon, authenticated;
select cron.schedule('async-reminders', '*/15 * * * *', 'select public.async_reminders()');
