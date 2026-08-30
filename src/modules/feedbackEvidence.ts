import type { FeedbackEvidenceReference } from './feedbackSystem'

export const DEFAULT_FEEDBACK_EVIDENCE_MAX_BYTES = 32 * 1024 * 1024

export function createFeedbackEvidenceRequestGate() {
  let latestRequestId = 0
  return {
    begin() {
      latestRequestId += 1
      return latestRequestId
    },
    invalidate() {
      latestRequestId += 1
    },
    isCurrent(requestId: number) {
      return requestId === latestRequestId
    },
  }
}

function evidenceMediaCategory(type: string) {
  const normalized = type.trim().toLowerCase()
  if (normalized.startsWith('image/')) return '图片'
  if (normalized.startsWith('audio/')) return '音频'
  if (normalized.startsWith('video/')) return '视频'
  if (normalized.includes('pdf')) return 'PDF'
  if (normalized.includes('json') || normalized.includes('csv') || normalized.includes('spreadsheet')) return '结构化数据'
  if (normalized.startsWith('text/')) return '文本'
  return '文件'
}

function hex(bytes: Uint8Array) {
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('')
}

/** 中文注释：浏览器只保存文件摘要、类别和大小，不上传文件，也不持久化文件名或路径。 */
export async function feedbackArtifactEvidenceReference(
  file: Pick<File, 'arrayBuffer' | 'size' | 'type'>,
  maxBytes = DEFAULT_FEEDBACK_EVIDENCE_MAX_BYTES,
): Promise<FeedbackEvidenceReference> {
  if (!Number.isFinite(file.size) || file.size < 0 || file.size > maxBytes) {
    throw new Error(`证据文件不能超过 ${Math.max(0, Math.floor(maxBytes))} 字节`)
  }
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const category = evidenceMediaCategory(file.type)
  return {
    id: `artifact:sha256:${hex(new Uint8Array(digest))}`,
    kind: 'artifact',
    label: `${category} · ${Math.max(0, Math.round(file.size))} 字节 · 本机 SHA-256 校验`,
    verificationStatus: 'verified',
  }
}
