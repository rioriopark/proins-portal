-- 조직관리 개별 권한 (menu_permissions.menu_key = 'orgs')
-- 운영 Supabase 와 데모 Supabase(proins-demo) 각각의 SQL Editor 에서 한 번씩 실행한다.
-- 여러 번 실행해도 안전하다.
--
-- 본사관리자(hq_admin)가 아닌 담당자(agent)에게 조직관리 화면의 수정 권한만 따로 줄 수 있게 한다.
-- 권한을 받은 사람이 할 수 있는 것:
--   · 조직 추가/삭제/이동/순서 변경
--   · 직원(본사관리자 제외)의 직급·지급률·일반성과율·소속·순서 수정, 담당자 초대장 관리
-- 권한 상승을 막기 위해 계속 막히는 것 (아래 트리거와 api/admin-*.ts 에서 강제):
--   · 누구의 역할(role)도 바꿀 수 없음 — 역할 변경은 hq_admin 전용
--   · 본인의 지급률·일반성과율·소속은 바꿀 수 없음
--   · 본사관리자 계정은 수정할 수 없음
--   · 관리자급 역할로 초대할 수 없음, 메뉴권한(menu_permissions) 부여 불가

-- 1) 조직 쓰기
drop policy if exists "orgs_write_org_manage" on organizations;
create policy "orgs_write_org_manage" on organizations
  for all using (has_menu_permission('orgs')) with check (has_menu_permission('orgs'));

-- 2) 직원 정보 수정 (본사 소속이면 이미 전체 조회 가능)
drop policy if exists "profiles_update_org_manage" on profiles;
create policy "profiles_update_org_manage" on profiles
  for update using (has_menu_permission('orgs')) with check (has_menu_permission('orgs'));

-- 3) 초대장: 담당자(agent) 역할로만
drop policy if exists "invites_org_manage" on pending_invites;
create policy "invites_org_manage" on pending_invites
  for all using (has_menu_permission('orgs'))
  with check (has_menu_permission('orgs') and role = 'agent');

-- 4) 권한 상승 차단 트리거
--    로그인한 사용자(auth.uid() 가 있는 요청)가 본사관리자가 아니면:
--    역할 변경 금지, 본인 지급률·일반성과율·소속 변경 금지, 다른 본사관리자 행 수정 금지.
--    SQL Editor 나 서버(service role) 요청은 auth.uid() 가 없으므로 영향을 받지 않는다.
create or replace function guard_profile_privileged_columns() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or my_role() = 'hq_admin' then
    return new;
  end if;
  if new.role is distinct from old.role then
    raise exception '역할 변경은 본사관리자만 할 수 있습니다.';
  end if;
  if old.id = auth.uid() and (
       new.rate_long is distinct from old.rate_long
    or new.rate_general is distinct from old.rate_general
    or new.general_performance_rate is distinct from old.general_performance_rate
    or new.org_id is distinct from old.org_id
  ) then
    raise exception '본인의 지급률·소속은 본인이 수정할 수 없습니다.';
  end if;
  if old.role = 'hq_admin' and old.id <> auth.uid() then
    raise exception '본사관리자 계정은 본사관리자만 수정할 수 있습니다.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_privileged_columns on profiles;
create trigger guard_profile_privileged_columns
  before update on profiles
  for each row execute function guard_profile_privileged_columns();
