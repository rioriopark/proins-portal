import { supabase } from './supabase'
import { buildShareMap, expandShares, fetchContractShares, type SharedContract } from './contractShares'
import type { Contract, Profile } from './types'

// 하부조직 수수료: 지점장이 같은 조직(지점) 소속 담당자의 계약에서 받는 수수료.
// - 관리수수료 = 소속 담당자 계약의 건별수수료 × (지점장 지급률 - 담당자 지급률), 장기/일반(자동차 포함) 각각
// - 성과수수료 = 소속 담당자 일반 계약의 성과수수료 × (지점장 일반성과율 - 담당자 일반성과율)
// 차액 방식이라 지점장과 비율이 같은 팀장의 계약에서는 0원이고, 같은 계약에 수수료가 두 번 나가지 않는다.
// 지급 대상은 조직관리에서 ORG_COMMISSION_KEY 권한을 받은 사람뿐이다(다른 조직의 관리자는 기존대로).

export interface OrgMember {
  key: string
  name: string
  title: string
  rate_long: number
  rate_general: number
  general_performance_rate: number
}

export interface OrgCommissionRow {
  key: string
  name: string
  title: string
  longBase: number
  longRate: number
  generalBase: number
  generalRate: number
  mgmtFee: number
  performanceBase: number
  performanceRate: number
  performance: number
}

type Rates = Pick<Profile, 'rate_long' | 'rate_general' | 'general_performance_rate'>

// 0.9 - 0.7 = 0.20000000000000007 같은 소수 오차가 원 단위 반올림에 섞이지 않게 한다.
// 담당자 비율이 지점장보다 높으면 차감하지 않고 0으로 둔다.
function rateDiff(head: number, member: number) {
  return Math.max(0, Math.round(((head || 0) - (member || 0)) * 1e6) / 1e6)
}

// 담당자 본인 명세서의 '지급률 자동계산'과 같은 범위로 집계한다:
// 장기는 계약월(보험시기, 없으면 정산년월)이 전월인 건, 일반/자동차는 정산년월이 지급월인 건.
export function calcOrgCommission(
  head: Rates,
  members: OrgMember[],
  contractsByMember: Map<string, Contract[]>,
  month: string,
  contractMonth: string,
): OrgCommissionRow[] {
  return members.map((m) => {
    let longBase = 0
    let generalBase = 0
    let performanceBase = 0
    for (const c of contractsByMember.get(m.key) ?? []) {
      if (c.category === '장기') {
        if ((c.receipt_date?.slice(0, 7) || c.month) === contractMonth) longBase += c.commission
      } else if (c.month === month && (c.category === '일반' || c.category === '자동차')) {
        generalBase += c.commission
        if (c.category === '일반') performanceBase += c.performance_commission
      }
    }
    const longRate = rateDiff(head.rate_long, m.rate_long)
    const generalRate = rateDiff(head.rate_general, m.rate_general)
    const performanceRate = rateDiff(head.general_performance_rate, m.general_performance_rate)
    return {
      key: m.key,
      name: m.name,
      title: m.title,
      longBase,
      longRate,
      generalBase,
      generalRate,
      mgmtFee: Math.round(longBase * longRate + generalBase * generalRate),
      performanceBase,
      performanceRate,
      performance: Math.round(performanceBase * performanceRate),
    }
  })
}

// 급여 계산에 쓰이므로 일부만 조회된 채 계산되지 않도록, 실패하면 예외를 던지고 1000행씩 끝까지 가져온다.
async function fetchContracts(column: 'agent_id' | 'agent_email' | 'policy_no', values: string[], period: string) {
  const rows: Contract[] = []
  if (values.length === 0) return rows
  for (let from = 0; ; from += 1000) {
    let query = supabase.from('contracts').select('*').in(column, values).or(period)
    // 가입 전 담당자의 계약은 이메일로만 연결돼 있다.
    if (column === 'agent_email') query = query.is('agent_id', null)
    const { data, error } = await query.order('id').range(from, from + 999)
    if (error) throw new Error(error.message)
    rows.push(...((data as Contract[]) ?? []))
    if (!data || data.length < 1000) return rows
  }
}

export async function loadOrgCommission(
  head: Profile,
  month: string,
  contractMonth: string,
): Promise<OrgCommissionRow[]> {
  const [profiles, invites, shareRows] = await Promise.all([
    supabase.from('profiles').select('*').eq('org_id', head.org_id).neq('id', head.id).order('name'),
    supabase.from('pending_invites').select('*').eq('org_id', head.org_id).order('name'),
    fetchContractShares(),
  ])
  if (profiles.error) throw new Error(profiles.error.message)
  if (invites.error) throw new Error(invites.error.message)

  const toMember = (p: Profile, key: string, name: string): OrgMember => ({
    key,
    name,
    title: p.title ?? '',
    rate_long: p.rate_long,
    rate_general: p.rate_general,
    general_performance_rate: p.general_performance_rate,
  })
  const ids = profiles.data.map((p) => p.id as string)
  const emails = invites.data.map((p) => p.email as string)
  const members = [
    ...profiles.data.map((p) => toMember(p, p.id, p.name)),
    ...invites.data.map((p) => toMember(p, p.email, `${p.name} (미가입)`)),
  ]

  const period =
    `month.eq.${month},and(receipt_date.gte.${contractMonth}-01,receipt_date.lt.${month}-01),` +
    `and(receipt_date.is.null,month.eq.${contractMonth})`
  // 비례공동 분배: 다른 조직 명의 계약이라도 소속 담당자 몫이 있으면 함께 가져와 비율만큼만 잡는다.
  const sharedPolicyNos = [
    ...new Set(shareRows.filter((r) => r.agent_ids?.some((id) => ids.includes(id))).map((r) => r.policy_no.trim())),
  ]
  const [own, invited, shared] = await Promise.all([
    fetchContracts('agent_id', ids, period),
    fetchContracts('agent_email', emails, period),
    fetchContracts('policy_no', sharedPolicyNos, period),
  ])
  const unique = [...new Map([...own, ...invited, ...shared].map((c) => [c.id, c])).values()]

  const byMember = new Map<string, SharedContract[]>()
  for (const c of expandShares(unique, buildShareMap(shareRows))) {
    const key = c.agent_id ?? c.agent_email
    if (!key) continue
    const list = byMember.get(key)
    if (list) list.push(c)
    else byMember.set(key, [c])
  }
  return calcOrgCommission(head, members, byMember, month, contractMonth)
}
