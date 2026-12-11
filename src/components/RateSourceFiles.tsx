import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { safeStorageFileName } from '../lib/id'
import { formatFileSize, openNoticeAttachment } from '../lib/noticeFiles'
import type { ModificationRateFile } from '../lib/types'

// 보험사별 수정률표 원본 파일. 관리자급은 내려받고, 본사 소속은 올리고 지울 수 있다.
// DB/버킷 준비: supabase/modification-rate-files.sql
const BUCKET = 'rate-files'
const MAX_FILE_SIZE = 50 * 1024 * 1024

export default function RateSourceFiles({ insurer, insurers }: { insurer: string; insurers: string[] }) {
  const { profile } = useAuth()
  const isHq = profile?.org_id === 'hq'
  const [files, setFiles] = useState<ModificationRateFile[]>([])
  const [loaded, setLoaded] = useState(false)
  const [uploadInsurer, setUploadInsurer] = useState('')
  const [month, setMonth] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function load() {
    const { data } = await supabase.from('modification_rate_files').select('*')
      .order('effective_month', { ascending: false }).order('created_at', { ascending: false })
    setFiles(data ?? [])
    setLoaded(true)
  }
  useEffect(() => { load() }, [])

  const mine = useMemo(() => files.filter((f) => f.insurer === insurer), [files, insurer])
  const targetInsurer = uploadInsurer || insurer

  async function upload(list: FileList | null) {
    const file = list?.[0]
    if (!file || !targetInsurer) return
    if (file.size > MAX_FILE_SIZE) { alert('50MB를 넘는 파일은 올릴 수 없습니다.'); return }
    setBusy(true)
    const path = `${profile?.id}/${safeStorageFileName(file.name)}`
    const { error } = await supabase.storage.from(BUCKET).upload(path, file)
    if (error) { setBusy(false); alert('파일 업로드 실패: ' + error.message); return }
    const { error: dbError } = await supabase.from('modification_rate_files').insert({
      insurer: targetInsurer, effective_month: month.trim(), name: file.name, path, size: file.size, uploaded_by: profile?.id,
    })
    if (dbError) {
      await supabase.storage.from(BUCKET).remove([path])
      alert('파일 정보를 저장하지 못했습니다: ' + dbError.message)
    }
    setBusy(false)
    setMonth('')
    if (inputRef.current) inputRef.current.value = ''
    load()
  }

  async function remove(f: ModificationRateFile) {
    if (!confirm(`'${f.name}' 파일을 지울까요?`)) return
    const { error } = await supabase.from('modification_rate_files').delete().eq('id', f.id)
    if (error) { alert('삭제 실패: ' + error.message); return }
    await supabase.storage.from(BUCKET).remove([f.path])
    load()
  }

  // 표를 볼 수 없는 권한(FC)이거나 아직 아무 파일도 없고 올릴 권한도 없으면 칸을 숨긴다
  if (!loaded || (!isHq && mine.length === 0)) return null

  return (
    <div className="bg-white rounded-xl shadow px-4 py-3 space-y-2">
      <p className="text-sm font-semibold text-slate-700">
        {insurer} 수정률표 원본 <span className="font-normal text-slate-500">(보험사 공지 파일)</span>
      </p>
      {mine.length === 0 && <p className="text-xs text-slate-400">올린 원본 파일이 없습니다.</p>}
      <ul className="space-y-1">
        {mine.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm">
            <button onClick={() => openNoticeAttachment({ path: f.path, name: f.name, size: f.size }, BUCKET)}
              className="text-blue-700 hover:underline text-left break-all">
              ⬇ {f.name}
            </button>
            <span className="text-xs text-slate-400">
              {f.effective_month && `${f.effective_month} 기준 · `}{formatFileSize(f.size)}
            </span>
            {isHq && (
              <button onClick={() => remove(f)} className="text-xs text-slate-400 hover:text-rose-600">삭제</button>
            )}
          </li>
        ))}
      </ul>
      {isHq && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-sm">
          <select value={targetInsurer} onChange={(e) => setUploadInsurer(e.target.value)}
            className="border border-slate-300 rounded-md px-2 py-1 bg-white">
            {[...new Set([insurer, ...insurers])].filter(Boolean).map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
          <input value={month} onChange={(e) => setMonth(e.target.value)} placeholder="기준월 예: 2026-12"
            className="border border-slate-300 rounded-md px-2 py-1 w-36" />
          <label className={`border border-slate-300 rounded-md px-3 py-1 bg-white hover:bg-slate-50 cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
            {busy ? '올리는 중…' : '원본 파일 올리기'}
            <input ref={inputRef} type="file" className="hidden" onChange={(e) => upload(e.target.files)} />
          </label>
        </div>
      )}
    </div>
  )
}
