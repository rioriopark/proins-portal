-- 보험사별 수정률표 원본 파일 (장기 지급률표 > 상품별 수정률 > 보험사별 상세 수정률에서 내려받기)
-- 운영 Supabase 와 데모 Supabase 각각의 SQL Editor 에서 한 번씩 실행한다. 여러 번 실행해도 안전하다.
-- 원본 파일에는 수수료 규정이 함께 들어 있어 관리자급만 내려받고, 올리기·삭제는 본사 소속만 한다.

create table if not exists modification_rate_files (
  id uuid primary key default gen_random_uuid(),
  insurer text not null,               -- contracts.company 와 같은 표기
  effective_month text not null default '', -- 기준월 'YYYY-MM'
  name text not null,                  -- 원본 파일명
  path text not null unique,           -- storage 'rate-files' 버킷 안의 키
  size bigint not null default 0,
  uploaded_by uuid references profiles(id),
  created_at timestamptz default now()
);

alter table modification_rate_files enable row level security;
drop policy if exists "modification_rate_files_select_admin" on modification_rate_files;
create policy "modification_rate_files_select_admin" on modification_rate_files
  for select using (my_role() <> 'agent');
drop policy if exists "modification_rate_files_write_hq" on modification_rate_files;
create policy "modification_rate_files_write_hq" on modification_rate_files
  for all using (my_org() = 'hq') with check (my_org() = 'hq');

-- 비공개 버킷, 파일당 최대 50MB. 서명 URL 로만 내려받는다.
insert into storage.buckets (id, name, public, file_size_limit)
values ('rate-files', 'rate-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "rate_files_select_admin" on storage.objects;
create policy "rate_files_select_admin" on storage.objects
  for select to authenticated
  using (bucket_id = 'rate-files' and my_role() <> 'agent');
drop policy if exists "rate_files_insert_hq" on storage.objects;
create policy "rate_files_insert_hq" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'rate-files' and my_org() = 'hq');
drop policy if exists "rate_files_delete_hq" on storage.objects;
create policy "rate_files_delete_hq" on storage.objects
  for delete to authenticated
  using (bucket_id = 'rate-files' and my_org() = 'hq');
