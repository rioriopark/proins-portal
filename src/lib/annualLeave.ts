import { HOLIDAYS } from './holidays'
import { addDays, fromKey } from './scheduleCalendar'
import type { AnnualLeave, LeaveType } from './types'

// ── 연차 규칙 ───────────────────────────────────────────────
// · 입사일부터 1년까지: 연차 12일 + 여름휴가 3일 = 15일
// · 이후 근속 2년마다 1일씩 증가 (근속 2년 16일, 4년 17일, 6년 18일 …)
// · 연차 기간은 입사일 기준 1년 단위 (예: 입사 4/1 → 매년 4/1 ~ 다음 해 3/31)
export const BASE_LEAVE_DAYS = 15

export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = { full: '연차', am: '오전반차', pm: '오후반차' }

/** 기준일까지 꽉 채운 근속 년수와 남는 개월 수 */
export function serviceLength(hireDate: string, refDate: string) {
  const [hy, hm, hd] = hireDate.split('-').map(Number)
  const [ry, rm, rd] = refDate.split('-').map(Number)
  let months = (ry - hy) * 12 + (rm - hm)
  if (rd < hd) months--
  if (months < 0) return { years: 0, months: 0 }
  return { years: Math.floor(months / 12), months: months % 12 }
}

export function entitlementFor(completedYears: number) {
  return BASE_LEAVE_DAYS + Math.floor(completedYears / 2)
}

/** 입사일 n주년 날짜 (2/29 입사는 평년에 2/28) */
function anniversary(hireDate: string, n: number) {
  const [y, m, d] = hireDate.split('-').map(Number)
  const last = new Date(Date.UTC(y + n, m, 0)).getUTCDate()
  return `${y + n}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** 기준일이 속한 연차 기간 [start, end] */
export function leavePeriod(hireDate: string, refDate: string) {
  const { years } = serviceLength(hireDate, refDate)
  return { start: anniversary(hireDate, years), end: addDays(anniversary(hireDate, years + 1), -1) }
}

function isWorkday(date: string) {
  const dow = fromKey(date).getUTCDay()
  return dow !== 0 && dow !== 6 && !HOLIDAYS[date]
}

/** 연차 기록의 날짜별 사용일수 (주말·공휴일은 빼고, 반차는 0.5) */
export function leaveDays(l: Pick<AnnualLeave, 'start_date' | 'end_date' | 'leave_type'>): { date: string; days: number }[] {
  if (l.leave_type !== 'full') return [{ date: l.start_date, days: 0.5 }]
  const out: { date: string; days: number }[] = []
  const end = l.end_date ?? l.start_date
  for (let d = l.start_date; d <= end; d = addDays(d, 1)) {
    if (isWorkday(d)) out.push({ date: d, days: 1 })
  }
  return out
}

export function countLeaveDays(l: Pick<AnnualLeave, 'start_date' | 'end_date' | 'leave_type'>) {
  return leaveDays(l).reduce((s, x) => s + x.days, 0)
}

export interface LeaveSummary {
  years: number
  months: number
  entitlement: number
  period: { start: string; end: string }
  used: number // 기준일까지 사용
  planned: number // 기준일 이후 같은 연차 기간 안에 등록된 연차
  remaining: number // entitlement - used
}

/** 기준일(보통 임금명세서 해당 월의 말일) 기준 연차 현황 */
export function leaveSummary(hireDate: string, refDate: string, leaves: AnnualLeave[]): LeaveSummary {
  const { years, months } = serviceLength(hireDate, refDate)
  const period = leavePeriod(hireDate, refDate)
  const entitlement = entitlementFor(years)
  let used = 0
  let planned = 0
  for (const l of leaves) {
    for (const { date, days } of leaveDays(l)) {
      if (date < period.start || date > period.end) continue
      if (date <= refDate) used += days
      else planned += days
    }
  }
  return { years, months, entitlement, period, used, planned, remaining: entitlement - used }
}

export function fmtDays(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}
