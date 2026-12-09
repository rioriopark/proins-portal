-- 연차 관리: 일정 달력에서 직원별 연차를 등록하고, 임금명세서의 남은 연차수에서 차감한다.
-- 운영 Supabase 와 데모 Supabase(proins-demo) 각각의 SQL Editor 에서 한 번씩 실행한다.
-- 여러 번 실행해도 안전하다.
--
-- 연차 규칙(화면 코드 src/lib/annualLeave.ts 에서 계산, DB 에는 사용 기록만 저장)
--   · 입사일부터 1년까지 연차 12일 + 여름휴가 3일 = 15일
--   · 이후 근속 2년마다 1일씩 증가
--   · 연차는 매년 1월 1일 초기화(1/1 기준 근속년수로 그해 연차수 결정), 입사일은 임금명세서의 입사일을 사용
--
-- 권한
--   · 보기: 본사(org_id='hq') 소속 직원 (서로의 연차 일정을 달력에서 확인)
--   · 등록·수정·삭제: 본사 직원 본인의 연차, 또는 임금명세서 관리 권한자(본사 소속이면서
--     관리자 역할이거나 'wage_statement' 개별 권한)는 본사 직원 누구의 연차든

create table if not exists annual_leaves (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  start_date date not null,
  end_date date,                                   -- 여러 날 연차의 마지막 날(하루·반차는 null)
  leave_type text not null default 'full' check (leave_type in ('full', 'am', 'pm')), -- 종일 / 오전반차 / 오후반차
  memo text not null default '',
  created_by uuid default auth.uid() references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check (leave_type = 'full' or end_date is null)
);

create index if not exists annual_leaves_profile_idx on annual_leaves (profile_id, start_date);

create or replace function can_manage_leaves() returns boolean
  language sql stable security definer set search_path = public
  as $$ select my_org() = 'hq' and (my_role() <> 'agent' or has_menu_permission('wage_statement')) $$;

-- 대상 직원이 본사 소속인가
create or replace function is_hq_profile(pid uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists(select 1 from profiles where id = pid and org_id = 'hq') $$;

alter table annual_leaves enable row level security;

drop policy if exists "annual_leaves_select" on annual_leaves;
create policy "annual_leaves_select" on annual_leaves
  for select to authenticated
  using (profile_id = auth.uid() or my_org() = 'hq');

drop policy if exists "annual_leaves_write" on annual_leaves;
create policy "annual_leaves_write" on annual_leaves
  for all to authenticated
  using ((my_org() = 'hq' and profile_id = auth.uid()) or can_manage_leaves())
  with check (is_hq_profile(profile_id) and ((my_org() = 'hq' and profile_id = auth.uid()) or can_manage_leaves()));
