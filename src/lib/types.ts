export type Role = 'hq_admin' | 'branch_admin' | 'store_manager' | 'agent'

export const ROLE_LABEL: Record<Role, string> = {
  hq_admin: '본사관리자',
  branch_admin: '지사/센터관리자',
  store_manager: '지점관리자',
  agent: '담당자',
}

export const ROLE_RANK: Record<Role, number> = {
  hq_admin: 0,
  branch_admin: 1,
  store_manager: 2,
  agent: 3,
}

// 본사(hq) 소속이 아닌 인원(지사장/본부장/지점관리자 포함)은 전부 위촉 계약을 맺은 설계사이므로
// 역할(role)과 무관하게 "위촉직 설계사"로 구분해 보여준다. 직급(title)과 포털 권한(role 기반
// can()/canHq()/RLS)에는 영향을 주지 않는, 순수 표시용 라벨이다.
export function roleDisplayLabel(role: Role, orgId: string): string {
  if (orgId !== 'hq') return '위촉직 설계사'
  return ROLE_LABEL[role]
}

export type OrgType = 'HQ' | 'REGION' | 'CENTER' | 'STORE'

export interface Organization {
  id: string
  name: string
  type: OrgType
  parent_id: string | null
  // 조직도에서 같은 상위 조직 아래 형제 조직끼리의 표시 순서(작을수록 위). 없으면 ID 순.
  sort_order?: number | null
}

export interface Profile {
  id: string
  email: string
  name: string
  role: Role
  org_id: string
  title: string
  rate_long: number
  rate_general: number
  // 수수료명세서 "일반성과" 자동계산에 쓰는 개별 비율(0~1). 성과 시상 대상자만 0보다 크게 설정한다.
  general_performance_rate: number
  bank: string
  account: string
  // 조직도에서 같은 조직 안 직원끼리의 표시 순서(작을수록 위). 없으면 사번 순.
  sort_order?: number | null
}

export type ContractCategory = '장기' | '일반' | '자동차'
export type ContractType = '신규' | '계속' | '환수' | '부활' | '비례공동' | '변경'

export interface Contract {
  id: string
  agent_id: string | null
  agent_email: string | null
  month: string
  category: ContractCategory
  type: ContractType
  // 화면에서 직접 고친 구분. 비어 있으면 type(보험사 파일 원본 값)을 쓴다. 컬럼이 없는 DB에서는 undefined.
  type_override?: ContractType | null
  company: string
  policy_no: string | null
  product_name: string
  customer_name: string
  insured_name: string | null
  receipt_date: string | null
  expiry_date: string | null
  collection_status: string | null
  count: number
  premium: number
  commission: number
  performance_commission: number
  renewal_status: string | null
  memo: string | null
  is_preliminary: boolean
  created_at: string
  co_insurers: CoInsurerShare[] | null
  duration_type: string | null
  change_reason: string | null
  prior_contract_id: string | null
}

// 비례공동 계약: 수수료를 나눠 가질 담당자와 비율(%, 합계 100)
export interface CoInsurerShare {
  agent_id: string
  name: string
  ratio: number
}

export interface Incentive {
  id: string
  company: string
  month: string
  title: string
  period: string
  target: string
  content: string
  file_url: string | null
  file_name: string | null
  created_at: string
  updated_at: string
}

// 조직관리 개별 권한. 담당자(agent)에게 부여하면 조직도·직원 정보(직급/지급률/소속/순서)와 담당자 초대·삭제를
// 할 수 있다. 권한 상승을 막기 위해 역할 변경, 본인 지급률·소속 변경, 본사관리자 계정 수정, 관리자급 계정 초대,
// 메뉴권한 부여는 여전히 hq_admin 전용이다 (supabase/org-manage-permission.sql 의 트리거/RLS 와 api/ 에서 강제).
export const ORG_MANAGE_KEY = 'orgs'

// 포털 항목별 수정권한 부여 대상 메뉴
export const MENU_OPTIONS: { key: string; label: string }[] = [
  { key: 'contracts', label: '계약관리(관리자기능)' },
  { key: 'bulk_import', label: '계약 일괄등록' },
  { key: 'statement', label: '수수료명세서' },
  { key: 'incentives', label: '보험사 시상안' },
  { key: 'work_contacts', label: '업무 연락처' },
  { key: 'wage_statement', label: '임금명세서' },
  { key: ORG_MANAGE_KEY, label: '조직관리' },
  { key: 'schedule', label: '일정 달력(전체 일정)' },
]

// 위촉직 설계사는 회사 정책상 수수료명세서의 "일반성과" 시상 항목을 기본적으로 보지 못한다
// (Statement.tsx의 isFieldAgent). menu_permissions 테이블을 그대로 재사용해, 특정 설계사에게만
// 예외적으로 열어줄 때 쓰는 키 — MENU_OPTIONS(관리자급 수정권한)와는 성격이 달라 별도 목록으로 둔다.
export const GENERAL_PERFORMANCE_VIEW_KEY = 'view_general_performance'
export const STATEMENT_VIEW_OPTIONS: { key: string; label: string }[] = [
  { key: GENERAL_PERFORMANCE_VIEW_KEY, label: '일반성과 시상 열람' },
]

