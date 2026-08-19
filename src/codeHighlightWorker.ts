import { highlightWithShiki } from './codeHighlightEngine'

/*
 * 代码高亮 Worker。
 *
 * 高亮是纯字符串到字符串的计算，天生适合离开主线程：一篇技术文档里十几个代码块串起来足以造成可感的长任务，
 * 而这段时间用户正在滚动阅读。净化留在主线程，因为 DOMPurify 需要 DOM。
 */

type HighlightRequest = {
  jobId: number
  source: string
  language: string
  theme: string
}

type HighlightResponse = {
  jobId: number
  /** null 表示语言不在白名单内，调用方应保持纯文本展示。 */
  html: string | null
  error?: string
}

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<HighlightRequest>) => void) | null
  postMessage: (message: HighlightResponse) => void
}

ctx.onmessage = (event: MessageEvent<HighlightRequest>) => {
  const request = event.data
  if (!request || typeof request !== 'object') return
  const jobId = Number(request.jobId)
  if (!Number.isFinite(jobId)) return
  void highlight(jobId, String(request.source ?? ''), String(request.language ?? ''), String(request.theme ?? ''))
}

async function highlight(jobId: number, source: string, language: string, theme: string) {
  try {
    ctx.postMessage({ jobId, html: await highlightWithShiki(source, language, theme) })
  } catch (error) {
    ctx.postMessage({
      jobId,
      html: null,
      error: error instanceof Error ? error.message : 'code highlight worker failed',
    })
  }
}
