import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchAllRowsOrThrow, supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { GENERAL_PERFORMANCE_VIEW_KEY, ORG_COMMISSION_KEY, type Contract, type ContractCategory, type ContractType, type Organization, type Profile } from '../lib/types'
import { EDITABLE_TYPES, effectiveContractType, shownContractType } from '../lib/contractType'
import { buildShareMap, expandShares, fetchContractShares, type SharedContract } from '../lib/contractShares'
import { loadOrgCommission, type OrgCommissionRow } from '../lib/orgCommission'
import { isFcTitle, orgPathName } from '../lib/agentSort'

function thisMonth() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// 수수료명세서의 지급월은 전월 실적을 기준으로 지급된다. 예: 26년 9월 지급월 명세서는
// 계약관리의 26년 8월(전월)분 신규계약 실적을 적용해 업적현황을 보여준다.
function prevMonth(m: string) {
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(y, mo - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// 'YYYY-MM' 두 값 사이의 개월 수 차이 (to가 from보다 몇 개월 뒤인지).
function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  return (ty - fy) * 12 + (tm - fm)
}

// 위촉직 설계사(사업소득자) 산재보험료/고용보험료 계산 상수 — 근로복지공단이 매년 고시하는
// 특고종사자(보험설계사) 고시금액·요율. "서사업소득 명세.xlsx"(2026-09, 업종: 보험대리점)의
// 참고표를 그대로 옮긴 값이라, 고시가 개정되면 이 값들도 함께 갱신해야 한다.
const INDUSTRIAL_ACCIDENT_WAGE_BASE = 2_401_300 // 산재보험 고시금액(원)
const INDUSTRIAL_ACCIDENT_RATE = 0.007 // 산재보험 사업장요율
const EMPLOYMENT_INS_MIN1 = 850_000 // 고용보험 가입 최저한1(월보수 기준, 미만이면 미가입)
const EMPLOYMENT_INS_MIN2 = 1_330_000 // 고용보험 부과 최저한2(월보수가 이보다 작아도 이 금액으로 부과)
const EMPLOYMENT_INS_RATE = 0.018 // 고용보험 특고요율
const NECESSARY_EXPENSE_RATE = 0.25 // 사업소득 필요경비율(고용보험 월보수 산정에만 쓰임, 소득세 계산에는 미적용)

// 엑셀 ROUNDDOWN(x, -1)과 동일: 10원 단위 절사(음수 없는 금액 전제).
function roundDownTens(x: number) {
  return Math.floor(x / 10) * 10
}

function baseTimesRate(base: number, rate: number) {
  return `${Math.round(base).toLocaleString('ko-KR')} × ${Math.round(rate * 1000) / 10}%`
}

const ZERO_STMT = {
  recruit_first: 0,
  recruit_installment: 0,
  maintain: 0,
  clawback_revive: 0,
  general: 0,
  auto: 0,
  mgmt_fee: 0,
  collection_fee: 0,
  org_performance: 0,
  personal_incentive: 0,
  corporate_incentive: 0,
  general_performance: 0,
  other_incentive: 0,
  taxable_income: 0,
  industrial_accident_ins: 0,
  employment_ins: 0,
  employment_ins_support: 0,
  income_tax: 0,
  resident_tax: 0,
  incentive_offset: 0,
  other_deduction: 0,
  hq_support_offset: 0,
  workplace_cost: 0,
  unit_cost: 0,
  risk_reserve: 0,
  loan: 0,
}
type StmtFields = typeof ZERO_STMT

const INCOME_FIELDS: [keyof StmtFields, string][] = [
  ['recruit_first', '모집초회수수료'],
  ['recruit_installment', '모집분급수수료'],
  ['maintain', '유지'],
  ['clawback_revive', '환수/부활'],
  ['general', '일반'],
  ['auto', '자동차'],
]
const MGMT_FIELDS: [keyof StmtFields, string][] = [
  ['mgmt_fee', '관리수수료'],
  ['collection_fee', '수금수수료'],
]
// 하부조직 수수료 지급 대상(ORG_COMMISSION_KEY)인 지점장에게만 보인다. 본인 계약의 일반성과와 구분한다.
const ORG_FIELDS: [keyof StmtFields, string][] = [
  ['mgmt_fee', '관리수수료'],
  ['org_performance', '성과수수료'],
]
const INCENTIVE_FIELDS: [keyof StmtFields, string][] = [
  ['personal_incentive', '개인시책'],
  ['corporate_incentive', '법인시책'],
  ['general_performance', '일반성과'],
  ['other_incentive', '기타시상'],
]
const TAX_FIELDS: [keyof StmtFields, string][] = [
  ['taxable_income', '과세소득합계'],
  ['industrial_accident_ins', '산재보험'],
  ['employment_ins', '고용보험'],
  ['employment_ins_support', '고용보험지원금'],
  ['income_tax', '소득세'],
  ['resident_tax', '주민세'],
]
const OTHER_DEDUCTION_FIELDS: [keyof StmtFields, string][] = [
  ['incentive_offset', '시상대체'],
  ['other_deduction', '기타공제'],
  ['hq_support_offset', '본사지원품대체'],
  ['workplace_cost', '사업장운영비'],
  ['unit_cost', '사업단운영비'],
]

const CATEGORY_ORDER: ContractCategory[] = ['장기', '일반', '자동차']

const DEDUCTION_SUM_FIELDS: (keyof StmtFields)[] = [
  'industrial_accident_ins',
  'employment_ins',
  'employment_ins_support',
  'income_tax',
  'resident_tax',
  'incentive_offset',
  'other_deduction',
  'hq_support_offset',
  'workplace_cost',
  'unit_cost',
  'risk_reserve',
  'loan',
]
const INCOME_SUM_FIELDS: (keyof StmtFields)[] = [
  'recruit_first',
  'recruit_installment',
  'maintain',
  'clawback_revive',
  'general',
  'auto',
  'mgmt_fee',
  'collection_fee',
  'org_performance',
  'personal_incentive',
  'corporate_incentive',
  'general_performance',
  'other_incentive',
]

export default function Statement() {
  const { profile, can } = useAuth()
  const [month, setMonth] = useState(thisMonth())
  const [agentId, setAgentId] = useState(profile?.id ?? '')
  const [agents, setAgents] = useState<Profile[]>([])
  // 비례공동 분배가 걸린 계약은 이 담당자 몫(비율)만큼으로 나눈 값이 들어 있다(original에 원본).
  const [contracts, setContracts] = useState<SharedContract[]>([])
  // 누구의 계약을 끝까지 불러왔는지. 불러오는 중이거나 실패했을 때 일부 계약만으로 자동계산되지 않게 한다.
  const [contractsOf, setContractsOf] = useState<string | null>(null)
  const [contractsError, setContractsError] = useState('')
  const contractsRequest = useRef(0)
  const [target, setTarget] = useState<Profile | null>(profile)
  const [stmt, setStmt] = useState<StmtFields>(ZERO_STMT)
  // statements.org_performance 컬럼(supabase/org-commission.sql)이 있는지. SQL 실행 전에도 다른 담당자의 저장은 되게 한다.
  const [hasOrgColumn, setHasOrgColumn] = useState(false)
  const [saving, setSaving] = useState(false)
  const [contractListOpen, setContractListOpen] = useState(false)

  // 명세서 상단 "소속"은 조직관리의 조직도에서 가져온다.
  const [orgsById, setOrgsById] = useState<Map<string, Organization>>(new Map())
  useEffect(() => {
    supabase
      .from('organizations')
      .select('*')
      .then(({ data }) => setOrgsById(new Map(((data ?? []) as Organization[]).map((o) => [o.id, o]))))
  }, [])

  const canEdit = can('statement')
  // 적용된 계약 내역에서 계약 자체를 건별로 수정/삭제하는 기능은 계약관리와 동일하게 본사관리자
  // 전용이다(수수료명세서 편집 권한(canEdit)과는 별개 — 계약 원본 데이터를 건드리는 작업이라서).
  const canEditContracts = profile?.role === 'hq_admin'
  // 위촉직 설계사(본사 소속이 아닌 agent)는 직급/관리 조직에 속하지 않아 직급수수료(관리수수료·수금수수료)와
  // 법인 단위 시상(법인시책) 대상이 아니므로 명세서에서 아예 보이지 않게 한다. "일반성과"도 기본적으로는
  // 같은 이유로 숨기지만, 조직관리 화면에서 개별로 예외(view_general_performance)를 부여받은 설계사는 볼 수 있다.
  const isFieldAgent = target?.role === 'agent' && target?.org_id !== 'hq'
  // FC 직급의 명세서에는 지급률을 표시하지 않는다(누가 조회하든 같다).
  const hideRates = isFcTitle(target?.title)
  // 누구의 권한인지 함께 들고 있어, 다른 사람으로 바꾼 직후 이전 사람의 권한으로 계산되지 않게 한다.
  const [grantsOf, setGrantsOf] = useState<{ id: string; keys: Set<string> } | null>(null)
  const [grantsError, setGrantsError] = useState('')
  const grantsLoaded = !!target && grantsOf?.id === target.id
  const targetGrants = grantsLoaded ? grantsOf.keys : new Set<string>()
  useEffect(() => {
    setGrantsError('')
    if (!target) return
    let cancelled = false
    supabase
      .from('menu_permissions')
      .select('menu_key')
      .eq('profile_id', target.id)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setGrantsError(error.message)
        else setGrantsOf({ id: target.id, keys: new Set((data ?? []).map((g) => g.menu_key)) })
      })
    return () => {
      cancelled = true
    }
  }, [target])
  const isOrgHead = !!target && target.org_id !== 'hq' && targetGrants.has(ORG_COMMISSION_KEY)
  const canSeeGeneralPerformance = !isFieldAgent || isOrgHead || targetGrants.has(GENERAL_PERFORMANCE_VIEW_KEY)
  // 지급 대상에서 해제된 뒤에도 이미 저장된 달의 금액은 합계와 맞게 계속 보여준다.
  const showOrgSection = isOrgHead || !!stmt.org_performance
  const mgmtFields = showOrgSection ? MGMT_FIELDS.filter(([k]) => k !== 'mgmt_fee') : MGMT_FIELDS
  const visibleIncentiveFields = INCENTIVE_FIELDS.filter(([k]) => {
    if (k === 'corporate_incentive' && isFieldAgent) return false
    if (k === 'general_performance' && !canSeeGeneralPerformance) return false
    return true
  })

  useEffect(() => {
    if (!profile) return
    if (canEdit) {
      supabase
        .from('profiles')
        .select('*')
        .order('name')
        .then(({ data }) => setAgents(data ?? []))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile])

  useEffect(() => {
    setAgentId(profile?.id ?? '')
  }, [profile])

  // 계약관리 화면과 동일하게 지급월(month)이 아니라 실제 계약월(receipt_date)로 범위를 맞추기
  // 위해, 지급월로 서버에서 미리 좁히지 않고 이 담당자의 계약 전체를 가져와 아래
  // scopedContracts에서 클라이언트에서 걸러낸다. 적용된 계약 내역에서 건별 수정/삭제한 뒤
  // 다시 불러올 때도 이 함수를 그대로 쓴다.
  async function reloadContracts() {
    if (!agentId) return
    // 담당자를 바꾼 뒤 늦게 도착한 이전 담당자의 결과는 버린다.
    const request = ++contractsRequest.current
    setContractsError('')
    if (contractsOf !== agentId) {
      setContracts([])
      setContractsOf(null)
    }
    try {
      // 비례공동 분배(contract_shares)가 걸린 계약은 원 모집자 명의라도 이 담당자 몫이 있으면 같이
      // 가져와, 담당자별 비율로 나눈 뒤 이 담당자 몫만 남긴다(원 모집자도 자기 비율만큼만 잡힌다).
      const shareRows = await fetchContractShares()
      const sharePolicyNos = [
        ...new Set(shareRows.filter((r) => r.agent_ids?.includes(agentId)).map((r) => r.policy_no.trim())),
      ]
      // 한 요청은 최대 1000행이라, 계약이 많은 담당자도 빠지지 않게 끝까지 나눠 가져온다.
      const [own, shared] = await Promise.all([
        fetchAllRowsOrThrow<Contract>((from, to) =>
          supabase.from('contracts').select('*').eq('agent_id', agentId).order('id').range(from, to),
        ),
        sharePolicyNos.length > 0
          ? fetchAllRowsOrThrow<Contract>((from, to) =>
              supabase
                .from('contracts')
                .select('*')
                .in('policy_no', sharePolicyNos)
                .neq('agent_id', agentId)
                .order('id')
                .range(from, to),
            )
          : Promise.resolve([] as Contract[]),
      ])
      if (request !== contractsRequest.current) return
      setContracts(expandShares([...own, ...shared], buildShareMap(shareRows)).filter((c) => c.agent_id === agentId))
      setContractsOf(agentId)
    } catch (e) {
      if (request !== contractsRequest.current) return
      setContracts([])
      setContractsOf(null)
      setContractsError((e as Error).message)
    }
  }

  useEffect(() => {
    if (!agentId) return
    reloadContracts()
    supabase
      .from('statements')
      .select('*')
      .eq('agent_id', agentId)
      .eq('month', month)
      .maybeSingle()
      .then(({ data }) => {
        setStmt(data ? { ...ZERO_STMT, ...data } : ZERO_STMT)
        setHasOrgColumn(!!data && 'org_performance' in data)
      })
    if (agentId === profile?.id) setTarget(profile)
    else setTarget(agents.find((a) => a.id === agentId) ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, month, agents, profile])

  // 적용된 계약 내역 건별 수정(본사관리자 전용, 계약관리와 동일한 방식): 보험사 파일 업로드
  // 과정에서 잘못 들어온 값을 바로잡을 수 있게 한다. 건별수수료는 지급률 적용 전 원본 값을
  // 그대로 수정한다(표시는 지급률이 곱해진 값).
  const [editingContractId, setEditingContractId] = useState<string | null>(null)
  const [contractEditForm, setContractEditForm] = useState({
    policy_no: '',
    product_name: '',
    customer_name: '',
    category: '일반' as ContractCategory,
    type_override: '' as ContractType | '',
    receipt_date: '',
    premium: 0,
    commission: 0,
    performance_commission: 0,
  })

  function startEditContract(row: SharedContract) {
    // 분배로 나눈 값이 아니라 원본 값을 수정한다.
    const c = row.original ?? row
    setEditingContractId(c.id)
    setContractEditForm({
      policy_no: c.policy_no ?? '',
      product_name: c.product_name ?? '',
      customer_name: c.customer_name,
      category: c.category,
      type_override: c.type_override ?? '',
      receipt_date: c.receipt_date ?? '',
      premium: c.premium,
      commission: c.commission,
      performance_commission: c.performance_commission,
    })
  }

  function cancelEditContract() {
    setEditingContractId(null)
  }

  // 구분을 고르지 않았을 때 쓰이는 값 안내: 파일에 구분이 있으면 그 값, 없으면 자동 판단 결과.
  function defaultTypeLabel(row: SharedContract) {
    const c = row.original ?? row
    if (c.type?.trim()) return `원본 (${c.type})`
    const { category, commission, receipt_date } = contractEditForm
    const guessed = effectiveContractType({ type: c.type, month: c.month, category, commission, receipt_date })
    return guessed ? `자동 (${guessed})` : '자동'
  }

  async function saveContractEdit(row: SharedContract) {
    const contractId = row.id
    const nextType = contractEditForm.type_override || null
    const typeChanged = nextType !== (row.type_override ?? null)
    const { error } = await supabase
      .from('contracts')
      .update({
        policy_no: contractEditForm.policy_no.trim() || null,
        product_name: contractEditForm.product_name,
        customer_name: contractEditForm.customer_name,
        category: contractEditForm.category,
        // 원본 type은 재업로드 중복 판정 키라 건드리지 않는다. 컬럼이 없는 DB에서도 다른 항목은
        // 저장되도록 구분을 바꿨을 때만 보낸다.
        ...(typeChanged ? { type_override: nextType } : {}),
        receipt_date: contractEditForm.receipt_date || null,
        premium: contractEditForm.premium,
        commission: contractEditForm.commission,
        performance_commission: contractEditForm.performance_commission,
      })
      .eq('id', contractId)
    if (error) {
      if (typeChanged && error.message.includes('type_override')) {
        alert('구분을 저장하려면 DB 설정이 먼저 필요합니다. supabase/contract-type-override.sql을 실행한 뒤 다시 시도해주세요.')
        return
      }
      alert(error.code === '23505' ? '이미 등록된 증권번호입니다.' : '수정 실패: ' + error.message)
      return
    }
    setEditingContractId(null)
    reloadContracts()
  }

  async function deleteContractRow(contractId: string) {
    if (!confirm('이 계약을 삭제할까요? 되돌릴 수 없습니다.')) return
    const { error } = await supabase.from('contracts').delete().eq('id', contractId)
    if (error) {
      // 23503 = FK 위반. 이 계약을 원 계약(prior_contract_id)으로 참조하는 "계약변경" 이력이
      // 남아있으면 원 계약을 먼저 지울 수 없다(참조 무결성) — 계약관리와 동일한 안내.
      if (error.code === '23503') {
        alert(
          '삭제 실패: 이 계약에 연결된 "계약변경" 이력이 있어 원 계약을 먼저 삭제할 수 없습니다.\n' +
            '같은 증권번호로 등록된 변경 건(구분=변경)을 먼저 삭제한 뒤 다시 시도해주세요.',
        )
      } else {
        alert('삭제 실패: ' + error.message)
      }
      return
    }
    reloadContracts()
  }

  // 계약관리 화면과 동일하게 "월"은 지급월(month)이 아니라 실제 계약월(보험시기/receipt_date)
  // 기준이다 — 수수료가 익월 지급되는 보험사 파일은 지급월을 계약 다음 달로 적어 넣기 때문에,
  // 지급월로 걸러내면 계약관리에서 보이는 것과 건수·금액이 어긋난다. receipt_date가 없는
  // (옛 데이터 등) 행만 지급월로 대체한다.
  const contractMonthOf = (c: Contract) => c.receipt_date?.slice(0, 7) || c.month
  const contractMonth = useMemo(() => prevMonth(month), [month])
  const scopedContracts = useMemo(
    () => contracts.filter((c) => contractMonthOf(c) === contractMonth),
    [contracts, contractMonth],
  )

  // 하부조직(같은 지점 소속 담당자) 수수료. null이면 아직 불러오는 중이거나 대상이 아니다.
  const [orgRows, setOrgRows] = useState<OrgCommissionRow[] | null>(null)
  const [orgError, setOrgError] = useState('')
  const [orgListOpen, setOrgListOpen] = useState(false)
  useEffect(() => {
    setOrgRows(null)
    setOrgError('')
    if (!isOrgHead || !target) return
    let cancelled = false
    loadOrgCommission(target, month, contractMonth)
      .then((rows) => !cancelled && setOrgRows(rows))
      .catch((e: Error) => !cancelled && setOrgError(e.message))
    return () => {
      cancelled = true
    }
  }, [isOrgHead, target, month, contractMonth])
  const orgMgmtFee = (orgRows ?? []).reduce((s, r) => s + r.mgmtFee, 0)
  const orgPerformance = (orgRows ?? []).reduce((s, r) => s + r.performance, 0)

  // "적용된 계약 내역": 담당자가 본인 수수료명세서에 어떤 계약이 반영됐는지 직접 확인할 수 있게
  // 보여주되, 업적현황(계약월/receipt_date 기준)과 달리 계약관리와 동일하게 정산년월
  // (contracts.month, 지급월) 기준으로 나열한다 — 관리자가 계약관리에서 정산년월을 직접
  // 고쳐둔 경우 그 값을 그대로 따른다.
  const contractListRows = useMemo(
    () =>
      contracts
        .filter((c) => c.month === month && c.commission !== 0)
        .slice()
        .sort((a, b) => {
          // 보험료나 수수료가 음수인 환수 건은 종목·보험사와 관계없이 맨 아래로 모은다.
          const isRefund = (c: Contract) => c.premium < 0 || c.commission < 0
          const byNegative = Number(isRefund(a)) - Number(isRefund(b))
          if (byNegative !== 0) return byNegative
          const byCategory = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
          if (byCategory !== 0) return byCategory
          const byCompany = (a.company ?? '').localeCompare(b.company ?? '', 'ko')
          if (byCompany !== 0) return byCompany
          const byCustomer = (a.customer_name ?? '').localeCompare(b.customer_name ?? '', 'ko')
          if (byCustomer !== 0) return byCustomer
          return b.premium - a.premium
        }),
    [contracts, month],
  )

  // "적용된 계약 내역"을 화면과 같은 열·정렬로 엑셀 내려받기. 수수료는 화면처럼 지급률/성과비율 적용 후 금액.
  async function handleDownloadContractList() {
    if (!target) return
    const XLSX = await import('xlsx')
    const header = ['보험사', '증권번호', '상품명', '계약자명', '종목', '구분', '보험시기', '보험료', '수수료(지급률 적용)']
    if (canSeeGeneralPerformance) header.push('성과수수료(비율 적용)')
    const rows = contractListRows.map((c) => {
      const row: (string | number)[] = [
        c.company,
        c.policy_no ?? '',
        c.product_name || '',
        c.customer_name,
        c.category,
        shownContractType(c),
        c.receipt_date ?? '',
        Math.round(c.premium),
        Math.round(c.commission * (c.category === '장기' ? target.rate_long : target.rate_general)),
      ]
      if (canSeeGeneralPerformance) {
        row.push(Math.round(c.performance_commission * (target.general_performance_rate || 0)))
      }
      return row
    })
    const ws = XLSX.utils.aoa_to_sheet([header, ...rows])
    ws['!cols'] = header.map((h) => ({ wch: h === '상품명' ? 40 : 16 }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '적용된 계약 내역')
    XLSX.writeFile(wb, `적용된계약내역_${target.name}_${month}.xlsx`)
  }

  // 수수료 0원 건(계속 확정 전 등, 아직 실적으로 잡히지 않는 트래킹용 행)은 계약관리 화면과
  // 동일하게 업적현황 집계에서도 제외한다.
  // 일반/자동차는 보험사 파일마다 원본 "구분" 값이 제각각(대부분 비어있음)이라 그대로는 의미
  // 있는 분류가 안 된다. 건별수수료가 음수인 건은 해약(수수료 환수)로 보고 별도 구분으로
  // 묶는다. 장기는 신규/계속/환수/부활로 나누되, 보험사마다 다른 표기("신계약")나 빈 값은
  // effectiveContractType으로 표준값에 맞춰 분류한다(그래야 신규 행에 빠지지 않고 합계와 맞는다).
  function group(list: Contract[], categories: ContractCategory[]) {
    const byKey = new Map<string, { category: ContractCategory; type: string; count: number; premium: number }>()
    for (const c of list.filter((c) => categories.includes(c.category) && c.commission !== 0)) {
      const type = c.category === '장기' ? effectiveContractType(c) : c.type_override || (c.commission < 0 ? '해약' : '일반')
      const key = `${c.category}__${type}`
      const cur = byKey.get(key) ?? { category: c.category, type, count: 0, premium: 0 }
      cur.count += c.count
      cur.premium += c.premium
      byKey.set(key, cur)
    }
    // 비례공동 분배 계약은 건수·보험료가 비율만큼(예: 0.5건) 잡히므로 표시용으로 반올림한다.
    return [...byKey.values()].map((r) => ({ ...r, count: Math.round(r.count * 10) / 10, premium: Math.round(r.premium) }))
  }

  // "자동차/일반 실적"은 "적용된 계약 내역"과 동일하게 지급월(contracts.month, 정산년월) 기준으로
  // 맞춘다 — 장기(업적현황)만 계약관리 화면과 같이 계약월(receipt_date) 기준을 유지한다.
  const settlementContracts = useMemo(() => contracts.filter((c) => c.month === month), [contracts, month])
  const longRows = useMemo(() => group(scopedContracts, ['장기']), [scopedContracts])
  const generalAutoRows = useMemo(() => group(settlementContracts, ['일반', '자동차']), [settlementContracts])
  const longTotal = longRows.reduce((s, r) => s + r.premium, 0)
  const longCount = Math.round(longRows.reduce((s, r) => s + r.count, 0) * 10) / 10
  const gaTotal = generalAutoRows.reduce((s, r) => s + r.premium, 0)
  const gaCount = Math.round(generalAutoRows.reduce((s, r) => s + r.count, 0) * 10) / 10

  // 지급률 자동계산: 건별수수료(contracts.commission) × 담당자 지급률(장기/일반)을 계약 유형별로 나눠 합산한다.
  // - 모집초회수수료: 장기·신규(비례공동 포함) 중 지급월이 계약월 기준 1개월 이내
  // - 모집분급수수료: 장기·신규(비례공동 포함) 중 지급월이 계약월 기준 2개월 이후 (24개월 초과분도 계속 지급 중인
  //   것으로 보고 여기 포함 — 계약관리 화면의 수수료 합계와 어긋나지 않도록, 알 수 없는 값은 버리지 않는다)
  // - 유지: 장기 중 신규/비례공동이 아닌 나머지 전부(계속·부활 등 그 외 값 포함)
  // - 환수/부활: 종목 무관, 환수·부활 (해당 건의 종목에 맞는 지급률 적용)
  // - 일반/자동차: 환수·부활을 제외한 나머지 전부 (계약관리 화면과 동일하게 유형 값을 가리지 않고 합산)
  // 관리수수료·수금수수료는 직급/관리자 여부에 따른 별도 기준이 필요해 자동계산 대상에서 제외한다.
  // 단, 하부조직 수수료 지급 대상인 지점장은 관리수수료와 하부조직 성과수수료를 함께 계산한다(lib/orgCommission.ts).
  // 일반성과는 종목='일반' 계약의 성과수수료(contracts.performance_commission — 계약관리 보험사
  // 확정 파일 업로드 시 함께 들어오는 값, 건별수수료와 별개) 합 × 개별 성과비율
  // (target.general_performance_rate, 조직관리에서 대상자만 0보다 크게 설정)로 계산한다.
  const autoCalc = useMemo(() => {
    if (!target) return null
    // 지급 대상 여부와 하부조직 계약을 다 불러오기 전에는 관리수수료가 빠진 채 계산되지 않도록 막는다.
    if (!grantsLoaded || (isOrgHead && !orgRows)) return null
    if (contractsOf !== target.id) return null
    let recruitFirst = 0
    let recruitInstallment = 0
    let maintainAmt = 0
    let clawbackRevive = 0
    let generalAmt = 0
    let autoAmt = 0
    let generalPerformanceCommission = 0
    // 장기(모집초회/모집분급/유지/환수·부활)는 "업적현황(장기)"와 동일하게 계약월(receipt_date)
    // 기준 범위(scopedContracts)를 쓴다.
    for (const c of scopedContracts) {
      if (c.category !== '장기') continue
      const amount = c.commission * target.rate_long
      const type = effectiveContractType(c)
      if (type === '환수' || type === '부활') {
        clawbackRevive += amount
        continue
      }
      const offset = c.receipt_date ? monthsBetween(c.receipt_date.slice(0, 7), c.month) : NaN
      if ((type === '신규' || type === '비례공동') && !Number.isNaN(offset) && offset <= 1) {
        recruitFirst += amount
      } else if ((type === '신규' || type === '비례공동') && !Number.isNaN(offset) && offset >= 2) {
        recruitInstallment += amount
      } else {
        maintainAmt += amount
      }
    }
    // 일반/자동차(환수·부활, 일반성과 포함)는 "자동차/일반 실적"·"적용된 계약 내역"과 동일하게
    // 지급월(정산년월) 기준 범위(settlementContracts)를 쓴다.
    for (const c of settlementContracts) {
      if (c.category !== '일반' && c.category !== '자동차') continue
      const amount = c.commission * target.rate_general
      if (c.category === '일반') generalPerformanceCommission += c.performance_commission
      const type = shownContractType(c)
      if (type === '환수' || type === '부활') {
        clawbackRevive += amount
      } else if (c.category === '일반') {
        generalAmt += amount
      } else {
        autoAmt += amount
      }
    }
    const recruit_first = Math.round(recruitFirst)
    const recruit_installment = Math.round(recruitInstallment)
    const maintain = Math.round(maintainAmt)
    const clawback_revive = Math.round(clawbackRevive)
    const general = Math.round(generalAmt)
    const auto = Math.round(autoAmt)
    const general_performance = Math.round(generalPerformanceCommission * (target.general_performance_rate || 0))

    const orgFields: Partial<StmtFields> = isOrgHead ? { mgmt_fee: orgMgmtFee, org_performance: orgPerformance } : {}

    // 산재보험/고용보험/소득세/주민세는 사업소득자(본사 소속이 아닌 모든 담당자 — 위촉직 설계사는
    // 물론 지사장/본부장/지점관리자도 동일하게 처리)만 대상이다. 본사(org_id='hq') 소속 담당자·
    // 관리자만 임금명세서(별도 메뉴)로 급여소득 처리하므로 여기서는 건드리지 않는다.
    // 세전지급액(과세소득합계)은 이번 자동계산으로 채워질 급여명세 항목들의 합("① 합계"와 동일한
    // 구성) — 자동계산 대상이 아닌 기타 항목(관리수수료·수금수수료·개인시책·법인시책·기타시상)은
    // 현재 입력된 값을 그대로 더한다.
    const isBusinessIncomeAgent = target.org_id !== 'hq'
    let taxFields: Partial<StmtFields> = {}
    if (isBusinessIncomeAgent) {
      const taxable_income =
        recruit_first +
        recruit_installment +
        maintain +
        clawback_revive +
        general +
        auto +
        general_performance +
        (orgFields.mgmt_fee ?? stmt.mgmt_fee ?? 0) +
        (orgFields.org_performance ?? stmt.org_performance ?? 0) +
        (stmt.collection_fee || 0) +
        (stmt.personal_incentive || 0) +
        (stmt.corporate_incentive || 0) +
        (stmt.other_incentive || 0)
      const industrial_accident_ins = roundDownTens((INDUSTRIAL_ACCIDENT_WAGE_BASE * INDUSTRIAL_ACCIDENT_RATE) / 2)
      const monthlyPay = taxable_income - Math.trunc(taxable_income * NECESSARY_EXPENSE_RATE)
      const employment_ins =
        monthlyPay < EMPLOYMENT_INS_MIN1
          ? 0
          : roundDownTens((Math.max(monthlyPay, EMPLOYMENT_INS_MIN2) * EMPLOYMENT_INS_RATE) / 2)
      const income_tax = taxable_income <= 33330 ? 0 : roundDownTens(taxable_income * 0.03)
      const resident_tax = roundDownTens(income_tax * 0.1)
      taxFields = { taxable_income, industrial_accident_ins, employment_ins, income_tax, resident_tax }
    }

    return {
      recruit_first,
      recruit_installment,
      maintain,
      clawback_revive,
      general,
      auto,
      general_performance,
      ...orgFields,
      ...taxFields,
    }
  }, [
    scopedContracts,
    settlementContracts,
    contractsOf,
    target,
    grantsLoaded,
    isOrgHead,
    orgRows,
    orgMgmtFee,
    orgPerformance,
    stmt.mgmt_fee,
    stmt.org_performance,
    stmt.collection_fee,
    stmt.personal_incentive,
    stmt.corporate_incentive,
    stmt.other_incentive,
  ])

  function applyAutoCalc() {
    if (!autoCalc) return
    setStmt((s) => ({ ...s, ...autoCalc }))
  }

  const totalIncome = INCOME_SUM_FIELDS.reduce((s, k) => s + Number(stmt[k] || 0), 0)
  const totalDeduction = DEDUCTION_SUM_FIELDS.reduce((s, k) => s + Number(stmt[k] || 0), 0)
  const netPay = totalIncome - totalDeduction

  function setField(key: keyof StmtFields, value: number) {
    setStmt((s) => ({ ...s, [key]: value }))
  }

  async function save() {
    if (!target) return
    setSaving(true)
    const { org_performance, ...fields } = stmt
    const orgField = org_performance || hasOrgColumn ? { org_performance } : {}
    const { error } = await supabase
      .from('statements')
      .upsert(
        { agent_id: target.id, agent_email: target.email, month, ...fields, ...orgField, updated_at: new Date().toISOString() },
        { onConflict: 'agent_email,month' },
      )
    setSaving(false)
    if (error) alert('저장 실패: ' + error.message)
  }

  function NumberField({ k, label }: { k: keyof StmtFields; label: string }) {
    return (
      <div className="flex items-center justify-between text-sm py-1">
        <span className="text-slate-500">{label}</span>
        {canEdit ? (
          <input
            type="number"
            value={stmt[k]}
            onChange={(e) => setField(k, Number(e.target.value))}
            className="w-32 border border-slate-200 rounded px-2 py-1 text-right text-sm"
          />
        ) : (
          <span>{Number(stmt[k] || 0).toLocaleString('ko-KR')}</span>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">수수료명세서</h1>
          <p className="text-sm text-slate-500 mt-1">
            {canEdit ? '관리자 권한으로 명세를 조회·수정할 수 있습니다.' : '본인 명세서만 조회할 수 있습니다.'}
          </p>
        </div>
        <div className="flex gap-2 items-end">
          {canEdit && (
            <select
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              className="border border-slate-300 rounded-md px-2 py-1.5 text-sm bg-white"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
          />
        </div>
      </div>

      {target && (
        <div className="bg-white rounded-xl shadow p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="bg-rose-600 text-white text-[10px] font-bold rounded px-2 py-1 leading-tight">
                PRO
                <br />
                INS
              </span>
              <span className="font-bold text-slate-800">프로인스컴퍼니</span>
            </div>
            <span className="text-sm font-semibold text-slate-500">수수료명세서</span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm border-y border-slate-100 py-4">
            <div>
              <p className="text-xs text-slate-400">지급월</p>
              <p className="font-medium">{month}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">성명</p>
              <p className="font-medium">{target.name}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">소속</p>
              <p className="font-medium">{orgPathName(target.org_id, orgsById) || '-'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">직급</p>
              <p className="font-medium">{target.title}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">은행</p>
              <p className="font-medium">{target.bank || '-'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">계좌번호</p>
              <p className="font-medium">{target.account || '-'}</p>
            </div>
            {!hideRates && (
              <>
                <div>
                  <p className="text-xs text-slate-400">장기/일반 지급률</p>
                  <p className="font-medium">
                    {Math.round(target.rate_long * 100)}% / {Math.round(target.rate_general * 100)}%
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">자동차 지급률</p>
                  <p className="font-medium">{Math.round(target.rate_general * 100)}%</p>
                </div>
              </>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="bg-slate-50 rounded-lg p-3">
              <p className="text-xs text-slate-500">합산소득</p>
              <p className="font-bold text-lg">{totalIncome.toLocaleString('ko-KR')} 원</p>
            </div>
            <div className="bg-slate-50 rounded-lg p-3">
              <p className="text-xs text-slate-500">공제계</p>
              <p className="font-bold text-lg">{totalDeduction.toLocaleString('ko-KR')} 원</p>
            </div>
            <div className="bg-rose-50 rounded-lg p-3">
              <p className="text-xs text-slate-500">실지급액</p>
              <p className="font-bold text-lg text-rose-600">{netPay.toLocaleString('ko-KR')} 원</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="bg-slate-700 text-white text-xs font-semibold px-3 py-1.5 rounded-t-md flex items-center justify-between">
                <span>업적현황 (장기)</span>
                <span className="font-normal text-slate-300">{contractMonth} 실적 기준</span>
              </p>
              <table className="w-full text-sm border border-t-0 border-slate-100 rounded-b-md overflow-hidden">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-1.5">구분</th>
                    <th className="text-right px-3 py-1.5">건수</th>
                    <th className="text-right px-3 py-1.5">보험료</th>
                  </tr>
                </thead>
                <tbody>
                  {(['신규', '계속', '환수', '부활'] as ContractType[]).map((t) => {
                    const r = longRows.find((x) => x.type === t)
                    return (
                      <tr key={t} className="border-t border-slate-50">
                        <td className="px-3 py-1.5">{t}</td>
                        <td className="px-3 py-1.5 text-right">{r?.count ?? 0}</td>
                        <td className="px-3 py-1.5 text-right">{(r?.premium ?? 0).toLocaleString('ko-KR')}</td>
                      </tr>
                    )
                  })}
                  <tr className="border-t border-slate-200 font-semibold">
                    <td className="px-3 py-1.5">합계</td>
                    <td className="px-3 py-1.5 text-right">{longCount}</td>
                    <td className="px-3 py-1.5 text-right">{longTotal.toLocaleString('ko-KR')}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <p className="bg-slate-700 text-white text-xs font-semibold px-3 py-1.5 rounded-t-md flex items-center justify-between">
                <span>자동차 / 일반 실적</span>
                <span className="font-normal text-slate-300">{month} 정산년월 기준</span>
              </p>
              <table className="w-full text-sm border border-t-0 border-slate-100 rounded-b-md overflow-hidden">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-1.5">종류</th>
                    <th className="text-left px-3 py-1.5">구분</th>
                    <th className="text-right px-3 py-1.5">건수</th>
                    <th className="text-right px-3 py-1.5">보험료</th>
                  </tr>
                </thead>
                <tbody>
                  {generalAutoRows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-3 text-center text-slate-400">
                        실적 없음
                      </td>
                    </tr>
                  )}
                  {generalAutoRows.map((r, i) => (
                    <tr key={i} className="border-t border-slate-50">
                      <td className="px-3 py-1.5">{r.category}</td>
                      <td className="px-3 py-1.5">{r.type}</td>
                      <td className="px-3 py-1.5 text-right">{r.count}</td>
                      <td className="px-3 py-1.5 text-right">{r.premium.toLocaleString('ko-KR')}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-slate-200 font-semibold">
                    <td className="px-3 py-1.5" colSpan={2}>
                      합계
                    </td>
                    <td className="px-3 py-1.5 text-right">{gaCount}</td>
                    <td className="px-3 py-1.5 text-right">{gaTotal.toLocaleString('ko-KR')}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="flex items-center bg-slate-100 rounded-t-md">
              <button
                type="button"
                onClick={() => setContractListOpen((v) => !v)}
                className="flex-1 flex items-center gap-1.5 px-3 py-2 text-left hover:bg-slate-200 rounded-tl-md"
              >
                <span className="inline-block w-3 text-slate-400">{contractListOpen ? '▾' : '▸'}</span>
                <span className="font-semibold text-sm text-slate-700">적용된 계약 내역</span>
                <span className="text-xs text-slate-400">
                  ({contractListRows.length}건, {month} 정산년월 기준)
                </span>
              </button>
              <button
                type="button"
                onClick={handleDownloadContractList}
                disabled={contractListRows.length === 0}
                className="mx-2 text-xs border border-slate-300 bg-white rounded px-2 py-1 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                엑셀 다운로드
              </button>
            </div>
            {contractListOpen && (
              <div className="overflow-x-auto border border-t-0 border-slate-100 rounded-b-md">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-1.5">보험사</th>
                      <th className="text-left px-3 py-1.5">증권번호</th>
                      <th className="text-left px-3 py-1.5">상품명</th>
                      <th className="text-left px-3 py-1.5">계약자명</th>
                      <th className="text-left px-3 py-1.5">종목</th>
                      <th className="text-left px-3 py-1.5">구분</th>
                      <th className="text-left px-3 py-1.5">보험시기</th>
                      <th className="text-right px-3 py-1.5">보험료</th>
                      <th className="text-right px-3 py-1.5">수수료(지급률 적용)</th>
                      {canSeeGeneralPerformance && <th className="text-right px-3 py-1.5">성과수수료(비율 적용)</th>}
                      {canEditContracts && <th className="px-3 py-1.5" />}
                    </tr>
                  </thead>
                  <tbody>
                    {contractListRows.length === 0 && (
                      <tr>
                        <td
                          colSpan={9 + (canSeeGeneralPerformance ? 1 : 0) + (canEditContracts ? 1 : 0)}
                          className="px-3 py-3 text-center text-slate-400"
                        >
                          반영된 계약이 없습니다.
                        </td>
                      </tr>
                    )}
                    {contractListRows.map((c) => {
                      const isEditingContract = canEditContracts && editingContractId === c.id
                      return (
                        <tr key={c.id} className="border-t border-slate-50">
                          <td className="px-3 py-1.5">{c.company}</td>
                          <td className="px-3 py-1.5">
                            {isEditingContract ? (
                              <input
                                value={contractEditForm.policy_no}
                                onChange={(e) => setContractEditForm((f) => ({ ...f, policy_no: e.target.value }))}
                                className="border border-slate-200 rounded px-1.5 py-1 w-28"
                              />
                            ) : (
                              (c.policy_no ?? '-')
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            {isEditingContract ? (
                              <input
                                value={contractEditForm.product_name}
                                onChange={(e) => setContractEditForm((f) => ({ ...f, product_name: e.target.value }))}
                                className="border border-slate-200 rounded px-1.5 py-1 w-28"
                              />
                            ) : (
                              c.product_name || '-'
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            {isEditingContract ? (
                              <input
                                value={contractEditForm.customer_name}
                                onChange={(e) => setContractEditForm((f) => ({ ...f, customer_name: e.target.value }))}
                                className="border border-slate-200 rounded px-1.5 py-1 w-28"
                              />
                            ) : (
                              c.customer_name
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            {isEditingContract ? (
                              <select
                                value={contractEditForm.category}
                                onChange={(e) =>
                                  setContractEditForm((f) => ({ ...f, category: e.target.value as ContractCategory }))
                                }
                                className="border border-slate-200 rounded px-1 py-1 bg-white"
                              >
                                {CATEGORY_ORDER.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              c.category
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            {isEditingContract ? (
                              <select
                                aria-label="구분"
                                value={contractEditForm.type_override}
                                onChange={(e) =>
                                  setContractEditForm((f) => ({
                                    ...f,
                                    type_override: e.target.value as ContractType | '',
                                  }))
                                }
                                className="border border-slate-200 rounded px-1 py-1 bg-white"
                              >
                                <option value="">{defaultTypeLabel(c)}</option>
                                {EDITABLE_TYPES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              shownContractType(c)
                            )}
                            {c.share_ratio !== undefined && (
                              <span
                                className="ml-1 text-[10px] text-indigo-600"
                                title="비례공동 분배: 보험료·수수료는 이 담당자 몫(비율)만큼 표시됩니다"
                              >
                                분배 {Math.round(c.share_ratio * 100)}%
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            {isEditingContract ? (
                              <input
                                type="date"
                                value={contractEditForm.receipt_date}
                                onChange={(e) => setContractEditForm((f) => ({ ...f, receipt_date: e.target.value }))}
                                className="border border-slate-200 rounded px-1.5 py-1"
                              />
                            ) : (
                              (c.receipt_date ?? '-')
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            {isEditingContract ? (
                              <input
                                type="number"
                                value={contractEditForm.premium}
                                onChange={(e) =>
                                  setContractEditForm((f) => ({ ...f, premium: Number(e.target.value) }))
                                }
                                className="border border-slate-200 rounded px-1.5 py-1 w-24 text-right"
                              />
                            ) : (
                              Math.round(c.premium).toLocaleString('ko-KR')
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            {isEditingContract ? (
                              <div>
                                <input
                                  type="number"
                                  title="지급률 적용 전 원본 건별수수료"
                                  value={contractEditForm.commission}
                                  onChange={(e) =>
                                    setContractEditForm((f) => ({ ...f, commission: Number(e.target.value) }))
                                  }
                                  className="border border-slate-200 rounded px-1.5 py-1 w-24 text-right"
                                />
                                <div className="text-[9px] text-slate-400 text-right">지급률 적용 전</div>
                              </div>
                            ) : (
                              Math.round(
                                c.commission * (c.category === '장기' ? target.rate_long : target.rate_general),
                              ).toLocaleString('ko-KR')
                            )}
                          </td>
                          {canSeeGeneralPerformance && (
                            <td className="px-3 py-1.5 text-right">
                              {isEditingContract ? (
                                <input
                                  type="number"
                                  value={contractEditForm.performance_commission}
                                  onChange={(e) =>
                                    setContractEditForm((f) => ({
                                      ...f,
                                      performance_commission: Number(e.target.value),
                                    }))
                                  }
                                  className="border border-slate-200 rounded px-1.5 py-1 w-24 text-right"
                                />
                              ) : (
                                Math.round(
                                  c.performance_commission * (target.general_performance_rate || 0),
                                ).toLocaleString('ko-KR')
                              )}
                            </td>
                          )}
                          {canEditContracts && (
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              {isEditingContract ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => saveContractEdit(c)}
                                    className="text-emerald-600 hover:underline"
                                  >
                                    저장
                                  </button>
                                  <span className="text-slate-300 mx-1">/</span>
                                  <button
                                    type="button"
                                    onClick={cancelEditContract}
                                    className="text-slate-400 hover:underline"
                                  >
                                    취소
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEditContract(c)}
                                    className="text-indigo-600 hover:underline"
                                  >
                                    수정
                                  </button>
                                  <span className="text-slate-300 mx-1">/</span>
                                  <button
                                    type="button"
                                    onClick={() => deleteContractRow(c.id)}
                                    className="text-rose-500 hover:underline"
                                  >
                                    삭제
                                  </button>
                                </>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {contractsError && (
            <p className="text-sm text-rose-600">
              계약을 불러오지 못해 실적과 계약 내역을 표시할 수 없습니다. 새로고침 후 다시 시도해주세요. ({contractsError})
            </p>
          )}
          {(orgError || grantsError) && (
            <p className="text-sm text-rose-600">
              하부조직 수수료 정보를 불러오지 못해 자동계산을 할 수 없습니다. 새로고침 후 다시 시도해주세요. ({orgError || grantsError})
            </p>
          )}
          {/* 본인이 소속 담당자를 조회할 권한이 없으면(역할이 담당자인 경우) 빈 목록이라 합계만 급여명세에서 본다. */}
          {isOrgHead && orgRows && orgRows.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setOrgListOpen((v) => !v)}
                className="w-full flex items-center gap-1.5 px-3 py-2 text-left bg-slate-100 hover:bg-slate-200 rounded-t-md"
              >
                <span className="inline-block w-3 text-slate-400">{orgListOpen ? '▾' : '▸'}</span>
                <span className="font-semibold text-sm text-slate-700">하부조직 수수료 내역</span>
                <span className="text-xs text-slate-400">({orgRows.length}명, 현재 계약·지급률 기준)</span>
              </button>
              {orgListOpen && (
                <div className="overflow-x-auto border border-t-0 border-slate-100 rounded-b-md">
                  <table className="w-full text-sm whitespace-nowrap">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        <th className="text-left px-3 py-1.5">담당자</th>
                        <th className="text-right px-3 py-1.5">장기 수수료 × 차이</th>
                        <th className="text-right px-3 py-1.5">일반·자동차 수수료 × 차이</th>
                        <th className="text-right px-3 py-1.5">관리수수료</th>
                        <th className="text-right px-3 py-1.5">일반 성과 × 차이</th>
                        <th className="text-right px-3 py-1.5">성과수수료</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orgRows.map((r) => (
                        <tr key={r.key} className="border-t border-slate-50">
                          <td className="px-3 py-1.5">
                            {r.name} <span className="text-xs text-slate-400">{r.title}</span>
                          </td>
                          <td className="px-3 py-1.5 text-right">{baseTimesRate(r.longBase, r.longRate)}</td>
                          <td className="px-3 py-1.5 text-right">{baseTimesRate(r.generalBase, r.generalRate)}</td>
                          <td className="px-3 py-1.5 text-right">{r.mgmtFee.toLocaleString('ko-KR')}</td>
                          <td className="px-3 py-1.5 text-right">{baseTimesRate(r.performanceBase, r.performanceRate)}</td>
                          <td className="px-3 py-1.5 text-right">{r.performance.toLocaleString('ko-KR')}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-slate-200 font-semibold">
                        <td className="px-3 py-1.5" colSpan={3}>
                          합계
                        </td>
                        <td className="px-3 py-1.5 text-right">{orgMgmtFee.toLocaleString('ko-KR')}</td>
                        <td />
                        <td className="px-3 py-1.5 text-right">{orgPerformance.toLocaleString('ko-KR')}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="bg-blue-600 text-white text-xs font-semibold px-3 py-1.5 rounded-t-md">급여명세</p>
              <div className="border border-t-0 border-slate-100 rounded-b-md p-3 space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-xs font-semibold text-slate-400">업적수수료</p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={applyAutoCalc}
                        disabled={!autoCalc}
                        title="건별수수료 × 지급률로 모집초회/모집분급/유지/환수·부활/일반/자동차를 자동 계산해 채웁니다. 일반성과는 일반 계약의 성과수수료 합 × 개별 성과비율로 함께 계산됩니다. 본사 소속이 아닌 사업소득자(위촉직 설계사, 지사장/본부장/지점관리자 등)는 과세소득합계·산재보험·고용보험·소득세·주민세도 고시금액 기준으로 함께 계산됩니다. 하부조직 수수료 지급 대상인 지점장은 소속 담당자와의 지급률 차이로 관리수수료·성과수수료도 계산됩니다. 그 외 관리수수료·수금수수료는 대상이 아닙니다."
                        className="text-[11px] text-indigo-600 hover:underline disabled:opacity-40 disabled:no-underline"
                      >
                        지급률 자동계산
                      </button>
                    )}
                  </div>
                  {INCOME_FIELDS.map(([k, label]) => (
                    <NumberField key={k} k={k} label={label} />
                  ))}
                </div>
                {!isFieldAgent && (
                  <div>
                    <p className="text-xs font-semibold text-slate-400 mb-1">직급수수료</p>
                    {mgmtFields.map(([k, label]) => (
                      <NumberField key={k} k={k} label={label} />
                    ))}
                  </div>
                )}
                {showOrgSection && (
                  <div>
                    <p className="text-xs font-semibold text-slate-400 mb-1">하부조직 수수료</p>
                    {ORG_FIELDS.map(([k, label]) => (
                      <NumberField key={k} k={k} label={label} />
                    ))}
                  </div>
                )}
                <div>
                  <p className="text-xs font-semibold text-slate-400 mb-1">시상내역</p>
                  {visibleIncentiveFields.map(([k, label]) => (
                    <NumberField
                      key={k}
                      k={k}
                      label={k === 'general_performance' && showOrgSection ? '일반성과 (본인 계약)' : label}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-semibold">
                  <span>① 합계</span>
                  <span>{totalIncome.toLocaleString('ko-KR')} 원</span>
                </div>
              </div>
            </div>

            <div>
              <p className="bg-rose-600 text-white text-xs font-semibold px-3 py-1.5 rounded-t-md">공제명세</p>
              <div className="border border-t-0 border-slate-100 rounded-b-md p-3 space-y-3">
                <div>
                  <p className="text-xs font-semibold text-slate-400 mb-1">세금</p>
                  {TAX_FIELDS.map(([k, label]) => (
                    <NumberField key={k} k={k} label={label} />
                  ))}
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-400 mb-1">기타공제</p>
                  {OTHER_DEDUCTION_FIELDS.map(([k, label]) => (
                    <NumberField key={k} k={k} label={label} />
                  ))}
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-400 mb-1">위험적립금</p>
                  <NumberField k="risk_reserve" label="적립" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-400 mb-1">기타</p>
                  <NumberField k="loan" label="대여금" />
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-semibold">
                  <span>② 공제 합계</span>
                  <span className="text-rose-600">{totalDeduction.toLocaleString('ko-KR')} 원</span>
                </div>
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="flex justify-end">
              <button
                onClick={save}
                disabled={saving}
                className="bg-slate-800 text-white rounded-md px-5 py-2 text-sm font-medium disabled:opacity-50"
              >
                {saving ? '저장 중…' : '저장'}
              </button>
            </div>
          )}

          <div className="bg-amber-50 rounded-lg px-4 py-3 flex items-center justify-between">
            <span className="font-semibold text-slate-700">③ 실지급액 (① - ②)</span>
            <span className="font-bold text-xl text-amber-700">{netPay.toLocaleString('ko-KR')} 원</span>
          </div>

          <p className="text-center text-xs text-slate-400 pt-2">
            귀하의 노고에 진심으로 감사드립니다.
            <br />
            (주)프로인스컴퍼니
          </p>
        </div>
      )}
    </div>
  )
}