// 보험사 마스터 목록: 본사(org_id='hq')만 이름/순서를 등록·수정할 수 있다.
// 하부조직 수수료 지급 대상: 같은 조직 소속 담당자 계약의 지급률 차이(관리수수료)와 성과율 차이(성과수수료)를
// 본인 수수료명세서에서 받는 지점장. 조직관리에서 사람별로 지정한다 (supabase/org-commission.sql).
export const ORG_COMMISSION_KEY = 'org_commission'

export interface Insurer {
  id: string
  name: string
  sort_order: number
  // 대리점이 해당 보험사와 유지하는 영업보증·선지급이행보증 보험의 만료일(YYYY-MM-DD). 미가입/미입력 시 null.
  business_guarantee_expiry: string | null
  advance_guarantee_expiry: string | null
  created_at: string
}
// 담당자 개인의 보험사별 코드(사번/비밀번호). insurer_id로 insurers를 참조한다.
export interface AgentInsurerCode {
  id: string
  profile_id: string
  insurer_id: string
  code: string
  code_auth: string
  created_at: string
  updated_at: string
}
export interface LicenseInfo {
  name: string
  valid_until: string
}
export interface EducationRecord {
  course: string
  completed_date: string
}
export interface TerminationRecord {
  date: string
  reason: string
}
export interface AgentProfile {
  profile_id: string
  phone: string
  address: string
  email: string
  registration_no: string
  licenses: LicenseInfo[]
  education_records: EducationRecord[]
  updated_at: string
}

// 사이트 아이디정보: 개인 프로필이 아니라 본사(org_id='hq') 전체가 공유하는 자료라 별도 테이블로 둔다.
export interface SharedSiteAccount {
  id: string
  site: string
  login_id: string
  password: string
  updated_by: string | null
  updated_at: string
}

export interface AgentContract {
  profile_id: string
  appointment_date: string | null
  contract_file_path: string | null
  contract_file_name: string | null
  termination_history: TerminationRecord[]
  updated_at: string
}

// 공지사항 첨부파일. path는 storage 'notice-files' 버킷 안의 키(`{공지 id}/{안전한 파일명}`).
export interface BannerAttachment {
  path: string
  name: string
  size: number
}

export interface Banner {
  id: string
  title: string
  content: string
  start_date: string | null
  end_date: string | null
  target_profile_ids: string[]
  attachments: BannerAttachment[]
  sort_order: number
  created_at: string
  updated_at: string
}

