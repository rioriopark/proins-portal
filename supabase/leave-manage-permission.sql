-- 일정 달력: 다른 본사 직원의 연차를 등록할 수 있는 개별 권한(menu_key='schedule_leaves') 추가
-- annual-leaves.sql 실행 후, 운영 Supabase 와 데모 Supabase(proins-demo) 각각의 SQL Editor 에서 한 번씩 실행한다.
-- 여러 번 실행해도 안전하다.
--
-- 연차 등록·수정·삭제 가능
--   · 본사 직원 본인의 연차
--   · 임금명세서 관리 권한자(본사 소속이면서 관리자 역할이거나 'wage_statement' 권한)
--   · 본사 소속이면서 'schedule_leaves' 권한을 받은 사람 (조직관리 > 일정 달력 등록 권한 > 연차 등록)

create or replace function can_manage_leaves() returns boolean
  language sql stable security definer set search_path = public
  as $$
    select my_org() = 'hq'
      and (my_role() <> 'agent' or has_menu_permission('wage_statement') or has_menu_permission('schedule_leaves'))
  $$;
