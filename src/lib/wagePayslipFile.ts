// 임금명세서 한 장을 A4 PDF 파일로 만든다. 한글 글꼴을 PDF에 넣으면 파일이 수 MB로 커지므로,
// 기기에 있는 글꼴로 캔버스에 그린 뒤 그 이미지를 담은 한 쪽짜리 PDF를 직접 만든다(추가 라이브러리 없음).

export interface PayslipFileData {
  month: string // YYYY-MM
  name: string
  info: { label: string; value: string; sub?: string }[]
  pay: { title: string; rows: [string, number][] }[]
  deduction: { title: string; rows: [string, number][] }[]
  payTotal: number
  deductionTotal: number
  netPay: number
  notes: { category: string; method: string; amount: string }[]
}

// A4(pt)
const W = 595
const H = 842
const M = 40
const SCALE = 3
const FONT = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Noto Sans CJK KR', NanumGothic, sans-serif"

const won = (n: number) => `${n.toLocaleString('ko-KR')} 원`

/** 명세서를 그리고 내용이 끝나는 y를 돌려준다. */
function draw(ctx: CanvasRenderingContext2D, d: PayslipFileData): number {
  function text(
    s: string,
    x: number,
    y: number,
    o: { size?: number; bold?: boolean; color?: string; align?: CanvasTextAlign; max?: number } = {},
  ) {
    ctx.font = `${o.bold ? 'bold ' : ''}${o.size ?? 10}px ${FONT}`
    ctx.fillStyle = o.color ?? '#1e293b'
    ctx.textAlign = o.align ?? 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(s, x, y, o.max)
  }
  function box(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  function line(x1: number, x2: number, y: number, color = '#e2e8f0') {
    box(x1, y, x2 - x1, 0.7, color)
  }
  function wrap(s: string, width: number, size: number): string[] {
    ctx.font = `${size}px ${FONT}`
    const out: string[] = []
    let cur = ''
    for (const ch of s) {
      if (ch === '\n' || (cur && ctx.measureText(cur + ch).width > width)) {
        out.push(cur)
        cur = ch === '\n' ? '' : ch
      } else cur += ch
    }
    out.push(cur)
    return out
  }

  const right = W - M
  const [year, mon] = d.month.split('-')

  // 제목
  box(M, M, 30, 26, '#e11d48')
  text('PRO', M + 15, M + 11, { size: 8.5, bold: true, color: '#fff', align: 'center' })
  text('INS', M + 15, M + 21, { size: 8.5, bold: true, color: '#fff', align: 'center' })
  text('프로인스컴퍼니', M + 38, M + 18, { size: 13, bold: true })
  text(`${year}년 ${Number(mon)}월 임금명세서`, right, M + 18, { size: 14, bold: true, align: 'right' })
  let y = M + 40
  line(M, right, y)

  // 인적사항 (4칸씩)
  const colW = (right - M) / 4
  d.info.forEach((it, i) => {
    const x = M + (i % 4) * colW
    const top = y + 18 + Math.floor(i / 4) * 44
    text(it.label, x, top, { size: 8, color: '#64748b' })
    text(it.value, x, top + 14, { size: 10.5, bold: true, max: colW - 8 })
    if (it.sub) text(it.sub, x, top + 25, { size: 7, color: '#64748b', max: colW - 8 })
  })
  y += 14 + Math.ceil(d.info.length / 4) * 44
  line(M, right, y)
  y += 14

  // 합계
  const gap = 10
  const cardW = (right - M - gap * 2) / 3
  const cards: [string, number, string, string][] = [
    ['지급액 계', d.payTotal, '#f8fafc', '#1e293b'],
    ['공제액 계', d.deductionTotal, '#f8fafc', '#1e293b'],
    ['실수령액', d.netPay, '#fff1f2', '#e11d48'],
  ]
  cards.forEach(([label, amount, bg, color], i) => {
    const x = M + i * (cardW + gap)
    box(x, y, cardW, 44, bg)
    text(label, x + 10, y + 16, { size: 8.5, color: '#64748b' })
    text(won(amount), x + 10, y + 34, { size: 14, bold: true, color, max: cardW - 20 })
  })
  y += 58

  // 지급 / 공제
  const halfW = (right - M - 14) / 2
  function column(
    x: number,
    title: string,
    color: string,
    groups: PayslipFileData['pay'],
    totalLabel: string,
    total: number,
    bottom?: number,
  ) {
    box(x, y, halfW, 20, color)
    text(title, x + 10, y + 14, { size: 9.5, bold: true, color: '#fff' })
    let cy = y + 20
    for (const g of groups) {
      if (g.title) {
        text(g.title, x + 10, cy + 14, { size: 8, bold: true, color: '#64748b' })
        cy += 18
      }
      for (const [label, amount] of g.rows) {
        text(label, x + 10, cy + 13, { size: 9.5, color: '#475569', max: halfW - 110 })
        text(amount.toLocaleString('ko-KR'), x + halfW - 10, cy + 13, { size: 9.5, align: 'right' })
        cy += 18
      }
    }
    const end = Math.max(cy + 4, bottom ?? 0)
    line(x, x + halfW, end, '#cbd5e1')
    text(totalLabel, x + 10, end + 16, { size: 10, bold: true })
    text(won(total), x + halfW - 10, end + 16, { size: 10, bold: true, align: 'right' })
    return end
  }
  // 두 칸의 합계 줄 높이를 맞춘다
  const groupsH = (gs: PayslipFileData['pay']) =>
    gs.reduce((s, g) => s + (g.title ? 18 : 0) + g.rows.length * 18, 0) + 24
  const bottom = y + Math.max(groupsH(d.pay), groupsH(d.deduction))
  column(M, '지급', '#2563eb', d.pay, '지급액 계', d.payTotal, bottom)
  column(M + halfW + 14, '공제', '#e11d48', d.deduction, '공제액 계', d.deductionTotal, bottom)
  y = bottom + 40

  // 계산방법
  if (d.notes.length > 0) {
    text('계산방법', M, y, { size: 9.5, bold: true })
    y += 8
    box(M, y, right - M, 18, '#f1f5f9')
    text('구분', M + 8, y + 12.5, { size: 8.5, bold: true, color: '#475569' })
    text('산출식 또는 산출방법', M + 120, y + 12.5, { size: 8.5, bold: true, color: '#475569' })
    text('지급액(원)', right - 8, y + 12.5, { size: 8.5, bold: true, color: '#475569', align: 'right' })
    y += 18
    for (const n of d.notes) {
      const cat = wrap(n.category, 104, 9)
      const method = wrap(n.method, right - M - 120 - 90, 9)
      cat.forEach((s, i) => text(s, M + 8, y + 13 + i * 12, { size: 9 }))
      method.forEach((s, i) => text(s, M + 120, y + 13 + i * 12, { size: 9 }))
      text(n.amount, right - 8, y + 13, { size: 9, align: 'right', max: 80 })
      y += 7 + Math.max(cat.length, method.length) * 12
      line(M, right, y)
    }
    y += 16
  }

  box(M, y, right - M, 32, '#fffbeb')
  text('실수령액', M + 12, y + 20.5, { size: 11, bold: true })
  text(won(d.netPay), right - 12, y + 21.5, { size: 15, bold: true, color: '#b45309', align: 'right' })
  y += 54
  text('귀하의 노고에 감사드립니다.', W / 2, y, { size: 9, color: '#64748b', align: 'center' })
  text('(주)프로인스컴퍼니', W / 2, y + 14, { size: 9, color: '#64748b', align: 'center' })
  return y + 14 + M / 2
}

/** JPEG 한 장이 A4 한 쪽을 채우는 PDF */
function jpegToPdf(jpeg: Uint8Array<ArrayBuffer>, width: number, height: number): Blob {
  const enc = new TextEncoder()
  const parts: Uint8Array<ArrayBuffer>[] = []
  const offsets: number[] = []
  let size = 0
  const push = (p: string | Uint8Array<ArrayBuffer>) => {
    const b = typeof p === 'string' ? enc.encode(p) : p
    parts.push(b)
    size += b.length
  }
  const obj = (body: string, stream?: Uint8Array<ArrayBuffer>) => {
    offsets.push(size)
    push(`${offsets.length} 0 obj\n${body}\n`)
    if (stream) {
      push('stream\n')
      push(stream)
      push('\nendstream\n')
    }
    push('endobj\n')
  }
  const content = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`)
  push('%PDF-1.4\n')
  obj('<< /Type /Catalog /Pages 2 0 R >>')
  obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  )
  obj(
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
    jpeg,
  )
  obj(`<< /Length ${content.length} >>`, content)
  const xref = size
  push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`)
  for (const o of offsets) push(`${String(o).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}

async function buildPayslipPdf(d: PayslipFileData): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = W * SCALE
  canvas.height = H * SCALE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('이 브라우저에서는 파일을 만들 수 없습니다.')
  // 한 번 그려서 높이를 잰 뒤, 항목이 많아 A4를 넘으면 한 쪽에 들어가도록 줄인다
  const fit = Math.min(1, H / draw(ctx, d))
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(SCALE * fit, 0, 0, SCALE * fit, ((W - W * fit) / 2) * SCALE, 0)
  draw(ctx, d)
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
  if (!jpeg) throw new Error('파일을 만들지 못했습니다.')
  return jpegToPdf(new Uint8Array(await jpeg.arrayBuffer()), canvas.width, canvas.height)
}

export async function downloadPayslipPdf(d: PayslipFileData) {
  const url = URL.createObjectURL(await buildPayslipPdf(d))
  const a = document.createElement('a')
  a.href = url
  a.download = `임금명세서_${d.month}_${d.name}.pdf`
  document.body.appendChild(a)
  a.click()
  a.remove()
  // 휴대폰에서는 저장 확인창이 뜬 뒤 파일을 읽으므로 바로 해제하지 않는다
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
