import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { roleDisplayLabel, type Profile } from '../lib/types'
import { DEMO_MODE } from '../lib/demo'

interface NavItem {
  to: string
  label: string
  end?: boolean
  menuKey?: string
  adminOnly?: boolean
  // adminOnly/menuKey 로 표현할 수 없는 항목별 커스텀 노출 조건 (예: 소속에 따른 분기)
  visible?: (profile: Profile) => boolean
}

interface NavGroup {
  key: string
  label: string
  items: NavItem[]
}

type NavEntry = ({ standalone: true } & NavItem) | ({ standalone: false } & NavGroup)

// 계약 등록/조회(계약업무)와 급여성 서류(정산)를 분리하고, 공지사항 묶음은 한 단계 더 들어가면
// 클릭이 늘어나기만 해서(업무지원 > 공지사항 > 시상안) 업무지원 아래 평평하게 둔다.
const NAV: NavEntry[] = [
  { standalone: true, to: '/', label: '메인화면', end: true },
  { standalone: true, to: '/schedule', label: '일정 달력' },
  { standalone: true, to: '/contacts', label: '업무 연락처' },
  {
    standalone: false,
    key: 'contracts',
    label: '계약업무',
    items: [
      { to: '/contracts', label: '계약관리' },
      { to: '/renewals', label: '갱신관리' },
      { to: '/collections', label: '수금관리' },
      { to: '/bulk-import', label: '계약 일괄등록', visible: (p) => p.org_id === 'hq' },
    ],
  },
  {
    standalone: false,
    key: 'settlement',
    label: '정산',
    items: [
      { to: '/statement', label: '수수료명세서', visible: (p) => p.role !== 'agent' || p.org_id !== 'hq' },
      { to: '/wage-statement', label: '임금명세서', visible: (p) => p.org_id === 'hq' },
      { to: '/long-rates', label: '장기 지급률표' },
      { to: '/commission-rules', label: '수수료지급규정' },
    ],
  },
  {
    standalone: false,
    key: 'info',
    label: '업무지원',
    items: [
      { to: '/notices', label: '공지사항' },
      { to: '/education', label: '교육일정' },
      { to: '/board', label: '게시판' },
      { to: '/incentives', label: '시상안' },
    ],
  },
  {
    standalone: false,
    key: 'admin',
    label: '관리자',
    items: [{ to: '/orgs', label: '조직관리', menuKey: 'orgs' }],
  },
  { standalone: true, to: '/my-space', label: '나의공간' },
]

function findOpenKey(pathname: string): string | null {
  for (const entry of NAV) {
    if (!entry.standalone && entry.items.some((i) => pathname === i.to || pathname.startsWith(i.to + '/'))) {
      return entry.key
    }
  }
  return null
}

