-- 닉네임 중복 방지: 대소문자와 앞뒤 공백을 무시하고 하나만
create unique index profiles_nickname_unique on public.profiles (lower(btrim(nickname)));

-- 가입 화면에서 쓰기 전에 확인 (로그인 전에도 호출 가능)
create or replace function public.nickname_available(name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select char_length(btrim(name)) between 2 and 16
     and not exists (select 1 from public.profiles p where lower(btrim(p.nickname)) = lower(btrim(name)));
$$;
revoke all on function public.nickname_available(text) from public;
grant execute on function public.nickname_available(text) to anon, authenticated;

-- 회원가입 때 넣은 닉네임·만 14세 확인으로 프로필을 바로 만듭니다.
-- 닉네임이 겹치면 가입 자체가 실패합니다(화면에서 미리 확인하므로 드묾).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.raw_user_meta_data ? 'nickname' and coalesce((new.raw_user_meta_data ->> 'age_confirmed')::boolean, false) then
    insert into public.profiles (id, nickname, age_confirmed_at)
    values (new.id, btrim(new.raw_user_meta_data ->> 'nickname'), now());
  end if;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
