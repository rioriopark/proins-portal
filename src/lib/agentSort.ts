import type { OrgType, Organization } from './types'

// 담당자 목록 노출 우선순위: 조직(본사>직영>지점) > 직급 > 사번.
// 조직관리(Orgs.tsx)의 직급 추천 목록과 같은 순서를 그대로 우선순위로 쓴다.
export const AGENT_GRADES = [
  '지사장', '본부장', '지점장', '지점장(직영, 인큐)', '지점장(직영, 선임)',
  '본부장(직영사업단)', '직영대표', 'FC_마스터', 'FC_엘리트', 'FC_프로', 'FC',
]

// FC 직급(FC, FC_프로, FC_엘리트 등)인지. FC에게는 화면에서 지급률(%)을 표시하지 않는다(금액 계산에는 영향 없음).
export function isFcTitle(title: string | null | undefined): boolean {
  return /^FC/i.test(title?.trim() ?? '')
}

export const ORG_TYPE_PRIORITY: Record<OrgType, number> = { HQ: 0, REGION: 1, CENTER: 2, STORE: 3 }

export function orgPriority(orgId: string, orgsById: Map<string, Organization>): number {
  const type = orgsById.get(orgId)?.type
  return type ? ORG_TYPE_PRIORITY[type] : 99
}

// 조직을 최상위 조직(본사)의 직속 하위 조직 단위(관리조직: 본사직영, 각 지점 등)로 묶기 위해,
// parent_id를 타고 올라가 "부모가 최상위(본사)이거나 자기 자신이 최상위인" 조직을 찾아 반환한다.
export function topLevelOrgId(orgId: string, orgsById: Map<string, Organization>): string {
  let node = orgsById.get(orgId)
  if (!node) return orgId
  while (node.parent_id) {
    const parent = orgsById.get(node.parent_id)
    if (!parent || !parent.parent_id) return node.id
    node = parent
  }
  return node.id
}

// 화면에 표시할 소속 이름. 조직도 상위 조직부터 이어 붙이되 최상위(본사)는 생략한다. 예: "올인슈지사 부천지점"
// 최상위 조직에 직접 속한 사람은 그 조직 이름을 그대로 쓴다. 조직을 찾을 수 없으면 빈 문자열.
export function orgPathName(orgId: string, orgsById: Map<string, Organization>): string {
  const names: string[] = []
  const seen = new Set<string>()
  let node = orgsById.get(orgId)
  while (node && !seen.has(node.id)) {
    seen.add(node.id)
    if (node.parent_id || names.length === 0) names.unshift(node.name)
    node = node.parent_id ? orgsById.get(node.parent_id) : undefined
  }
  return names.join(' ')
}

export function titleRank(title: string): number {
  const idx = AGENT_GRADES.indexOf(title)
  if (idx >= 0) return idx
  const found = AGENT_GRADES.findIndex((g) => title && title.includes(g))
  return found >= 0 ? found : AGENT_GRADES.length
}

// 담당자 이메일이 "{사번}@proins.local" 형식이면 사번(숫자)을 뽑아 정렬 기준으로 쓴다.
export function agentCode(email: string): string {
  const m = email.match(/^(\d+)@/)
  return m ? m[1] : email
}

export function compareAgentCode(a: string, b: string): number {
  const na = Number(a)
  const nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb) && a !== '' && b !== '') return na - nb
  return a.localeCompare(b)
}

export interface AgentSortInfo {
  org_id: string
  title: string
  email: string
}

// 조직 > 직급 > 사번 순으로 비교한다. 같은 소속(org_id)끼리는 붙어서 표시되도록 org_id도 함께 비교한다.
export function compareByOrgGradeCode(a: AgentSortInfo, b: AgentSortInfo, orgsById: Map<string, Organization>): number {
  const pa = orgPriority(a.org_id, orgsById)
  const pb = orgPriority(b.org_id, orgsById)
  if (pa !== pb) return pa - pb
  if (a.org_id !== b.org_id) return a.org_id.localeCompare(b.org_id)
  const ra = titleRank(a.title)
  const rb = titleRank(b.title)
  if (ra !== rb) return ra - rb
  return compareAgentCode(agentCode(a.email), agentCode(b.email))
}
