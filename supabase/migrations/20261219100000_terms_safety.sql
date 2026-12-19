-- 운영 준비: 약관 동의 기록, 차단, 신고, 운영자 이용 제한, 회원 탈퇴 대비

-- 1) 약관·개인정보처리방침 동의 기록 (버전은 화면의 TERMS_VERSION과 같아야 합니다)
alter table public.profiles add column terms_version text;
alter table public.profiles add column terms_agreed_at timestamptz;

-- 가입 때 넣은 닉네임·만 14세 확인·약관 동의로 프로필을 바로 만듭니다.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.raw_user_meta_data ? 'nickname' and coalesce((new.raw_user_meta_data ->> 'age_confirmed')::boolean, false) then
    insert into public.profiles (id, nickname, age_confirmed_at, terms_version, terms_agreed_at)
    values (
      new.id, btrim(new.raw_user_meta_data ->> 'nickname'), now(),
      nullif(new.raw_user_meta_data ->> 'terms_version', ''),
      case when new.raw_user_meta_data ? 'terms_version' then now() end
    );
  end if;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- 이미 가입한 사람이 새 약관에 동의할 때
create or replace function public.agree_terms(version text)
returns void language sql security definer set search_path = '' as $$
  update public.profiles set terms_version = version, terms_agreed_at = now() where id = (select auth.uid());
$$;
revoke all on function public.agree_terms(text) from public, anon;
grant execute on function public.agree_terms(text) to authenticated;

-- 2) 차단: 차단한 사이는 서로의 방에 들어갈 수 없고, 랭크 매칭에서도 붙지 않습니다
--    차단하기는 서버 함수 match(action 'block')가 대국의 좌석으로 상대를 찾아 넣습니다. 풀기는 화면에서 바로 합니다.
create table public.blocks (
  blocker uuid not null references auth.users (id) on delete cascade,
  blocked uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index blocks_blocked_idx on public.blocks (blocked);
alter table public.blocks enable row level security;
-- 내가 누구를 차단했는지만 볼 수 있습니다 (누가 나를 차단했는지는 알 수 없음)
create policy "blocks: 내 차단 목록 보기" on public.blocks for select to authenticated using ((select auth.uid()) = blocker);
create policy "blocks: 차단 풀기" on public.blocks for delete to authenticated using ((select auth.uid()) = blocker);

-- 둘 중 한 사람이라도 상대를 차단했는지 (서버 함수와 랭크 매칭용)
create or replace function public.is_blocked_pair(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;
revoke all on function public.is_blocked_pair(uuid, uuid) from public, anon, authenticated;

-- 내 차단 목록 (닉네임과 함께)
create or replace function public.my_blocks()
returns table (user_id uuid, nickname text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.blocked, p.nickname, b.created_at
  from public.blocks b left join public.profiles p on p.id = b.blocked
  where b.blocker = (select auth.uid())
  order by b.created_at desc;
$$;
revoke all on function public.my_blocks() from public, anon;
grant execute on function public.my_blocks() to authenticated;

-- 3) 신고: 운영자가 Supabase 대시보드의 reports 표에서 확인하고 status를 바꿉니다
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid references auth.users (id) on delete set null,
  target uuid references auth.users (id) on delete set null,
  -- 신고 당시 닉네임 (탈퇴해도 무엇을 신고했는지 남도록)
  target_nickname text,
  match_id uuid references public.matches (id) on delete set null,
  reason text not null check (reason in ('nickname', 'manners', 'cheating', 'other')),
  detail text check (char_length(detail) <= 500),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  admin_note text,
  created_at timestamptz not null default now()
);
create index reports_open_idx on public.reports (created_at desc) where status = 'open';
create unique index reports_once_idx on public.reports (reporter, target, coalesce(match_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.reports enable row level security;
-- 정책 없음: 신고는 서버 함수 match(action 'report')만 넣습니다. 화면에는 상대의 계정 id가 오지 않기 때문입니다.
-- 같은 대국에서 같은 사람을 두 번 신고하면 무시하고, 하루 20건까지 받습니다.

-- 4) 운영자 이용 제한: 운영자가 대시보드에서 줄을 넣습니다. until이 비어 있으면 영구 정지
create table public.restrictions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  until timestamptz,
  reason text,
  created_at timestamptz not null default now()
);
alter table public.restrictions enable row level security;
create policy "restrictions: 내 제한 보기" on public.restrictions for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.is_restricted(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.restrictions where user_id = u and (until is null or until > now()));
$$;
revoke all on function public.is_restricted(uuid) from public, anon, authenticated;

-- 5) 회원 탈퇴: 탈퇴한 사람이 만든 방이 지워져 상대의 전적·다시보기까지 사라지지 않도록 합니다
alter table public.matches alter column created_by drop not null;
alter table public.matches drop constraint matches_created_by_fkey;
alter table public.matches add constraint matches_created_by_fkey
  foreign key (created_by) references auth.users (id) on delete set null;
