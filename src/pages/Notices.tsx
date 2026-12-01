import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { safeStorageFileName } from '../lib/id'
import type { Banner, BannerAttachment, Profile } from '../lib/types'

const BUCKET = 'notice-files'
const MAX_FILE_SIZE = 20 * 1024 * 1024

const emptyForm = { title: '', content: '', start_date: '', end_date: '', target_profile_ids: [] as string[] }

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`
  return `${Math.max(1, Math.round(bytes / 1024))}KB`
}

export default function Notices() {
  const { profile } = useAuth()
  const isHqOrg = profile?.org_id === 'hq'
  const [banners, setBanners] = useState<Banner[]>([])
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  // 수정 중인 공지에 이미 올라가 있는 첨부(삭제 표시하면 여기서 빠짐)와 이번에 새로 고른 파일
  const [keptAttachments, setKeptAttachments] = useState<BannerAttachment[]>([])
  const [newFiles, setNewFiles] = useState<File[]>([])
  const [saving, setSaving] = useState(false)

  async function load() {
    setLoading(true)
    const { data: b } = await supabase.from('banners').select('*').order('created_at', { ascending: false })
    setBanners(b ?? [])
    if (isHqOrg) {
      const { data: p } = await supabase.from('profiles').select('*').order('name')
      setProfiles(p ?? [])
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHqOrg])

  function startCreate() {
    setForm(emptyForm)
    setKeptAttachments([])
    setNewFiles([])
    setEditingId(null)
    setShowForm(true)
  }

  function addFiles(list: FileList | null) {
    if (!list) return
    const picked = Array.from(list)
    const tooBig = picked.filter((f) => f.size > MAX_FILE_SIZE)
    if (tooBig.length > 0) {
      alert(`20MB를 넘는 파일은 첨부할 수 없습니다:\n${tooBig.map((f) => f.name).join('\n')}`)
    }
    setNewFiles((prev) => [...prev, ...picked.filter((f) => f.size <= MAX_FILE_SIZE)])
  }

  async function openAttachment(a: BannerAttachment) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.path, 600, { download: a.name })
    if (error || !data) return alert('파일 열람 실패: ' + (error?.message ?? ''))
    window.open(data.signedUrl, '_blank')
  }

  function startEdit(b: Banner) {
    setForm({
      title: b.title,
      content: b.content,
      start_date: b.start_date ?? '',
      end_date: b.end_date ?? '',
      target_profile_ids: b.target_profile_ids,
    })
    setKeptAttachments(b.attachments ?? [])
    setNewFiles([])
    setEditingId(b.id)
    setShowForm(true)
  }

  function toggleTarget(id: string) {
    setForm((f) => ({
      ...f,
      target_profile_ids: f.target_profile_ids.includes(id)
        ? f.target_profile_ids.filter((x) => x !== id)
        : [...f.target_profile_ids, id],
    }))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    // 첨부 경로가 `{공지 id}/…` 라서, 새 공지는 id를 먼저 정해두고 파일을 올린 뒤 행을 만든다.
    const id = editingId ?? crypto.randomUUID()
    const uploaded: BannerAttachment[] = []
    for (const file of newFiles) {
      const path = `${id}/${safeStorageFileName(file.name)}`
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file)
      if (uploadError) {
        // 일부만 올라간 채로 저장되지 않도록, 이번에 올린 파일은 되돌린다.
        if (uploaded.length > 0) await supabase.storage.from(BUCKET).remove(uploaded.map((a) => a.path))
        setSaving(false)
        return alert(`파일 업로드 실패 (${file.name}): ` + uploadError.message)
      }
      uploaded.push({ path, name: file.name, size: file.size })
    }

    const before = editingId ? (banners.find((b) => b.id === editingId)?.attachments ?? []) : []
    const attachments = [...keptAttachments, ...uploaded]
    const payload = {
      title: form.title,
      content: form.content,
      start_date: form.start_date || null,
      end_date: form.end_date || null,
      target_profile_ids: form.target_profile_ids,
      // 첨부가 전혀 없는 공지는 attachments 컬럼을 건드리지 않는다 — 아직 notice-attachments.sql 을
      // 실행하지 않은 DB(운영/데모)에서도 첨부 없는 공지는 그대로 등록·수정되도록.
      ...(attachments.length > 0 || before.length > 0 ? { attachments } : {}),
    }
    const { error } = editingId
      ? await supabase
          .from('banners')
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq('id', editingId)
      : await supabase.from('banners').insert({ ...payload, id, sort_order: banners.length })
    if (error) {
      if (uploaded.length > 0) await supabase.storage.from(BUCKET).remove(uploaded.map((a) => a.path))
      setSaving(false)
      return alert((editingId ? '수정 실패: ' : '등록 실패: ') + error.message)
    }

    // 수정하면서 뺀 기존 첨부는 저장이 성공한 뒤에 저장소에서도 지운다.
    if (editingId) {
      const removed = before.filter((a) => !keptAttachments.some((k) => k.path === a.path))
      if (removed.length > 0) await supabase.storage.from(BUCKET).remove(removed.map((a) => a.path))
    }

    setSaving(false)
    setShowForm(false)
    setEditingId(null)
    setNewFiles([])
    load()
  }

  async function remove(b: Banner) {
    if (!confirm('이 공지사항을 삭제할까요?')) return
    const { error } = await supabase.from('banners').delete().eq('id', b.id)
    if (error) return alert('삭제 실패: ' + error.message)
    const paths = (b.attachments ?? []).map((a) => a.path)
    if (paths.length > 0) await supabase.storage.from(BUCKET).remove(paths)
    load()
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-800">공지사항</h1>
          <p className="text-sm text-slate-500 mt-1">본사에서 등록한 공지사항입니다.</p>
        </div>
        {isHqOrg && (
          <button onClick={startCreate} className="bg-slate-800 text-white rounded-md px-4 py-2 text-sm font-medium">
            + 공지 등록
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow p-5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              placeholder="제목"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="border border-slate-300 rounded-md px-2 py-1.5 text-sm"
            />
            <div className="flex gap-2 items-center text-sm text-slate-500">
              <input
                type="date"
                value={form.start_date}
                onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
                className="border border-slate-300 rounded-md px-2 py-1.5 text-sm flex-1"
              />
              <span>~</span>
              <input
                type="date"
                value={form.end_date}
                onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))}
                className="border border-slate-300 rounded-md px-2 py-1.5 text-sm flex-1"
              />
            </div>
          </div>
          <textarea
            placeholder="내용"
            value={form.content}
            onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
            rows={3}
            className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm"
          />
          <div>
            <p className="text-xs font-medium text-slate-500 mb-2">첨부파일 (여러 개 선택 가능, 파일당 20MB 이하)</p>
            <input
              type="file"
              multiple
              onChange={(e) => {
                addFiles(e.target.files)
                e.target.value = ''
              }}
              className="text-xs"
            />
            {(keptAttachments.length > 0 || newFiles.length > 0) && (
              <ul className="mt-2 space-y-1">
                {keptAttachments.map((a) => (
                  <li key={a.path} className="flex items-center gap-2 text-xs text-slate-600">
                    <span className="truncate">📎 {a.name}</span>
                    <span className="text-slate-400 shrink-0">{formatSize(a.size)}</span>
                    <button
                      type="button"
                      onClick={() => setKeptAttachments((prev) => prev.filter((x) => x.path !== a.path))}
                      className="text-red-500 shrink-0"
                    >
                      삭제
                    </button>
                  </li>
                ))}
                {newFiles.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-xs text-slate-600">
                    <span className="truncate">📎 {f.name}</span>
                    <span className="text-slate-400 shrink-0">{formatSize(f.size)}</span>
                    <span className="text-emerald-600 shrink-0">새 파일</span>
                    <button
                      type="button"
                      onClick={() => setNewFiles((prev) => prev.filter((_, idx) => idx !== i))}
                      className="text-red-500 shrink-0"
                    >
                      삭제
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 mb-2">
              열람 권한 (선택한 아이디에게만 공개, 아무도 선택하지 않으면 전체 공개)
            </p>
            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto border border-slate-200 rounded-md p-3">
              {profiles.map((p) => (
                <label
                  key={p.id}
                  className="flex items-center gap-1.5 text-xs bg-slate-50 border border-slate-200 rounded px-2 py-1 cursor-pointer"
                >
                  <input type="checkbox" checked={form.target_profile_ids.includes(p.id)} onChange={() => toggleTarget(p.id)} />
                  {p.name} <span className="text-slate-400">({p.email})</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="bg-slate-800 text-white rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {saving ? '저장 중…' : editingId ? '수정 저장' : '등록'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                setEditingId(null)
              }}
              className="text-sm text-slate-500 px-4 py-2"
            >
              취소
            </button>
          </div>
        </form>
      )}

      {loading && <p className="text-center text-slate-400 py-6">불러오는 중…</p>}
      {!loading && banners.length === 0 && <p className="text-center text-slate-400 py-6">등록된 공지사항이 없습니다.</p>}

      <div className="space-y-3">
        {banners.map((b) => (
          <div key={b.id} className="bg-white rounded-xl shadow p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold text-slate-800">{b.title}</p>
              {(b.start_date || b.end_date) && (
                <p className="text-xs text-slate-400 shrink-0">
                  {b.start_date || '-'} ~ {b.end_date || '-'}
                </p>
              )}
            </div>
            <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap">{b.content}</p>
            {(b.attachments ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {b.attachments.map((a) => (
                  <button
                    key={a.path}
                    onClick={() => openAttachment(a)}
                    className="text-xs border border-slate-200 bg-slate-50 rounded px-2.5 py-1.5 text-slate-700 hover:bg-slate-100"
                  >
                    📎 {a.name} <span className="text-slate-400">({formatSize(a.size)})</span>
                  </button>
                ))}
              </div>
            )}
            {isHqOrg && (
              <div className="flex gap-2 mt-3 pt-3 border-t border-slate-100">
                <button
                  onClick={() => startEdit(b)}
                  className="text-xs border border-slate-300 rounded px-3 py-1.5 text-slate-600"
                >
                  수정
                </button>
                <button onClick={() => remove(b)} className="text-xs border border-red-200 rounded px-3 py-1.5 text-red-500">
                  삭제
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
