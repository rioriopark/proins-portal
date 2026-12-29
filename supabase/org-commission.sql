-- 하부조직 수수료 (지점장 관리수수료·성과수수료)
-- 운영 Supabase SQL Editor 에서 통째로 한 번 실행한다. 여러 번 실행해도 안전하다.
-- 기존 명세서 금액은 바꾸지 않는다(명세서에서 '지급률 자동계산' 후 저장해야 반영된다).

-- 1) 명세서에 하부조직 성과수수료 칸 추가 (관리수수료는 기존 mgmt_fee 를 쓴다)
alter table statements add column if not exists org_performance numeric default 0;

-- 2) 본사관리자가 아니어도 수수료명세서 권한이 있는 본사 직원은 명세서 관련 지정 여부를 읽을 수 있게 한다.
--    (읽지 못하면 지점장 명세서를 자동계산할 때 하부조직 수수료가 빠진다. 지정·해제는 여전히 본사관리자 전용)
drop policy if exists "menu_permissions_select_statement" on menu_permissions;
create policy "menu_permissions_select_statement" on menu_permissions
  for select using (
    menu_key in ('org_commission', 'view_general_performance')
    and my_org() = 'hq'
    and has_menu_permission('statement')
  );
notify pgrst, 'reload schema';
