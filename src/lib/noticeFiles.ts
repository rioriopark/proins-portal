import { supabase } from './supabase'
import type { BannerAttachment } from './types'

// 공지사항 첨부파일 버킷(비공개). DB/버킷 준비: supabase/notice-attachments.sql
export const NOTICE_BUCKET = 'notice-files'

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`
  return `${Math.max(1, Math.round(bytes / 1024))}KB`
}

// 브라우저가 바로 보여줄 수 있는 형식(PDF·이미지·텍스트)만 미리보기로 열고, 나머지(한글·엑셀 등)는 내려받는다.
const PREVIEWABLE = /\.(pdf|png|jpe?g|gif|webp|bmp|txt)$/i

export function canPreviewNoticeAttachment(a: BannerAttachment): boolean {
  return PREVIEWABLE.test(a.name)
}

// 첨부파일을 연다. 미리보기 가능한 형식은 새 탭에서 바로 보여주고, 아니면 원래 파일명으로 내려받는다.
// bucket 을 주면 다른 비공개 버킷(예: 게시판 board-files)의 첨부파일도 같은 방식으로 연다.
export async function openNoticeAttachment(a: BannerAttachment, bucket: string = NOTICE_BUCKET): Promise<void> {
  const preview = canPreviewNoticeAttachment(a)
  // 서명 URL을 기다린 뒤에 새 탭을 열면 팝업 차단(특히 모바일·인앱 브라우저)에 걸려 아무 반응이 없을 수 있어,
  // 누른 즉시 빈 탭을 먼저 열어 두고 주소가 준비되면 그 탭을 이동시킨다.
  const tab = preview ? window.open('', '_blank') : null
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(a.path, 600, preview ? undefined : { download: a.name })
  if (error || !data) {
    tab?.close()
    alert('파일을 열지 못했습니다: ' + (error?.message ?? '알 수 없는 오류'))
    return
  }
  if (tab) {
    tab.opener = null
    tab.location.href = data.signedUrl
    return
  }
  // 내려받기이거나 새 탭이 차단된 경우: 현재 창에서 링크를 누른다(내려받기는 화면이 그대로 유지된다).
  const link = document.createElement('a')
  link.href = data.signedUrl
  if (!preview) link.download = a.name
  document.body.appendChild(link)
  link.click()
  link.remove()
}
