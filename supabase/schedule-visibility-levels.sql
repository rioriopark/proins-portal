-- 일정 달력 공개 범위 4단계로 확장 (schedule-events.sql 실행 후 실행)
-- 운영 Supabase 와 데모 Supabase(proins-demo) 각각의 SQL Editor 에서 한 번씩 실행한다.
-- 여러 번 실행해도 안전하다.
--
--   private  개인          : 등록한 본인만 보고 수정·삭제
--   hq       프로인스컴퍼니 : 본사(org_id='hq') 소속 직원만 보고 등록. 수정·삭제는 등록자 또는 본사관리자
--   managers 관리자        : 본사관리자 + 조직관리에서 지정한 인원(menu_key='schedule_managers')만 보고 등록.
--                            수정·삭제는 등록자 또는 본사관리자
--   shared   전체          : 모든 직원이 봄. 등록·수정·삭제는 본사관리자 또는 'schedule' 권한자

alter table schedule_events drop constraint if exists schedule_events_visibility_check;
alter table schedule_events add constraint schedule_events_visibility_check
  check (visibility in ('private', 'hq', 'managers', 'shared'));

create or replace function in_schedule_managers() returns boolean
  language sql stable security definer set search_path = public
  as $$ select my_role() = 'hq_admin' or has_menu_permission('schedule_managers') $$;

-- 해당 공개 범위의 일정을 볼 수 있는가
create or replace function can_view_schedule(vis text, owner uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select owner = auth.uid()
      or vis = 'shared'
      or (vis = 'hq' and my_org() = 'hq')
      or (vis = 'managers' and in_schedule_managers())
  $$;

-- 해당 공개 범위의 일정을 등록·수정·삭제할 수 있는가
create or replace function can_edit_schedule(vis text, owner uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select case vis
      when 'private' then owner = auth.uid()
      when 'hq' then my_org() = 'hq' and (owner = auth.uid() or my_role() = 'hq_admin')
      when 'managers' then in_schedule_managers() and (owner = auth.uid() or my_role() = 'hq_admin')
      when 'shared' then can_manage_shared_schedule()
      else false
    end
  $$;

drop policy if exists "schedule_events_select" on schedule_events;
create policy "schedule_events_select" on schedule_events
  for select to authenticated
  using (can_view_schedule(visibility, owner_id));

drop policy if exists "schedule_events_insert" on schedule_events;
create policy "schedule_events_insert" on schedule_events
  for insert to authenticated
  with check (owner_id = auth.uid() and can_edit_schedule(visibility, owner_id));

drop policy if exists "schedule_events_update" on schedule_events;
create policy "schedule_events_update" on schedule_events
  for update to authenticated
  using (can_edit_schedule(visibility, owner_id))
  with check (can_edit_schedule(visibility, owner_id));

drop policy if exists "schedule_events_delete" on schedule_events;
create policy "schedule_events_delete" on schedule_events
  for delete to authenticated
  using (can_edit_schedule(visibility, owner_id));
