import type { ScheduleEvent } from './types'

// ── 날짜 유틸: 시간대 영향을 받지 않게 'YYYY-MM-DD' 문자열과 UTC Date 로만 다룬다 ──
export function toKey(d: Date) {
  return d.toISOString().slice(0, 10)
}
export function fromKey(key: string) {
  return new Date(key + 'T00:00:00Z')
}
export function addDays(key: string, n: number) {
  const d = fromKey(key)
  d.setUTCDate(d.getUTCDate() + n)
  return toKey(d)
}
export function diffDays(a: string, b: string) {
  return Math.round((fromKey(b).getTime() - fromKey(a).getTime()) / 86400000)
}
export function daysInMonth(year: number, month0: number) {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate()
}
export function ymd(year: number, month0: number, day: number) {
  return toKey(new Date(Date.UTC(year, month0, Math.min(day, daysInMonth(year, month0)))))
}
export function localToday() {
  const n = new Date()
  return ymd(n.getFullYear(), n.getMonth(), n.getDate())
}

export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

// 반복·여러 날 일정을 [from, to] 범위 안의 날짜별 항목으로 펼친다
export function expand(e: ScheduleEvent, from: string, to: string): { date: string; continued: boolean }[] {
  const span = e.end_date ? Math.max(0, diffDays(e.start_date, e.end_date)) : 0
  const starts: string[] = []
  const until = e.repeat_until ?? '9999-12-31'
  const s = fromKey(e.start_date)
  const startDay = s.getUTCDate()
  const fromD = fromKey(addDays(from, -span))
  const toD = fromKey(to)

  if (e.repeat === 'none') {
    starts.push(e.start_date)
  } else if (e.repeat === 'monthly') {
    let y = fromD.getUTCFullYear()
    let m = fromD.getUTCMonth()
    while (y < toD.getUTCFullYear() || (y === toD.getUTCFullYear() && m <= toD.getUTCMonth())) {
      starts.push(ymd(y, m, startDay))
      m++
      if (m > 11) {
        m = 0
        y++
      }
    }
  } else {
    for (let y = fromD.getUTCFullYear(); y <= toD.getUTCFullYear(); y++) {
      starts.push(ymd(y, s.getUTCMonth(), startDay))
    }
  }

  const out: { date: string; continued: boolean }[] = []
  for (const st of starts) {
    if (st < e.start_date || st > until) continue
    for (let i = 0; i <= span; i++) {
      const d = addDays(st, i)
      if (d >= from && d <= to) out.push({ date: d, continued: i > 0 })
    }
  }
  return out
}

// 일정 달력 하단 목록에서 '숨기기'한 일정 id 목록(브라우저 localStorage). 메인화면 '이달 일정'도 같은 목록을 따른다.
// id 형식: 'ev:<schedule_events.id>' / 'edu:<education_events.id>' / 'leave:<annual_leaves.id>'
export const HIDDEN_ITEMS_KEY = 'schedule.hiddenItems'
export function loadHiddenItems(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_ITEMS_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}
export function saveHiddenItems(ids: Set<string>) {
  localStorage.setItem(HIDDEN_ITEMS_KEY, JSON.stringify([...ids]))
}