export default function Layout() {
  const { profile, signOut, can } = useAuth()
  const location = useLocation()
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => {
    const key = findOpenKey(location.pathname)
    return new Set(key ? [key] : [])
  })
  const [drawerOpen, setDrawerOpen] = useState(false)

  // 휴대폰 메뉴가 열려 있는 동안은 뒤 화면 스크롤을 막는다
  useEffect(() => {
    if (!drawerOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [drawerOpen])

  useEffect(() => {
    const key = findOpenKey(location.pathname)
    if (key) setOpenGroups((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  }, [location.pathname])

  if (!profile) return null

  function isVisible(item: NavItem) {
    if (item.visible) return item.visible(profile!)
    return item.adminOnly ? profile!.role !== 'agent' : !item.menuKey || can(item.menuKey)
  }

  function toggleGroup(key: string) {
    setOpenGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const currentLabel = findCurrentLabel(location.pathname)

  const brand = (
    <>
      <div className="w-10 h-10 rounded-xl bg-red-600 flex flex-col items-center justify-center leading-none shrink-0 font-black text-white text-[13px] tracking-tighter">
        <span>PRO</span>
        <span>I NS</span>
      </div>
      <div>
        <p className="font-bold text-sm tracking-wide leading-tight">프로인스</p>
        <p className="text-xs text-white/60 leading-tight mt-0.5">업무포털</p>
      </div>
    </>
  )

  const navLinks = NAV.map((entry) => {
    if (entry.standalone) {
      if (!isVisible(entry)) return null
      return (
        <NavLink
          key={entry.to}
          to={entry.to}
          end={entry.end}
          className={({ isActive }) =>
            `block px-5 py-3 text-sm ${isActive ? 'bg-white/10 font-semibold' : 'text-white/80 hover:bg-white/5'}`
          }
        >
          {entry.label}
        </NavLink>
      )
    }

    const items = entry.items.filter(isVisible)
    if (items.length === 0) return null
    const open = openGroups.has(entry.key)

    return (
      <div key={entry.key}>
        <button
          type="button"
          onClick={() => toggleGroup(entry.key)}
          className="w-full flex items-center justify-between px-5 py-3 text-xs font-semibold text-white/50 uppercase tracking-wide hover:bg-white/5"
        >
          <span>{entry.label}</span>
          <span className={`transition-transform duration-150 ${open ? 'rotate-90' : ''}`}>›</span>
        </button>
        {open && (
          <div>
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `block pl-8 pr-5 py-2.5 text-sm ${isActive ? 'bg-white/10 font-semibold' : 'text-white/80 hover:bg-white/5'}`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        )}
      </div>
    )
  })

  const userBox = (
    <div className="px-5 py-4 border-t border-white/10 text-xs text-white/70">
      <p className="font-medium text-white">{profile.name}</p>
      <p>{profile.title || roleDisplayLabel(profile.role, profile.org_id)}</p>
      <button onClick={signOut} className="mt-3 text-white/60 hover:text-white underline">
        로그아웃
      </button>
    </div>
  )

  return (
    <div className="flex min-h-screen">
      {/* PC(768px 이상): 기존 왼쪽 고정 사이드바 그대로 */}
      <aside className="hidden md:flex w-60 shrink-0 h-screen sticky top-0 flex-col text-white bg-slate-800">
        <div className="px-5 py-6 border-b border-white/10 flex items-center gap-2.5">{brand}</div>
        <nav className="flex-1 py-4 overflow-y-auto">{navLinks}</nav>
        {userBox}
      </aside>

      {/* 휴대폰: 상단 바 + 햄버거 메뉴(왼쪽에서 열리는 서랍) + 하단 탭 바 */}
      <header className="md:hidden fixed top-0 inset-x-0 z-40 h-14 bg-slate-800 text-white flex items-center gap-3 px-3 shadow">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="메뉴 열기"
          className="w-10 h-10 -ml-1 flex items-center justify-center rounded-lg active:bg-white/10"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <p className="flex-1 min-w-0 truncate font-semibold text-[15px]">{currentLabel}</p>
        <NavLink to="/" end aria-label="메인화면" className="w-8 h-8 rounded-lg bg-red-600 flex flex-col items-center justify-center leading-none font-black text-[9px] tracking-tighter">
          <span>PRO</span>
          <span>I NS</span>
        </NavLink>
      </header>

      {drawerOpen && (
        <div className="md:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] flex flex-col text-white bg-slate-800 shadow-xl">
            <div className="px-5 py-5 border-b border-white/10 flex items-center gap-2.5">
              {brand}
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="메뉴 닫기"
                className="ml-auto w-10 h-10 -mr-2 flex items-center justify-center text-2xl text-white/70 rounded-lg active:bg-white/10"
              >
                ×
              </button>
            </div>
            <nav
              className="flex-1 py-2 overflow-y-auto [&_a]:py-3.5 [&_a]:text-[15px]"
              onClick={(e) => {
                // 메뉴 항목을 누르면 이동과 함께 서랍을 닫는다 (그룹 펼치기 버튼은 그대로 둔다)
                if ((e.target as HTMLElement).closest('a')) setDrawerOpen(false)
              }}
            >
              {navLinks}
            </nav>
            {userBox}
          </aside>
        </div>
      )}

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 flex pb-[env(safe-area-inset-bottom)]">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center justify-center gap-0.5 h-14 text-[11px] ${isActive ? 'text-slate-900 font-semibold' : 'text-slate-400'}`
            }
          >
            <TabIcon name={t.icon} />
            {t.label}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="flex-1 flex flex-col items-center justify-center gap-0.5 h-14 text-[11px] text-slate-400"
        >
          <TabIcon name="menu" />
          전체메뉴
        </button>
      </nav>

      <main className="flex-1 min-w-0 px-3 pt-[4.5rem] pb-24 md:p-8 bg-slate-50 min-h-screen">
        {DEMO_MODE && (
          <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-800">
            체험용 데모입니다. 화면의 고객·계약·직원 정보는 모두 가상 데이터이며 주기적으로 초기화됩니다.
          </div>
        )}
        <Outlet />
      </main>
    </div>
  )
}

// 휴대폰 하단 탭 바: 자주 쓰는 메뉴만. 나머지는 "전체메뉴"(서랍)에서.
const TABS: { to: string; label: string; icon: string; end?: boolean }[] = [
  { to: '/', label: '메인', icon: 'home', end: true },
  { to: '/schedule', label: '일정', icon: 'calendar' },
  { to: '/contracts', label: '계약', icon: 'doc' },
  { to: '/contacts', label: '연락처', icon: 'phone' },
]

function TabIcon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
    calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
    phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z',
    menu: 'M4 6h16M4 12h16M4 18h16',
  }
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      <path d={paths[name]} />
    </svg>
  )
}

function findCurrentLabel(pathname: string): string {
  for (const entry of NAV) {
    const items = entry.standalone ? [entry] : entry.items
    for (const i of items) {
      if (i.end ? pathname === i.to : pathname === i.to || pathname.startsWith(i.to + '/')) return i.label
    }
  }
  return '업무포털'
}
