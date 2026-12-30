import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { safeStorageFileName } from '../lib/id'
import { formatFileSize, openNoticeAttachment } from '../lib/noticeFiles'
import type { CommissionRuleFile } from '../lib/types'

// 수수료지급규정. 본사 소속이 파일을 올리고 공개 범위를 정하며, 볼 수 있는 파일은 DB 정책이 걸러 준다.
// DB/버킷 준비: supabase/commission-rule-files.sql
const BUCKET = 'rule-files'
const MAX_FILE_SIZE = 50 * 1024 * 1024
const DEFAULT_TITLE = '수수료 지급규정'

const AUDIENCE_LABEL: Record<CommissionRuleFile['audience'], string> = {
  admin: '관리자급만',
  all: '전 직원 (FC 포함)',
}

export default function CommissionRules() {
  const { profile } = useAuth()
  const isHq = profile?.org_id === 'hq'
  const [files, setFiles] = useState<CommissionRuleFile[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [title, setTitle] = useState(DEFAULT_TITLE)
  const [revisedOn, setRevisedOn] = useState('')
  const [audience, setAudience] = useState<CommissionRuleFile['audience']>('admin')
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function load() {
    const { data, error } = await supabase.from('commission_rule_files').select('*')
      .order('revised_on', { ascending: false }).order('created_at', { ascending: false })
    setFiles(data ?? [])
    setLoadError(error?.message ?? '')
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  async function upload(e: FormEvent) {
    e.preventDefault()
    const file = inputRef.current?.files?.[0]
    if (!file || saving) return
    if (file.size > MAX_FILE_SIZE) return alert('50MB를 넘는 파일은 올릴 수 없습니다.')
    if (audience === 'all' && !confirm(`'${file.name}' 파일을 FC를 포함한 전 직원에게 공개할까요?\n직급별 지급률이 들어 있지 않은지 확인해 주세요.`)) return
    setSaving(true)
    const path = `${profile?.id}/${safeStorageFileName(file.name)}`
    const { error } = await supabase.storage.from(BUCKET).upload(path, file)
    if (error) { setSaving(false); return alert('파일 업로드 실패: ' + error.message) }
    const { error: dbError } = await supabase.from('commission_rule_files').insert({
      title: title.trim(), revised_on: revisedOn, audience, file_name: file.name, path, size: file.size, uploaded_by: profile?.id,
    })
    setSaving(false)
    if (dbError) {
      await supabase.storage.from(BUCKET).remove([path])
      return alert('파일 정보를 저장하지 못했습니다: ' + dbError.message)
    }
    setTitle(DEFAULT_TITLE)
    setAudience('admin')
    if (inputRef.current) inputRef.current.value = ''
    load()
  }

  async function remove(f: CommissionRuleFile) {
    if (!confirm(`'${f.title}' (${f.file_name}) 파일을 지울까요?`)) return
    const { error } = await supabase.from('commission_rule_files').delete().eq('id', f.id)
    if (error) return alert('삭제 실패: ' + error.message)
    await supabase.storage.from(BUCKET).remove([f.path])
    load()
  }

  const field = 'border border-slate-300 rounded-md px-2 py-1.5 text-sm bg-white'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-800">수수료지급규정</h1>
        <p className="text-sm text-slate-500 mt-1">회사의 수수료 지급·환수 규정입니다. 파일을 누르면 바로 열립니다.</p>
      </div>

      {isHq && (
        <form onSubmit={upload} className="bg-white rounded-xl shadow p-4 md:p-5 space-y-3">
          <p className="text-sm font-semibold text-slate-700">규정 파일 올리기</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-500">
            <label className="space-y-1">
              <span className="block">제목</span>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} className={`${field} w-full`} />
            </label>
            <label className="space-y-1">
              <span className="block">개정일</span>
              <input required type="date" value={revisedOn} onChange={(e) => setRevisedOn(e.target.value)} className={`${field} w-full`} />
            </label>
            <label className="space-y-1">
              <span className="block">공개 범위</span>
              <select value={audience} onChange={(e) => setAudience(e.target.value as CommissionRuleFile['audience'])}
                className={`${field} w-full`}>
                <option value="admin">{AUDIENCE_LABEL.admin}</option>
                <option value="all">{AUDIENCE_LABEL.all}</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input ref={inputRef} required type="file" accept="application/pdf,.pdf" className="text-xs min-w-0 max-w-full" />
            <button type="submit" disabled={saving}
              className="bg-slate-800 text-white rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50">
              {saving ? '올리는 중…' : '올리기'}
            </button>
          </div>
        </form>
      )}

      {loading && <p className="text-center text-slate-400 py-6">불러오는 중…</p>}
      {loadError && <p className="text-center text-rose-600 text-sm py-6">규정을 불러오지 못했습니다: {loadError}</p>}
      {!loading && !loadError && files.length === 0 && (
        <p className="text-center text-slate-400 py-6">등록된 규정이 없습니다.</p>
      )}

      {files.length > 0 && (
        <ul className="bg-white rounded-xl shadow divide-y divide-slate-100">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 md:px-5 py-4">
              <button type="button" onClick={() => openNoticeAttachment({ path: f.path, name: f.file_name, size: f.size }, BUCKET)}
                className="flex-1 min-w-[12rem] text-left group">
                <span className="block font-semibold text-slate-800 group-hover:underline">📄 {f.title}</span>
                <span className="block text-xs text-slate-500 mt-1 break-all">
                  {f.revised_on} 개정 · {f.file_name} · {formatFileSize(f.size)}
                </span>
              </button>
              {isHq && (
                <>
                  <span className={`text-xs rounded px-2 py-1 ${f.audience === 'all' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                    {AUDIENCE_LABEL[f.audience]}
                  </span>
                  <button type="button" onClick={() => remove(f)} className="text-xs text-slate-400 hover:text-rose-600">삭제</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
