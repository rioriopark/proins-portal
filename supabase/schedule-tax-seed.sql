-- 일정 달력: 세무·노무 정기 일정을 '전체 일정(반복)'으로 넣는다.
-- schedule-events.sql 을 먼저 실행한 뒤, 운영/데모 SQL Editor 에서 한 번 실행한다.
-- 같은 제목이 이미 있으면 건너뛰므로 여러 번 실행해도 안전하다.
-- 등록자는 가장 먼저 만들어진 본사관리자(hq_admin) 계정으로 한다.
-- 신고기한이 주말·공휴일이면 다음 영업일로 밀리지만, 달력에는 법정 기준일로 표시된다.

with owner as (
  select id from profiles where role = 'hq_admin' order by created_at nulls last limit 1
),
seed(title, memo, start_date, repeat, color) as (
  values
    ('원천세 신고·납부 / 4대보험료 납부', '원천징수분 법인세·소득세·지방소득세 신고·납부, 국민연금·건강·고용·산재보험료 납부', date '2026-01-10', 'monthly', 'amber'),
    ('고용·산재보험 근로내용확인신고', '일용근로자 근로내용확인신고', date '2026-01-15', 'monthly', 'amber'),
    ('간이지급명세서 제출', '일용근로소득 지급명세서·간이지급명세서(사업·인적용역 기타소득) 제출, 그 달에 없는 날짜면 말일', date '2026-01-31', 'monthly', 'amber'),
    ('부가가치세 2기 확정신고', '7~12월분 부가가치세 확정신고·납부', date '2026-01-25', 'yearly', 'amber'),
    ('근로소득 지급명세서 제출(연말정산)', '연말정산 근로·퇴직·사업소득 지급명세서 제출', date '2026-03-10', 'yearly', 'amber'),
    ('법인세 신고·납부(12월 결산)', '12월 결산법인 법인세 신고·납부', date '2026-03-31', 'yearly', 'amber'),
    ('부가가치세 1기 예정신고', '1~3월분 부가가치세 예정신고·납부', date '2026-04-25', 'yearly', 'amber'),
    ('종합소득세 신고·납부', '개인사업자·위촉직 설계사 종합소득세 확정신고', date '2026-05-31', 'yearly', 'amber'),
    ('부가가치세 1기 확정신고', '1~6월분 부가가치세 확정신고·납부', date '2026-07-25', 'yearly', 'amber'),
    ('법인세 중간예납(12월 결산)', '12월 결산법인 법인세 중간예납 신고·납부', date '2026-08-31', 'yearly', 'amber'),
    ('부가가치세 2기 예정신고', '7~9월분 부가가치세 예정신고·납부', date '2026-10-25', 'yearly', 'amber')
)
insert into schedule_events (owner_id, visibility, title, memo, start_date, repeat, color)
select owner.id, 'shared', s.title, s.memo, s.start_date, s.repeat, s.color
from seed s cross join owner
where not exists (
  select 1 from schedule_events e where e.visibility = 'shared' and e.title = s.title
);
