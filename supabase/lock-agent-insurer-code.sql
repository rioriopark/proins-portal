-- 위촉직 설계사(본사 소속이 아닌 agent)는 보험사별 개인사번(agent_insurer_codes.code)을 등록·수정·삭제할 수 없다.
-- RLS(agent_insurer_codes_scope)는 행 단위라 본인 행 전체를 허용하므로, 컬럼 단위 제한은 트리거로 건다.
-- 비밀번호/인증번호(code_auth)는 계속 본인이 수정할 수 있다. 서비스 키(auth.uid() 없음)로 실행되는 작업은 제한하지 않는다.
create or replace function guard_agent_insurer_code() returns trigger
  language plpgsql security definer set search_path = public
as $$
begin
  if my_role() = 'agent' and my_org() <> 'hq' then
    if tg_op = 'INSERT' and coalesce(new.code, '') <> '' then
      raise exception '개인사번은 본사에서만 등록할 수 있습니다.';
    elsif tg_op = 'UPDATE' and new.code is distinct from old.code then
      raise exception '개인사번은 본사에서만 수정할 수 있습니다.';
    elsif tg_op = 'DELETE' and coalesce(old.code, '') <> '' then
      raise exception '개인사번은 본사에서만 삭제할 수 있습니다.';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

drop trigger if exists guard_agent_insurer_code on agent_insurer_codes;
create trigger guard_agent_insurer_code
  before insert or update or delete on agent_insurer_codes
  for each row execute function guard_agent_insurer_code();
