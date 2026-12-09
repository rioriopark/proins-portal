-- 일정 달력 (업무지원 > 일정 달력)
-- 운영 Supabase 와 데모 Supabase(proins-demo) 각각의 SQL Editor 에서 한 번씩 실행한다.
-- 여러 번 실행해도 안전하다.
--
-- 공개 범위
--   · private(개인): 등록한 본인만 보고 수정·삭제한다. 로그인한 직원 누구나 만들 수 있다.
--   · shared(전체): 로그인한 모든 직원이 본다. 등록·수정·삭제는 본사관리자(hq_admin) 또는
--     조직관리에서 '일정 달력' 개별 권한(menu_permissions.menu_key = 'schedule')을 받은 사람만.
-- 반복
--   · none / monthly(매월 같은 날, 그 달에 없는 날짜면 말일) / yearly(매년 같은 월·일)
--   · repeat_until 까지만 반복(비우면 계속)
-- 공휴일은 DB 가 아니라 화면 코드(src/lib/holidays.ts)에 연도별로 들어 있다.

create table if not exists schedule_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private', 'shared')),
  title text not null,
  memo text not null default '',
  start_date date not null,
  end_date date,                       -- 여러 날 일정의 마지막 날(하루짜리는 null)
  event_time text not null default '', -- 'HH:MM' 또는 빈 값(종일)
  repeat text not null default 'none' check (repeat in ('none', 'monthly', 'yearly')),
  repeat_until date,
  color text not null default 'slate',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

create index if not exists schedule_events_owner_idx on schedule_events (owner_id);
create index if not exists schedule_events_start_idx on schedule_events (start_date);

-- 전체 일정 관리 권한
create or replace function can_manage_shared_schedule() returns boolean
  language sql stable security definer set search_path = public
  as $$ select my_role() = 'hq_admin' or has_menu_permission('schedule') $$;

alter table schedule_events enable row level security;

drop policy if exists "schedule_events_select" on schedule_events;
create policy "schedule_events_select" on schedule_events
  for select to authenticated
  using (owner_id = auth.uid() or visibility = 'shared');

drop policy if exists "schedule_events_insert" on schedule_events;
create policy "schedule_events_insert" on schedule_events
  for insert to authenticated
  with check (owner_id = auth.uid() and (visibility = 'private' or can_manage_shared_schedule()));

-- 개인 일정은 본인만, 전체 일정은 관리 권한자만 수정·삭제
drop policy if exists "schedule_events_update" on schedule_events;
create policy "schedule_events_update" on schedule_events
  for update to authenticated
  using ((visibility = 'private' and owner_id = auth.uid()) or (visibility = 'shared' and can_manage_shared_schedule()))
  with check ((visibility = 'private' and owner_id = auth.uid()) or (visibility = 'shared' and can_manage_shared_schedule()));

drop policy if exists "schedule_events_delete" on schedule_events;
create policy "schedule_events_delete" on schedule_events
  for delete to authenticated
  using ((visibility = 'private' and owner_id = auth.uid()) or (visibility = 'shared' and can_manage_shared_schedule()));
