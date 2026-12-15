-- 일정 달력: 모든 본사 직원이 서로의 남은 연차를 볼 수 있게, 본사 직원의 입사일만 돌려주는 함수
-- annual-leaves.sql 실행 후, 운영 Supabase 와 데모 Supabase(proins-demo) 각각의 SQL Editor 에서 한 번씩 실행한다.
-- 여러 번 실행해도 안전하다.
--
-- 입사일은 임금명세서(wage_statements)에 있어 본인·관리자만 조회된다. 그 정책은 그대로 두고
-- 급여 항목 없이 직원 id 와 입사일(가장 최근 명세서 기준)만, 본사(org_id='hq') 소속 사용자에게만 돌려준다.

create or replace function hq_hire_dates() returns table (profile_id uuid, hire_date date)
  language sql stable security definer set search_path = public
  as $$
    select distinct on (w.profile_id) w.profile_id, w.hire_date
    from wage_statements w
    join profiles p on p.id = w.profile_id
    where my_org() = 'hq' and p.org_id = 'hq' and w.hire_date is not null
    order by w.profile_id, w.month desc
  $$;

revoke all on function hq_hire_dates() from public, anon;
grant execute on function hq_hire_dates() to authenticated;

notify pgrst, 'reload schema';
