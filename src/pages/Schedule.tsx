import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { HOLIDAYS } from '../lib/holidays'
import { WEEKDAYS, addDays, daysInMonth, expand, fromKey, localToday, ymd, loadHiddenItems, saveHiddenItems } from '../lib/scheduleCalendar'
import { LEAVE_TYPE_LABEL, countLeaveDays, fmtDays, isWorkday, leaveDays, leaveSummary, type LeaveSummary } from '../lib/annualLeave'
import {
  SCHEDULE_MANAGE_KEY,
  type AnnualLeave,
  type LeaveType,
  SCHEDULE_MANAGERS_KEY,
  SCHEDULE_LEAVES_KEY,
  type EducationEvent,
  type ScheduleEvent,
  type ScheduleRepeat,
  type ScheduleVisibility,
} from '../lib/types'


// tailwind 가 클래스를 찾을 수 있게 전체 문자열로 적는다
const COLORS: Record<string, { label: string; chip: string; dot: string }> = {
  slate: { label: '기본', chip: 'bg-slate-100 text-slate-700', dot: 'bg-slate-500' },
  blue: { label: '파랑', chip: 'bg-blue-100 text-blue-800', dot: 'bg-blue-500' },
  green: { label: '초록', chip: 'bg-emerald-100 text-emerald-800', dot: 'bg-emerald-500' },
  amber: { label: '노랑', chip: 'bg-amber-100 text-amber-800', dot: 'bg-amber-500' },
  red: { label: '빨강', chip: 'bg-red-100 text-red-700', dot: 'bg-red-500' },
  purple: { label: '보라', chip: 'bg-violet-100 text-violet-800', dot: 'bg-violet-500' },
}
const EDU_CHIP = 'bg-sky-50 text-sky-700 border border-sky-200'
const LEAVE_CHIP = 'bg-teal-50 text-teal-800 border border-teal-200'

const VISIBILITY_LABEL: Record<ScheduleVisibility, string> = {
  private: '개인',
  hq: '프로인스컴퍼니',
  managers: '관리자',
  shared: '전체',
}
const VISIBILITY_OPTIONS: { key: ScheduleVisibility; label: string; denied: string }[] = [
  { key: 'private', label: '개인 (나만 보기)', denied: '' },
  { key: 'hq', label: '프로인스컴퍼니 (본사 직원만)', denied: '본사(프로인스컴퍼니) 소속 직원만 등록할 수 있습니다.' },
  { key: 'managers', label: '관리자 (지정 인원만)', denied: '본사관리자와 조직관리에서 지정된 인원만 등록할 수 있습니다.' },
  { key: 'shared', label: '전체 (모든 직원)', denied: '본사관리자 또는 권한을 받은 사람만 등록할 수 있습니다.' },
]

// 달력 칸에서 공개 범위를 구분하는 표시 (개인은 표시 없음)
const VIS_ICON: Record<ScheduleVisibility, string> = { private: '', hq: '🏢', managers: '🔒', shared: '📌' }

const REPEAT_LABEL: Record<ScheduleRepeat, string> = { none: '반복 없음', monthly: '매월', yearly: '매년' }

// 달력 칸 하나에 그릴 항목
// 목록 숨기기에 쓰는 일정 단위 id (반복 일정은 회차와 무관하게 같은 id)
function itemId(o: { event?: { id: string }; edu?: { id: string }; leave?: { id: string } }) {
  return o.event ? `ev:${o.event.id}` : o.edu ? `edu:${o.edu.id}` : o.leave ? `leave:${o.leave.id}` : ''
}

interface Occurrence {
  key: string // 렌더링 key
  date: string
  time: string
  title: string
  chip: string
  event?: ScheduleEvent
  edu?: EducationEvent
  leave?: AnnualLeave
  continued: boolean // 여러 날 일정의 둘째 날 이후
}


const emptyForm = {
  title: '',
  memo: '',
  start_date: '',
  end_date: '',
  event_time: '',
  visibility: 'private' as ScheduleVisibility,
  repeat: 'none' as ScheduleRepeat,
  repeat_until: '',
  color: 'slate',
  viewer_ids: [] as string[],
}

const emptyLeaveForm = {
  profile_id: '',
  start_date: '',
  end_date: '',
  leave_type: 'full' as LeaveType,
  memo: '',
}

