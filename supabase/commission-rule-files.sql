-- 수수료지급규정 파일 (정산 > 수수료지급규정)
-- 운영 Supabase 와 데모 Supabase 각각의 SQL Editor 에서 한 번씩 실행한다. 여러 번 실행해도 안전하다.
-- 파일마다 공개 범위를 정한다: 'admin' = 관리자급만, 'all' = FC 포함 전 직원.
-- 규정 원본에는 직급별 지급률이 들어 있으므로 기본값은 'admin'. 올리기·삭제는 본사 소속만 한다.

create table if not exists commission_rule_files (
  id uuid primary key default gen_random_uuid(),
  title text not null,                 -- 화면에 보이는 제목
  revised_on date not null,            -- 개정일
  audience text not null default 'admin' check (audience in ('admin', 'all')),
  file_name text not null,             -- 원본 파일명
  path text not null unique,           -- storage 'rule-files' 버킷 안의 키
  size bigint not null default 0,
  uploaded_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);

alter table commission_rule_files enable row level security;
drop policy if exists "commission_rule_files_select_scope" on commission_rule_files;
create policy "commission_rule_files_select_scope" on commission_rule_files
  for select using (my_role() <> 'agent' or (my_role() is not null and audience = 'all'));
drop policy if exists "commission_rule_files_write_hq" on commission_rule_files;
create policy "commission_rule_files_write_hq" on commission_rule_files
  for all using (my_org() = 'hq') with check (my_org() = 'hq');

-- 비공개 버킷, 파일당 최대 50MB. 서명 URL 로만 연다.
insert into storage.buckets (id, name, public, file_size_limit)
values ('rule-files', 'rule-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- 목록에서 볼 수 있는 파일만 열 수 있다(위 조회 정책이 하위 쿼리에도 그대로 적용된다).
drop policy if exists "rule_files_select_scope" on storage.objects;
create policy "rule_files_select_scope" on storage.objects
  for select to authenticated
  using (bucket_id = 'rule-files' and (
    my_org() = 'hq'
    or exists (select 1 from commission_rule_files f where f.path = storage.objects.name)
  ));
drop policy if exists "rule_files_insert_hq" on storage.objects;
create policy "rule_files_insert_hq" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'rule-files' and my_org() = 'hq');
drop policy if exists "rule_files_delete_hq" on storage.objects;
create policy "rule_files_delete_hq" on storage.objects
  for delete to authenticated
  using (bucket_id = 'rule-files' and my_org() = 'hq');
