import { useState } from 'react'
import { canPreviewNoticeAttachment, formatFileSize, openNoticeAttachment } from '../lib/noticeFiles'
import type { BannerAttachment } from '../lib/types'

// 첨부파일 버튼 묶음 — PDF·이미지는 새 탭 미리보기, 그 외 형식은 내려받기
// (공지사항 페이지·메인화면 공지에서 쓰고, 게시판은 bucket="board-files" 로 같이 쓴다)
export default function NoticeAttachments({
  attachments,
  bucket,
}: {
  attachments: BannerAttachment[] | null | undefined
  bucket?: string
}) {
  const [busyPath, setBusyPath] = useState<string | null>(null)
  if (!attachments || attachments.length === 0) return null

  async function open(a: BannerAttachment) {
    setBusyPath(a.path)
    await openNoticeAttachment(a, bucket)
    setBusyPath(null)
  }

  return (
    <div className="flex flex-wrap gap-2 mt-3">
      {attachments.map((a) => (
        <button
          key={a.path}
          type="button"
          disabled={busyPath === a.path}
          onClick={() => open(a)}
          title={canPreviewNoticeAttachment(a) ? '새 탭에서 미리보기' : '내려받기'}
          className="text-xs text-left break-all border border-slate-200 bg-slate-50 rounded px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          📎 {a.name} <span className="text-slate-400">({formatFileSize(a.size)})</span>
          {busyPath === a.path && <span className="ml-1 text-slate-400">여는 중…</span>}
        </button>
      ))}
    </div>
  )
}