export default function Schedule() {
  const { profile, permissions, canHq } = useAuth()
  // 연차: 본사 직원은 본인 연차를, 임금명세서 관리 권한자·연차 등록 권한자는 본사 직원 누구의 연차든 등록·수정한다
  const isHq = profile?.org_id === 'hq'
  const canManageLeaves = canHq('wage_statement') || (isHq && permissions.has(SCHEDULE_LEAVES_KEY))
  const isHqAdmin = profile?.role === 'hq_admin'
  // 공개 범위별로 이 사용자가 볼 수 있는지 = 등록할 수 있는지 (전체 일정은 보기는 누구나, 등록은 권한자만)
  const canUse: Record<ScheduleVisibility, boolean> = {
    private: !!profile,
    hq: profile?.org_id === 'hq',
    managers: isHqAdmin || permissions.has(SCHEDULE_MANAGERS_KEY),
    shared: isHqAdmin || permissions.has(SCHEDULE_MANAGE_KEY),
  }
  const today = localToday()

  const [cursor, setCursor] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }))
  const [events, setEvents] = useState<ScheduleEvent[]>([])
  const [eduEvents, setEduEvents] = useState<EducationEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [leaves, setLeaves] = useState<AnnualLeave[]>([])
  // 남은 연차 계산용 입사일 (직원 id → 가장 최근 임금명세서의 입사일)
  const [hireDates, setHireDates] = useState<Map<string, string> | null>(null)
  // 본사 직원 전체의 입사일을 받았는지 (supabase/hq-hire-dates.sql 실행 전에는 본인 것만 조회될 수 있다)
  const [allHireDates, setAllHireDates] = useState(false)
  // 하단 일정 목록 접기 상태 — 브라우저에 기억해 다음 방문에도 유지
  // 하단 목록에서 개별로 숨긴 일정 (반복 일정은 전체 회차가 함께 숨겨짐). 달력 칸에는 그대로 보이고, 메인화면 '이달 일정'에서도 숨겨진다.
  const [hiddenItems, setHiddenItems] = useState<Set<string>>(loadHiddenItems)
  const [showHiddenItems, setShowHiddenItems] = useState(false)
  function toggleHiddenItem(id: string) {
    setHiddenItems((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      saveHiddenItems(next)
      return next
    })
  }
  const [listHidden, setListHidden] = useState(() => localStorage.getItem('schedule.listHidden') === '1')
  function toggleList() {
    setListHidden((v) => {
      localStorage.setItem('schedule.listHidden', v ? '0' : '1')
      return !v
    })
  }
  const [show, setShow] = useState({ private: true, hq: true, managers: true, shared: true, edu: true, leave: true })

  // 모달: 새로 등록(editing=null) / 수정(editing=일정) / 보기 전용(viewOnly)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<ScheduleEvent | null>(null)
  const [viewOnly, setViewOnly] = useState<{ title: string; lines: string[] } | null>(null)
  const [form, setForm] = useState(emptyForm)
  // 등록 모달 종류: 일정 / 연차
  const [mode, setMode] = useState<'event' | 'leave'>('event')
  const [editingLeave, setEditingLeave] = useState<AnnualLeave | null>(null)
  const [leaveForm, setLeaveForm] = useState(emptyLeaveForm)
  const [saving, setSaving] = useState(false)
  // '관리자(지정 인원만)' 일정의 볼 사람 선택용 직원 목록
  const [people, setPeople] = useState<{ id: string; name: string; title: string; org_id: string }[]>([])
  const [peopleQuery, setPeopleQuery] = useState('')
  const peopleName = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people])

  async function loadHireDates() {
    const rpc = await supabase.rpc('hq_hire_dates')
    if (!rpc.error) return { data: rpc.data, error: null, all: true }
    // DB 함수가 아직 없으면 임금명세서에서 권한상 조회되는 것만 가져온다
    console.error('본사 입사일 함수 호출 실패:', rpc.error)
    const { data, error } = await supabase
      .from('wage_statements')
      .select('profile_id, hire_date')
      .not('hire_date', 'is', null)
      .order('month', { ascending: false })
    return { data, error, all: false }
  }

  async function load() {
    setLoading(true)
    const [{ data: ev, error }, { data: edu }, { data: ppl }, { data: lv, error: lvError }, hireResult] = await Promise.all([
      supabase.from('schedule_events').select('*').order('start_date'),
      supabase.from('education_events').select('*').order('event_date'),
      supabase.from('profiles').select('id, name, title, org_id').order('name'),
      isHq ? supabase.from('annual_leaves').select('*').order('start_date') : Promise.resolve({ data: [], error: null }),
      isHq ? loadHireDates() : Promise.resolve({ data: [], error: null, all: false }),
    ])
    setPeople(ppl ?? [])
    if (lvError) console.error('연차 불러오기 실패:', lvError)
    setLeaves((lv as AnnualLeave[] | null) ?? [])
    const { data: hires, error: hireError, all } = hireResult
    setAllHireDates(all)
    if (hireError) console.error('입사일 불러오기 실패:', hireError)
    const hireMap = new Map<string, string>()
    for (const h of (hires ?? []) as { profile_id: string; hire_date: string }[]) {
      if (!hireMap.has(h.profile_id)) hireMap.set(h.profile_id, h.hire_date)
    }
    // 사용 기록이나 입사일을 못 불러오면 틀린 숫자가 나오므로 표시하지 않는다
    setHireDates(lvError || hireError ? null : hireMap)
    if (error) console.error('일정 불러오기 실패:', error)
    setEvents(ev ?? [])
    setEduEvents(edu ?? [])
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHq])

  // 화면에 보이는 6주(또는 5주) 범위
  const grid = useMemo(() => {
    const first = ymd(cursor.y, cursor.m, 1)
    const firstDow = fromKey(first).getUTCDay()
    const gridStart = addDays(first, -firstDow)
    const total = Math.ceil((firstDow + daysInMonth(cursor.y, cursor.m)) / 7) * 7
    const days = Array.from({ length: total }, (_, i) => addDays(gridStart, i))
    return { days, from: days[0], to: days[days.length - 1] }
  }, [cursor])

  const byDate = useMemo(() => {
    const map = new Map<string, Occurrence[]>()
    const push = (o: Occurrence) => {
      const list = map.get(o.date) ?? []
      list.push(o)
      map.set(o.date, list)
    }
    for (const e of events) {
      if (!show[e.visibility]) continue
      for (const { date, continued } of expand(e, grid.from, grid.to)) {
        push({
          key: `${e.id}-${date}`,
          date,
          time: continued ? '' : e.event_time,
          title: e.title,
          chip: (COLORS[e.color] ?? COLORS.slate).chip,
          event: e,
          continued,
        })
      }
    }
    if (show.edu) {
      for (const e of eduEvents) {
        if (e.event_date < grid.from || e.event_date > grid.to) continue
        push({
          key: `edu-${e.id}`,
          date: e.event_date,
          time: e.event_time,
          title: `교육 · ${e.title}`,
          chip: EDU_CHIP,
          edu: e,
          continued: false,
        })
      }
    }
    if (show.leave) {
      for (const l of leaves) {
        const who = peopleName.get(l.profile_id) ?? ''
        const label = `${LEAVE_TYPE_LABEL[l.leave_type]} · ${who}`
        leaveDays(l).forEach(({ date }, i) => {
          if (date < grid.from || date > grid.to) return
          push({ key: `leave-${l.id}-${date}`, date, time: '', title: label, chip: LEAVE_CHIP, leave: l, continued: i > 0 })
        })
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => Number(a.continued) - Number(b.continued) || (a.time || '99').localeCompare(b.time || '99'))
    }
    return map
  }, [events, eduEvents, leaves, peopleName, grid, show])

  const monthPrefix = ymd(cursor.y, cursor.m, 1).slice(0, 7)
  const monthList = grid.days
    .filter((d) => d.startsWith(monthPrefix))
    .flatMap((d) => (byDate.get(d) ?? []).filter((o) => !o.continued))
  const hiddenInMonth = monthList.filter((o) => hiddenItems.has(itemId(o))).length
  const visibleMonthList = showHiddenItems ? monthList : monthList.filter((o) => !hiddenItems.has(itemId(o)))

  // 본사 직원별 남은 연차 — 임금명세서와 같은 기준(보고 있는 달의 말일)으로 계산한다.
  // 본사 직원이면 누구나 전체를 본다. 입사일을 본인 것만 받은 경우에는 본인만 보여준다.
  const canSeeAllLeaves = allHireDates || canHq('wage_statement')
  const leaveBalances = useMemo(() => {
    if (!isHq || !hireDates) return []
    const monthEnd = ymd(cursor.y, cursor.m, daysInMonth(cursor.y, cursor.m))
    return people
      .filter((p) => p.org_id === 'hq' && (canSeeAllLeaves || p.id === profile?.id))
      .map((p) => {
        const hire = hireDates.get(p.id)
        return {
          id: p.id,
          name: p.name,
          summary: hire && hire <= monthEnd ? leaveSummary(hire, monthEnd, leaves.filter((l) => l.profile_id === p.id)) : null,
          note: hire ? '입사 전' : '임금명세서에 입사일이 없어 계산할 수 없습니다',
        }
      })
  }, [isHq, hireDates, people, leaves, cursor, canSeeAllLeaves, profile?.id])

  function moveMonth(delta: number) {
    setCursor(({ y, m }) => {
      const n = m + delta
      return { y: y + Math.floor(n / 12), m: ((n % 12) + 12) % 12 }
    })
  }

  function canEdit(e: ScheduleEvent) {
    if (!profile) return false
    // DB 정책(can_edit_schedule)과 같은 기준: 전체는 권한자, 개인·관리자(지정 인원)는 등록자 본인, 프로인스컴퍼니는 등록자 또는 본사관리자
    if (e.visibility === 'shared') return canUse.shared
    if (e.visibility === 'private') return e.owner_id === profile.id
    if (e.visibility === 'managers') return canUse.managers && e.owner_id === profile.id
    return canUse.hq && (e.owner_id === profile.id || isHqAdmin)
  }

  function canEditLeave(l: AnnualLeave) {
    return canManageLeaves || (isHq && l.profile_id === profile?.id)
  }

  function openCreate(date: string) {
    setEditing(null)
    setEditingLeave(null)
    setViewOnly(null)
    setMode('event')
    setForm({ ...emptyForm, start_date: date })
    setLeaveForm({ ...emptyLeaveForm, profile_id: profile?.id ?? '', start_date: date })
    setModalOpen(true)
  }

  function openOccurrence(o: Occurrence) {
    if (o.edu) {
      setEditing(null)
      setViewOnly({ title: o.edu.title, lines: [`교육일정 · ${o.edu.event_date}${o.edu.event_time ? ' ' + o.edu.event_time : ''}`, '교육일정 메뉴에서 관리합니다.'] })
      setModalOpen(true)
      return
    }
    if (o.leave) {
      const l = o.leave
      setEditing(null)
      if (!canEditLeave(l)) {
        setEditingLeave(null)
        setViewOnly({
          title: o.title,
          lines: [
            `${l.start_date}${l.end_date ? ' ~ ' + l.end_date : ''} · ${fmtDays(countLeaveDays(l))}일`,
            ...(l.memo ? [l.memo] : []),
          ],
        })
        setModalOpen(true)
        return
      }
      setViewOnly(null)
      setMode('leave')
      setEditingLeave(l)
      setLeaveForm({
        profile_id: l.profile_id,
        start_date: l.start_date,
        end_date: l.end_date ?? '',
        leave_type: l.leave_type,
        memo: l.memo ?? '',
      })
      setModalOpen(true)
      return
    }
    const e = o.event!
    setEditingLeave(null)
    if (!canEdit(e)) {
      setEditing(null)
      setViewOnly({
        title: e.title,
        lines: [
          `${e.start_date}${e.end_date ? ' ~ ' + e.end_date : ''}${e.event_time ? ' ' + e.event_time : ''}`,
          `공개 범위: ${VISIBILITY_LABEL[e.visibility] ?? e.visibility} · ${REPEAT_LABEL[e.repeat]}`,
          ...(e.visibility === 'managers' ? [`볼 수 있는 사람: ${viewerNames(e)}`] : []),
          ...(e.memo ? [e.memo] : []),
        ],
      })
      setModalOpen(true)
      return
    }
    setViewOnly(null)
    setMode('event')
    setEditing(e)
    setForm({
      title: e.title,
      memo: e.memo ?? '',
      start_date: e.start_date,
      end_date: e.end_date ?? '',
      event_time: e.event_time ?? '',
      visibility: e.visibility,
      repeat: e.repeat,
      repeat_until: e.repeat_until ?? '',
      color: e.color in COLORS ? e.color : 'slate',
      viewer_ids: e.viewer_ids ?? [],
    })
    setModalOpen(true)
  }

  function viewerNames(e: ScheduleEvent) {
    const ids = [e.owner_id, ...(e.viewer_ids ?? []).filter((id) => id !== e.owner_id)]
    return ids.map((id) => peopleName.get(id) ?? '(조회 불가)').join(', ')
  }

  function toggleViewer(id: string) {
    setForm((f) => ({
      ...f,
      viewer_ids: f.viewer_ids.includes(id) ? f.viewer_ids.filter((v) => v !== id) : [...f.viewer_ids, id],
    }))
  }

  function closeModal() {
    setPeopleQuery('')
    setModalOpen(false)
    setEditing(null)
    setEditingLeave(null)
    setViewOnly(null)
  }

  async function handleLeaveSubmit(ev: FormEvent) {
    ev.preventDefault()
    const f = leaveForm
    if (!f.profile_id) return alert('연차를 사용할 직원을 선택하세요.')
    const end = f.leave_type === 'full' && f.end_date && f.end_date !== f.start_date ? f.end_date : null
    if (end && end < f.start_date) return alert('종료일이 시작일보다 빠릅니다.')
    const payload = { profile_id: f.profile_id, start_date: f.start_date, end_date: end, leave_type: f.leave_type, memo: f.memo.trim() }
    if (f.leave_type !== 'full' && !isWorkday(f.start_date)) return alert('주말·공휴일에는 반차를 등록할 수 없습니다. 평일을 선택하세요.')
    if (countLeaveDays(payload) === 0) return alert('선택한 기간에 평일이 없습니다. (주말·공휴일은 연차에서 빠집니다)')
    setSaving(true)
    const { error } = editingLeave
      ? await supabase
          .from('annual_leaves')
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq('id', editingLeave.id)
      : await supabase.from('annual_leaves').insert({ ...payload, created_by: profile!.id })
    setSaving(false)
    if (error) return alert('연차 ' + (editingLeave ? '수정' : '등록') + ' 실패: ' + error.message)
    closeModal()
    load()
  }

  async function removeLeave() {
    if (!editingLeave) return
    if (!confirm('이 연차를 삭제할까요? 임금명세서의 남은 연차수도 다시 늘어납니다.')) return
    const { error } = await supabase.from('annual_leaves').delete().eq('id', editingLeave.id)
    if (error) return alert('삭제 실패: ' + error.message)
    closeModal()
    load()
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault()
    if (form.end_date && form.end_date < form.start_date) return alert('종료일이 시작일보다 빠릅니다.')
    if (form.visibility === 'managers' && form.viewer_ids.length === 0) return alert('이 일정을 볼 사람을 한 명 이상 선택하세요.')
    const payload = {
      title: form.title.trim(),
      memo: form.memo.trim(),
      start_date: form.start_date,
      end_date: form.end_date && form.end_date !== form.start_date ? form.end_date : null,
      event_time: form.event_time,
      visibility: canUse[form.visibility] ? form.visibility : 'private',
      repeat: form.repeat,
      repeat_until: form.repeat !== 'none' && form.repeat_until ? form.repeat_until : null,
      color: form.color,
      viewer_ids: form.visibility === 'managers' ? form.viewer_ids : [],
    }
    setSaving(true)
    const { error } = editing
      ? await supabase
          .from('schedule_events')
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq('id', editing.id)
      : await supabase.from('schedule_events').insert({ ...payload, owner_id: profile!.id })
    setSaving(false)
    if (error) return alert((editing ? '수정' : '등록') + ' 실패: ' + error.message)
    closeModal()
    load()
  }

  async function remove() {
    if (!editing) return
    const msg = editing.repeat === 'none' ? '이 일정을 삭제할까요?' : '반복 일정 전체가 삭제됩니다. 삭제할까요?'
    if (!confirm(msg)) return
    const { error } = await supabase.from('schedule_events').delete().eq('id', editing.id)
    if (error) return alert('삭제 실패: ' + error.message)
    closeModal()
    load()
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">일정 달력</h1>
          <p className="text-sm text-slate-500 mt-1">
            날짜를 누르면 일정·연차·반차를 등록하고, 일정을 누르면 수정·삭제할 수 있습니다. 공개 범위(개인·프로인스컴퍼니·관리자·전체)에 따라 보이는 사람이 달라집니다.
          </p>
        </div>
        <button
          onClick={() => openCreate(today.startsWith(monthPrefix) ? today : ymd(cursor.y, cursor.m, 1))}
          className="bg-slate-800 text-white rounded-md px-4 py-2 text-sm font-medium"
        >
          + 일정 등록
        </button>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button onClick={() => moveMonth(-1)} className="w-8 h-8 rounded-md border border-slate-300 bg-white hover:bg-slate-50" aria-label="이전 달">
              ‹
            </button>
            <h2 className="text-lg font-bold text-slate-800 min-w-32 text-center">
              {cursor.y}년 {cursor.m + 1}월
            </h2>
            <button onClick={() => moveMonth(1)} className="w-8 h-8 rounded-md border border-slate-300 bg-white hover:bg-slate-50" aria-label="다음 달">
              ›
            </button>
            <button
              onClick={() => setCursor({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 })}
              className="ml-1 px-3 h-8 rounded-md border border-slate-300 bg-white text-sm hover:bg-slate-50"
            >
              오늘
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
            {(
              [
                ['private', '개인'],
                ['hq', '프로인스컴퍼니'],
                ['managers', '관리자'],
                ['shared', '전체'],
                ['edu', '교육일정'],
                ['leave', '연차'],
              ] as const
            )
              .filter(([k]) => (k !== 'hq' && k !== 'leave') || canUse.hq)
              .map(([k, label]) => (
              <label key={k} className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={show[k]} onChange={() => setShow((s) => ({ ...s, [k]: !s[k] }))} />
                {label}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-stretch gap-3">
          {leaveBalances.length > 0 && <LeaveBalances month0={cursor.m} rows={leaveBalances} />}
          {[-1, 1].map((d) => {
            const n = cursor.m + d
            const y = cursor.y + Math.floor(n / 12)
            const m = ((n % 12) + 12) % 12
            return <MiniMonth key={d} year={y} month0={m} today={today} onClick={() => moveMonth(d)} />
          })}
        </div>
      </div>

      <div className="bg-white rounded-xl shadow overflow-hidden">
        <div className="grid grid-cols-7 bg-slate-100 text-xs font-semibold text-slate-600">
          {WEEKDAYS.map((w, i) => (
            <div key={w} className={`px-2 py-2 ${i === 0 ? 'text-red-500' : i === 6 ? 'text-blue-500' : ''}`}>
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {grid.days.map((d, i) => {
            const inMonth = d.startsWith(monthPrefix)
            const dow = i % 7
            const holiday = HOLIDAYS[d]
            const items = byDate.get(d) ?? []
            const red = dow === 0 || !!holiday
            return (
              <div
                key={d}
                onClick={() => openCreate(d)}
                className={`min-h-28 border-t border-l border-slate-100 p-1.5 cursor-pointer hover:bg-slate-50 ${dow === 0 ? 'border-l-0' : ''} ${inMonth ? '' : 'bg-slate-50/60'}`}
              >
                <div className="flex items-baseline gap-1.5 mb-1">
                  <span
                    className={`text-sm font-semibold w-6 h-6 inline-flex items-center justify-center rounded-full ${
                      d === today ? 'bg-slate-800 text-white' : red ? 'text-red-500' : dow === 6 ? 'text-blue-500' : 'text-slate-700'
                    } ${inMonth ? '' : 'opacity-40'}`}
                  >
                    {Number(d.slice(8))}
                  </span>
                  {holiday && <span className={`text-[11px] text-red-500 truncate ${inMonth ? '' : 'opacity-40'}`}>{holiday}</span>}
                </div>
                <div className={`space-y-0.5 ${inMonth ? '' : 'opacity-50'}`}>
                  {items.slice(0, 4).map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        openOccurrence(o)
                      }}
                      title={o.title}
                      className={`w-full text-left text-[11px] leading-tight rounded px-1.5 py-0.5 truncate ${o.chip}`}
                    >
                      {o.continued && '↳ '}
                      {o.time && <span className="font-semibold mr-1">{o.time}</span>}
                      {o.event && o.event.visibility !== 'private' && !o.continued && <span className="mr-0.5">{VIS_ICON[o.event.visibility]}</span>}
                      {o.title}
                    </button>
                  ))}
                  {items.length > 4 && <p className="text-[11px] text-slate-400 px-1">+{items.length - 4}개 더</p>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {loading && <p className="text-center text-slate-400 text-sm">불러오는 중…</p>}

      <div className="bg-white rounded-xl shadow p-5">
        <div className={`flex items-center justify-between ${listHidden ? '' : 'mb-3'}`}>
          <p className="text-sm font-semibold text-slate-800">
            {cursor.m + 1}월 일정 목록 <span className="font-normal text-slate-400">({monthList.length - hiddenInMonth}건)</span>
            {hiddenInMonth > 0 && (
              <button
                type="button"
                onClick={() => setShowHiddenItems((v) => !v)}
                className="ml-2 text-xs font-normal text-slate-400 hover:text-slate-700 hover:underline"
              >
                {showHiddenItems ? '숨긴 일정 가리기' : `숨긴 일정 ${hiddenInMonth}건 보기`}
              </button>
            )}
          </p>
          <button type="button" onClick={toggleList} className="text-xs text-slate-500 hover:text-slate-800 hover:underline">
            {listHidden ? '목록 보기 ▾' : '목록 숨기기 ▴'}
          </button>
        </div>
        {listHidden ? null : visibleMonthList.length === 0 ? (
          <p className="text-sm text-slate-400 py-4 text-center">이번 달 일정이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visibleMonthList.map((o) => (
              <li key={o.key} className={`flex items-start gap-2 ${hiddenItems.has(itemId(o)) ? 'opacity-40' : ''}`}>
                <button type="button" onClick={() => openOccurrence(o)} className="flex-1 min-w-0 flex items-start gap-3 py-2 text-left hover:bg-slate-50">
                  <span className={`shrink-0 w-20 text-sm whitespace-nowrap ${HOLIDAYS[o.date] || fromKey(o.date).getUTCDay() === 0 ? 'text-red-500' : 'text-slate-500'}`}>
                    {Number(o.date.slice(5, 7))}/{Number(o.date.slice(8))} ({WEEKDAYS[fromKey(o.date).getUTCDay()]})
                  </span>
                  <span className="shrink-0 w-12 text-sm text-slate-500">{o.time}</span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 text-sm text-slate-800">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${o.edu ? 'bg-sky-500' : o.leave ? 'bg-teal-500' : (COLORS[o.event!.color] ?? COLORS.slate).dot}`} />
                      {o.title}
                      {o.event && o.event.visibility !== 'private' && <span className="text-[11px] text-slate-400">{VISIBILITY_LABEL[o.event.visibility]}</span>}
                      {o.event && o.event.repeat !== 'none' && <span className="text-[11px] text-slate-400">{REPEAT_LABEL[o.event.repeat]}</span>}
                      {o.leave && (
                        <span className="text-[11px] text-slate-400">
                          {o.leave.end_date ? `~${Number(o.leave.end_date.slice(5, 7))}/${Number(o.leave.end_date.slice(8))} · ` : ''}
                          {fmtDays(countLeaveDays(o.leave))}일
                        </span>
                      )}
                    </span>
                    {o.event?.memo && <span className="block text-xs text-slate-500 mt-0.5 whitespace-pre-line">{o.event.memo}</span>}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleHiddenItem(itemId(o))}
                  title={o.event && o.event.repeat !== 'none' ? '반복 일정은 모든 회차가 목록에서 함께 숨겨집니다' : '목록에서만 숨기고 달력에는 그대로 보입니다'}
                  className="shrink-0 mt-2 text-xs text-slate-400 hover:text-slate-700 px-1"
                >
                  {hiddenItems.has(itemId(o)) ? '다시 보이기' : '숨기기'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={closeModal}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-5" onClick={(e) => e.stopPropagation()}>
            {viewOnly ? (
              <div className="space-y-3">
                <h3 className="font-semibold text-slate-800">{viewOnly.title}</h3>
                {viewOnly.lines.map((l, i) => (
                  <p key={i} className="text-sm text-slate-600 whitespace-pre-line">
                    {l}
                  </p>
                ))}
                <div className="flex justify-end">
                  <button onClick={closeModal} className="text-sm text-slate-500 px-4 py-2">
                    닫기
                  </button>
                </div>
              </div>
            ) : mode === 'leave' ? (
              <form onSubmit={handleLeaveSubmit} className="space-y-3">
                {!editingLeave ? (
                  <ModeTabs mode={mode} onChange={setMode} />
                ) : (
                  <h3 className="font-semibold text-slate-800">연차·반차 수정</h3>
                )}
                <label className="block text-xs text-slate-500 space-y-1">
                  <span>직원</span>
                  {canManageLeaves ? (
                    <select
                      required
                      value={leaveForm.profile_id}
                      onChange={(e) => setLeaveForm((f) => ({ ...f, profile_id: e.target.value }))}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm text-slate-800"
                    >
                      <option value="">선택</option>
                      {people
                        .filter((p) => p.org_id === 'hq')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.title ? ` (${p.title})` : ''}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <p className="text-sm text-slate-800 py-1.5">{peopleName.get(leaveForm.profile_id) ?? profile?.name}</p>
                  )}
                </label>
                <div role="group" aria-label="구분" className="text-xs text-slate-500 space-y-1">
                  <span>구분</span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['full', '연차', '종일'],
                        ['am', '오전반차', '0.5일'],
                        ['pm', '오후반차', '0.5일'],
                      ] as const
                    ).map(([k, label, days]) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={leaveForm.leave_type === k}
                        onClick={() => setLeaveForm((f) => ({ ...f, leave_type: k }))}
                        className={`rounded-md border px-2 py-2 text-sm font-semibold ${
                          leaveForm.leave_type === k ? 'border-teal-600 bg-teal-50 text-teal-700' : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {label} <span className="inline-block text-xs font-normal">{days}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-500 space-y-1">
                    <span>날짜</span>
                    <input
                      required
                      type="date"
                      value={leaveForm.start_date}
                      onChange={(e) => setLeaveForm((f) => ({ ...f, start_date: e.target.value }))}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm text-slate-800"
                    />
                  </label>
                  {leaveForm.leave_type === 'full' && (
                    <label className="text-xs text-slate-500 space-y-1">
                      <span>종료일 (여러 날일 때)</span>
                      <input
                        type="date"
                        min={leaveForm.start_date}
                        value={leaveForm.end_date}
                        onChange={(e) => setLeaveForm((f) => ({ ...f, end_date: e.target.value }))}
                        className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm text-slate-800"
                      />
                    </label>
                  )}
                </div>
                {leaveForm.start_date && leaveForm.leave_type !== 'full' && !isWorkday(leaveForm.start_date) ? (
                  <p className="text-xs text-red-600">주말·공휴일에는 반차를 등록할 수 없습니다. 평일을 선택하세요.</p>
                ) : leaveForm.start_date && (
                  <p className="text-xs text-slate-500">
                    사용 일수{' '}
                    <span className="font-semibold text-slate-800">
                      {fmtDays(
                        countLeaveDays({
                          start_date: leaveForm.start_date,
                          end_date: leaveForm.leave_type === 'full' && leaveForm.end_date >= leaveForm.start_date ? leaveForm.end_date || null : null,
                          leave_type: leaveForm.leave_type,
                        }),
                      )}
                      일
                    </span>{' '}
                    (주말·공휴일 제외) · 임금명세서의 남은 연차수에서 차감됩니다.
                  </p>
                )}
                <input
                  placeholder="메모 (선택)"
                  value={leaveForm.memo}
                  onChange={(e) => setLeaveForm((f) => ({ ...f, memo: e.target.value }))}
                  className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm"
                />
                <div className="flex items-center gap-2">
                  <button type="submit" disabled={saving} className="bg-slate-800 text-white rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50">
                    {editingLeave ? '수정 저장' : leaveForm.leave_type === 'full' ? '연차 등록' : '반차 등록'}
                  </button>
                  <button type="button" onClick={closeModal} className="text-sm text-slate-500 px-4 py-2">
                    취소
                  </button>
                  {editingLeave && (
                    <button type="button" onClick={removeLeave} className="ml-auto text-sm text-red-500 hover:underline px-2 py-2">
                      삭제
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                {!editing && isHq ? (
                  <ModeTabs mode={mode} onChange={setMode} />
                ) : (
                  <h3 className="font-semibold text-slate-800">{editing ? '일정 수정' : '일정 등록'}</h3>
                )}
                <input
                  required
                  autoFocus
                  placeholder="제목 (예: 거래처 미팅)"
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm"
                />
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-xs text-slate-500 space-y-1">
                    <span>날짜</span>
                    <input
                      required
                      type="date"
                      value={form.start_date}
                      onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm text-slate-800"
                    />
                  </label>
                  <label className="text-xs text-slate-500 space-y-1">
                    <span>종료일 (여러 날일 때)</span>
                    <input
                      type="date"
                      min={form.start_date}
                      value={form.end_date}
                      onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm text-slate-800"
                    />
                  </label>
                  <label className="text-xs text-slate-500 space-y-1">
                    <span>시간 (비우면 종일)</span>
                    <input
                      type="time"
                      value={form.event_time}
                      onChange={(e) => setForm((f) => ({ ...f, event_time: e.target.value }))}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm text-slate-800"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-500 space-y-1">
                    <span>반복</span>
                    <select
                      value={form.repeat}
                      onChange={(e) => setForm((f) => ({ ...f, repeat: e.target.value as ScheduleRepeat }))}
                      className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm text-slate-800"
                    >
                      <option value="none">반복 없음</option>
                      <option value="monthly">매월 {form.start_date ? Number(form.start_date.slice(8)) + '일' : ''}</option>
                      <option value="yearly">
                        매년 {form.start_date ? `${Number(form.start_date.slice(5, 7))}월 ${Number(form.start_date.slice(8))}일` : ''}
                      </option>
                    </select>
                  </label>
                  {form.repeat !== 'none' && (
                    <label className="text-xs text-slate-500 space-y-1">
                      <span>반복 종료일 (비우면 계속)</span>
                      <input
                        type="date"
                        min={form.start_date}
                        value={form.repeat_until}
                        onChange={(e) => setForm((f) => ({ ...f, repeat_until: e.target.value }))}
                        className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm text-slate-800"
                      />
                    </label>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm text-slate-700">
                    {VISIBILITY_OPTIONS.map((v) => (
                      <label key={v.key} className={`flex items-center gap-1.5 ${canUse[v.key] ? '' : 'opacity-40'}`} title={canUse[v.key] ? '' : v.denied}>
                        <input
                          type="radio"
                          name="visibility"
                          disabled={!canUse[v.key]}
                          checked={form.visibility === v.key}
                          onChange={() => setForm((f) => ({ ...f, visibility: v.key }))}
                        />
                        {v.label}
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {Object.entries(COLORS).map(([k, c]) => (
                      <button
                        key={k}
                        type="button"
                        title={c.label}
                        onClick={() => setForm((f) => ({ ...f, color: k }))}
                        className={`w-5 h-5 rounded-full ${c.dot} ${form.color === k ? 'ring-2 ring-offset-1 ring-slate-800' : ''}`}
                      />
                    ))}
                  </div>
                </div>
                {form.visibility === 'managers' && (
                  <div className="border border-slate-200 rounded-md p-2 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">
                        볼 사람 선택 <span className="font-semibold text-slate-700">{form.viewer_ids.length}명</span> (등록자는 항상 볼 수 있음)
                      </p>
                      <input
                        placeholder="이름 검색"
                        value={peopleQuery}
                        onChange={(e) => setPeopleQuery(e.target.value)}
                        className="border border-slate-300 rounded px-2 py-1 text-xs w-32"
                      />
                    </div>
                    {form.viewer_ids.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {form.viewer_ids.map((id) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => toggleViewer(id)}
                            className="text-[11px] bg-violet-100 text-violet-800 rounded-full px-2 py-0.5 hover:bg-violet-200"
                          >
                            {peopleName.get(id) ?? '(조회 불가)'} ✕
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="max-h-40 overflow-y-auto grid grid-cols-2 gap-x-3">
                      {people
                        .filter((p) => p.id !== profile?.id && (!peopleQuery || p.name.includes(peopleQuery.trim())))
                        .map((p) => (
                          <label key={p.id} className="flex items-center gap-1.5 text-sm text-slate-700 py-0.5 cursor-pointer">
                            <input type="checkbox" checked={form.viewer_ids.includes(p.id)} onChange={() => toggleViewer(p.id)} />
                            <span className="truncate">
                              {p.name}
                              {p.title && <span className="text-xs text-slate-400 ml-1">{p.title}</span>}
                            </span>
                          </label>
                        ))}
                    </div>
                  </div>
                )}
                <textarea
                  placeholder="메모"
                  rows={3}
                  value={form.memo}
                  onChange={(e) => setForm((f) => ({ ...f, memo: e.target.value }))}
                  className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm"
                />
                <div className="flex items-center gap-2">
                  <button type="submit" disabled={saving} className="bg-slate-800 text-white rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50">
                    {editing ? '수정 저장' : '등록'}
                  </button>
                  <button type="button" onClick={closeModal} className="text-sm text-slate-500 px-4 py-2">
                    취소
                  </button>
                  {editing && (
                    <button type="button" onClick={remove} className="ml-auto text-sm text-red-500 hover:underline px-2 py-2">
                      삭제
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// 등록 모달 상단의 일정/연차 전환 탭
function ModeTabs({ mode, onChange }: { mode: 'event' | 'leave'; onChange: (m: 'event' | 'leave') => void }) {
  return (
    <div className="flex gap-1 bg-slate-100 rounded-lg p-1 w-fit">
      {(
        [
          ['event', '일정 등록'],
          ['leave', '연차·반차 등록'],
        ] as const
      ).map(([k, label]) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          className={`px-3 py-1 rounded-md text-sm font-semibold ${mode === k ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

// 미니 달력 왼쪽의 본사 직원별 남은 연차
function LeaveBalances({ month0, rows }: { month0: number; rows: { id: string; name: string; summary: LeaveSummary | null; note: string }[] }) {
  return (
    <div className="bg-white rounded-lg shadow-sm border border-slate-200 px-2.5 py-2">
      <p className="text-xs font-bold text-slate-700 mb-1">
        남은 연차 <span className="font-normal text-slate-400">{month0 + 1}월 말 기준</span>
      </p>
      <div className="grid grid-flow-col grid-rows-6 gap-x-4 text-[11px] leading-4">
        {rows.map(({ id, name, summary: s, note }) => (
          <div
            key={id}
            className="flex justify-between gap-2 whitespace-nowrap"
            title={s ? `${name}: 연차 ${s.entitlement}일 중 ${fmtDays(s.used)}일 사용${s.planned > 0 ? ` · 이후 예정 ${fmtDays(s.planned)}일` : ''}` : `${name}: ${note}`}
          >
            <span className="text-slate-600">{name}</span>
            <span className={`font-semibold tabular-nums ${!s ? 'text-slate-300' : s.remaining < 0 ? 'text-red-600' : 'text-teal-700'}`}>
              {s ? `${fmtDays(s.remaining)}일` : '-'}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// 탁상 달력 상단처럼 전월·익월을 작게 보여주는 미니 달력. 누르면 그 달로 이동한다.
function MiniMonth({ year, month0, today, onClick }: { year: number; month0: number; today: string; onClick: () => void }) {
  const first = ymd(year, month0, 1)
  const firstDow = fromKey(first).getUTCDay()
  const dim = daysInMonth(year, month0)
  const cells: (string | null)[] = [...Array(firstDow).fill(null), ...Array.from({ length: dim }, (_, i) => ymd(year, month0, i + 1))]
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${year}년 ${month0 + 1}월로 이동`}
      className="bg-white rounded-lg shadow-sm border border-slate-200 px-2.5 py-2 hover:border-slate-400 text-left"
    >
      <p className="text-xs font-bold text-slate-700 mb-1">
        {month0 + 1}월 <span className="font-normal text-slate-400">{year}</span>
      </p>
      <div className="grid grid-cols-7 gap-x-1 text-[10px] leading-4 text-center tabular-nums">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={i === 0 ? 'text-red-400' : i === 6 ? 'text-blue-400' : 'text-slate-400'}>
            {w}
          </span>
        ))}
        {cells.map((d, i) =>
          d ? (
            <span
              key={d}
              className={`w-4 ${
                d === today ? 'bg-slate-800 text-white rounded-full' : i % 7 === 0 || HOLIDAYS[d] ? 'text-red-500' : i % 7 === 6 ? 'text-blue-500' : 'text-slate-600'
              }`}
            >
              {Number(d.slice(8))}
            </span>
          ) : (
            <span key={`b${i}`} />
          )
        )}
      </div>
    </button>
  )
}
