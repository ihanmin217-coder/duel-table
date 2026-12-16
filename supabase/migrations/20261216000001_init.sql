-- duel-table 첫 스키마: 프로필, 대국, 수순
-- 원칙: 판정은 서버 함수(match)만 합니다. 브라우저는 대국과 수순을 직접 쓰지 못하고,
--       수순(숨겨진 정보 포함)은 읽지도 못합니다. 화면은 서버 함수가 돌려주는 view만 받습니다.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null check (char_length(nickname) between 2 and 16),
  -- 가입 때 "만 14세 이상입니다"를 확인한 시각 (기획: 만 14세 이상만 가입)
  age_confirmed_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "profiles: 로그인한 사람은 닉네임을 볼 수 있음" on public.profiles
  for select to authenticated using (true);
create policy "profiles: 내 프로필 만들기" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles: 내 프로필 고치기" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  game text not null,
  config jsonb not null,
  seed integer not null,
  seat0 uuid references auth.users (id) on delete set null,
  seat1 uuid references auth.users (id) on delete set null,
  invite_code text unique,
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'over', 'cancelled')),
  result jsonb,
  move_count integer not null default 0,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index matches_seat0_idx on public.matches (seat0);
create index matches_seat1_idx on public.matches (seat1);
create index matches_created_by_idx on public.matches (created_by);
alter table public.matches enable row level security;
-- 대국 줄(상태·수 개수)은 참가자만 읽을 수 있습니다. 실시간 알림도 이 규칙을 따릅니다.
create policy "matches: 참가자만 읽기" on public.matches
  for select to authenticated
  using ((select auth.uid()) in (seat0, seat1, created_by));

create table public.match_moves (
  match_id uuid not null references public.matches (id) on delete cascade,
  n integer not null,
  seat integer not null check (seat in (0, 1)),
  move jsonb not null,
  created_at timestamptz not null default now(),
  primary key (match_id, n)
);
-- 정책 없음: 브라우저에서는 읽기·쓰기 모두 불가 (서버 함수만 접근)
alter table public.match_moves enable row level security;

-- 수가 둬지면 참가자 화면이 새로 불러오도록 matches 변경을 실시간으로 보냅니다.
alter publication supabase_realtime add table public.matches;
