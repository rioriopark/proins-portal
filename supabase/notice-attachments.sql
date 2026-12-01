-- 공지사항(banners)에 첨부파일을 올릴 수 있도록 한다.
-- 운영 Supabase 와 데모 Supabase(proins-demo) 각각의 SQL Editor 에서 한 번씩 실행한다.
-- 여러 번 실행해도 안전하다(이미 있으면 건너뛰거나 정책을 다시 만든다).
-- attachments: [{ path, name, size }] — path는 storage 'notice-files' 버킷 안의 키(`{공지 id}/{파일명}`).
alter table banners add column if not exists attachments jsonb not null default '[]';

-- 열람 대상이 지정된 공지도 있으므로 비공개 버킷으로 두고, 화면에서는 서명 URL로 내려받는다.
insert into storage.buckets (id, name, public) values ('notice-files', 'notice-files', false)
  on conflict (id) do nothing;

-- 조회: 본사 소속이거나, 파일이 속한 공지(폴더명 = 공지 id)를 볼 수 있는 사람만.
-- banners 하위 조회에는 banners 자신의 RLS(banners_select_scope)가 그대로 적용되므로
-- 열람 대상이 아닌 사람은 첨부파일도 받을 수 없다.
drop policy if exists "notice_files_select_scope" on storage.objects;
create policy "notice_files_select_scope" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'notice-files'
    and (
      my_org() = 'hq'
      or exists (select 1 from banners b where b.id::text = (storage.foldername(name))[1])
    )
  );

-- 등록/삭제: 공지 작성 권한과 동일하게 본사 소속만.
drop policy if exists "notice_files_insert_hq" on storage.objects;
create policy "notice_files_insert_hq" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'notice-files' and my_org() = 'hq');

drop policy if exists "notice_files_delete_hq" on storage.objects;
create policy "notice_files_delete_hq" on storage.objects
  for delete to authenticated
  using (bucket_id = 'notice-files' and my_org() = 'hq');

notify pgrst, 'reload schema';
