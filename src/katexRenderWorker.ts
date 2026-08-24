type KatexWorkerRequest = {
  jobId: number
  tex: string
  display: boolean
}

type KatexWorkerResponse = {
  jobId: number
  html: string | null
  error?: string
}

const KATEX_MACROS = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\ce': '\\mathrm{#1}',
}

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<KatexWorkerRequest>) => void) | null
  postMessage: (message: KatexWorkerResponse) => void
}

// 中文注释：KaTeX 必须动态 import。静态引入会把整库打进 Worker 外壳，超过 64KB 门禁。
const katexModule = import('katex')

ctx.onmessage = (event: MessageEvent<KatexWorkerRequest>) => {
  const request = event.data
  if (!request || typeof request !== 'object') return
  const jobId = Number(request.jobId)
  if (!Number.isFinite(jobId)) return
  void render(jobId, String(request.tex ?? ''), Boolean(request.display))
}

async function render(jobId: number, tex: string, display: boolean) {
  try {
    const { default: katex } = await katexModule
    ctx.postMessage({
      jobId,
      html: katex.renderToString(tex, {
        output: 'htmlAndMathml',
        strict: 'ignore',
        throwOnError: false,
        trust: false,
        displayMode: display,
        macros: KATEX_MACROS,
      }),
    })
  } catch (error) {
    ctx.postMessage({
      jobId,
      html: null,
      error: error instanceof Error ? error.message : 'katex worker failed',
    })
  }
}
