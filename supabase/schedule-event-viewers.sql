-- 일정 달력: '관리자(지정 인원만)' 일정을 일정마다 볼 사람을 직접 골라 등록 (schedule-visibility-levels.sql 실행 후 실행)
-- 운영 Supabase 와 데모 Supabase(proins-demo) 각각의 SQL Editor 에서 한 번씩 실행한다.
-- 여러 번 실행해도 안전하다.
--
-- managers 일정
--   · 보는 사람: 등록자 + 그 일정에 지정한 인원(viewer_ids)
--   · 등록: 본사관리자 또는 조직관리에서 지정한 인원(menu_key='schedule_managers')
--   · 수정·삭제: 등록자 본인

alter table schedule_events add column if not exists viewer_ids uuid[] not null default '{}';

create or replace function can_view_schedule(vis text, owner uuid, viewers uuid[]) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select owner = auth.uid()
      or vis = 'shared'
      or (vis = 'hq' and my_org() = 'hq')
      or (vis = 'managers' and auth.uid() = any(viewers))
  $$;

create or replace function can_edit_schedule(vis text, owner uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select case vis
      when 'private' then owner = auth.uid()
      when 'hq' then my_org() = 'hq' and (owner = auth.uid() or my_role() = 'hq_admin')
      when 'managers' then in_schedule_managers() and owner = auth.uid()
      when 'shared' then can_manage_shared_schedule()
      else false
    end
  $$;

drop policy if exists "schedule_events_select" on schedule_events;
create policy "schedule_events_select" on schedule_events
  for select to authenticated
  using (can_view_schedule(visibility, owner_id, viewer_ids));

-- 예전 2인자 버전은 더 이상 쓰지 않음
drop function if exists can_view_schedule(text, uuid);
