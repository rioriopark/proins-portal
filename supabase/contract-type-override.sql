-- 수수료명세서 "적용된 계약 내역"에서 직접 고친 구분(신규/계속/부활/환수)을 저장하는 칸
-- 운영 Supabase SQL Editor 에서 통째로 한 번 실행한다. 여러 번 실행해도 안전하다.
-- 기존 계약·명세서 값은 바꾸지 않는다. 보험사 파일의 원본 구분(type)은 재업로드 중복 판정에 쓰이므로
-- 그대로 두고, 직접 고친 값만 여기에 따로 저장한다(같은 파일을 다시 올려도 유지된다).
alter table contracts add column if not exists type_override text
  check (type_override in ('신규', '계속', '부활', '환수'));
notify pgrst, 'reload schema';