// 보험사 대표사번/비밀번호(대표관리자·본사담당자 전체 공유). insurer_id로 insurers를 참조한다.
export interface InsurerAccount {
  id: string
  insurer_id: string
  login_id: string
  password: string
  memo: string
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface SiteAccount {
  id: string
  site_name: string
  login_id: string
  password: string
  sort_order: number
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface EducationEvent {
  id: string
  title: string
  event_date: string
  event_time: string
  created_at: string
  updated_at: string
}

export interface BoardAttachment {
  path: string // board-files 버킷 안의 저장 경로
  name: string // 원본 파일명
  size: number
}

export interface BoardPost {
  id: string
  title: string
  content: string
  author_id: string | null
  author_name: string
  attachments?: BoardAttachment[] | null
  created_at: string
  updated_at: string
}

export interface Contact {
  id: string
  category: string
  company: string
  name: string
  title: string
  phone: string
  office_phone: string
  fax: string
  business: string
  email: string
  note: string
  sort_order: number
  // '임직원' 행이 나의공간(agent_profiles)과 자동 연동된 경우에만 값이 있음
  profile_id?: string | null
}

export interface WageCalcNote {
  category: string
  method: string
  amount: string
}

// 임금명세서 공제: 정해진 12개 항목 외에 필요할 때마다 자유롭게 추가하는 항목.
export interface WageCustomDeduction {
  label: string
  amount: string
}

export interface WageStatement {
  id: string
  profile_id: string | null
  month: string
  pay_date: string | null
  emp_no: string
  department: string
  hire_date: string | null
  base_salary: number
  position_allowance: number
  meal_allowance: number
  bonus: number
  car_allowance: number
  national_pension: number
  health_insurance: number
  longterm_care_insurance: number
  employment_insurance: number
  health_insurance_settlement: number
  care_insurance_settlement: number
  advance_payment: number
  durunuri_pension: number
  durunuri_employment: number
  income_tax: number
  local_income_tax: number
  agri_tax: number
  calc_notes: WageCalcNote[]
  custom_deductions: WageCustomDeduction[]
  updated_at: string
}

export interface Statement {
  id: string
  agent_id: string | null
  agent_email: string
  month: string
  recruit_first: number
  recruit_installment: number
  maintain: number
  clawback_revive: number
  general: number
  auto: number
  mgmt_fee: number
  collection_fee: number
  org_performance?: number // 하부조직 성과수수료 (supabase/org-commission.sql)
  personal_incentive: number
  corporate_incentive: number
  general_performance: number
  other_incentive: number
  taxable_income: number
  industrial_accident_ins: number
  employment_ins: number
  employment_ins_support: number
  income_tax: number
  resident_tax: number
  incentive_offset: number
  other_deduction: number
  hq_support_offset: number
  workplace_cost: number
  unit_cost: number
  risk_reserve: number
  loan: number
  updated_at: string
}

// 장기보험 회차별 지급률 마스터 (supabase/long-commission-rates.sql)
// rate_pct 는 월납환산 수정보험료 대비 % — 예상 수수료 = 수정P × rate_pct / 100
export interface LongCommissionRate {
  insurer: string
  product_type: string
  band: string
  band_order: number
  installment: number
  rate_pct: number
  effective_month: string
}

// 상품별 수정률 참고표 (supabase/modification-rates.sql)
// 영수P × rate_pct / 100 = 수정P. 보험사 공지상 단순 참고용이며 수수료 지급 근거가 아님
export interface ModificationRate {
  insurer: string
  line: string
  category: string
  product: string
  segment: string
  term: string
  rate_pct: number
  note: string
  sort_order: number
  term_order: number
  effective_month: string
}

// 보험사별 수정률표 원본 파일 (supabase/modification-rate-files.sql, storage 'rate-files' 버킷)
export interface ModificationRateFile {
  id: string
  insurer: string
  effective_month: string
  name: string
  path: string
  size: number
  uploaded_by: string | null
  created_at: string
}

// 손보사 대표상품 수정률표 (supabase/commission-reference.sql — 값은 대외비라 별도 SQL로 적재)
export interface InsurerBaseRate {
  insurer: string
  first_rate: number
  renewal_rate: number
  effective_month: string
}

export interface PayoutGrade {
  name: string
  ratio: number
  sort_order: number
}

export interface RepresentativeProduct {
  insurer: string
  category: string
  basis: string
  product: string
  kind: string
  mod_rate: number
  sort_order: number
  effective_month: string
}

// 일정 달력 (supabase/schedule-events.sql)
// private: 나만 / hq: 프로인스컴퍼니(본사 소속 직원) / managers: 관리자(본사관리자 + 조직관리에서 지정한 인원) / shared: 모든 직원
export type ScheduleVisibility = 'private' | 'hq' | 'managers' | 'shared'
export type ScheduleRepeat = 'none' | 'monthly' | 'yearly'

export interface ScheduleEvent {
  id: string
  owner_id: string
  visibility: ScheduleVisibility
  title: string
  memo: string
  start_date: string
  end_date: string | null
  event_time: string
  repeat: ScheduleRepeat
  repeat_until: string | null
  color: string
  // visibility='managers' 일 때 이 일정을 볼 수 있게 지정한 직원 id 목록 (등록자는 항상 볼 수 있음)
  viewer_ids: string[]
  created_at: string
  updated_at: string
}

// 전체 일정(모든 직원에게 보이는 일정) 등록·수정 권한. hq_admin 은 항상 가능.
export const SCHEDULE_MANAGE_KEY = 'schedule'
// '관리자(지정 인원만)' 일정을 등록할 수 있는 인원. hq_admin 은 항상 포함. 볼 사람은 일정마다 viewer_ids 로 지정.
export const SCHEDULE_MANAGERS_KEY = 'schedule_managers'
// 일정 달력에서 다른 본사 직원의 연차를 등록·수정·삭제할 수 있는 권한 (임금명세서 관리 권한자는 항상 가능)
export const SCHEDULE_LEAVES_KEY = 'schedule_leaves'

// 연차 사용 기록 (supabase/annual-leaves.sql). 일정 달력에서 직원별로 등록하고
// 임금명세서의 남은 연차수에서 차감한다.
// full: 종일(평일·공휴일 제외 일수만큼) / am·pm: 반차(0.5일)
export type LeaveType = 'full' | 'am' | 'pm'

export interface AnnualLeave {
  id: string
  profile_id: string
  start_date: string
  end_date: string | null
  leave_type: LeaveType
  memo: string
  created_by: string | null
  created_at: string
  updated_at: string
}

// 수수료지급규정 파일 (supabase/commission-rule-files.sql, storage 'rule-files' 버킷)
export interface CommissionRuleFile {
  id: string
  title: string
  revised_on: string
  audience: 'admin' | 'all' // admin = 관리자급만, all = FC 포함 전 직원
  file_name: string
  path: string
  size: number
  uploaded_by: string | null
  created_at: string
}
