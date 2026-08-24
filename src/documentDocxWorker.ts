import { parseDocxArchive, type ParsedDocxDocument } from './documentArchive'

type DocxWorkerRequest = {
  jobId: number
  data: ArrayBuffer
  fileName: string
}

type DocxWorkerResponse = {
  jobId: number
  parsed?: ParsedDocxDocument
  error?: string
}

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<DocxWorkerRequest>) => void) | null
  postMessage: (message: DocxWorkerResponse) => void
}

ctx.onmessage = (event: MessageEvent<DocxWorkerRequest>) => {
  const request = event.data
  if (!request || typeof request !== 'object') return
  const jobId = Number(request.jobId)
  if (!Number.isFinite(jobId)) return
  void parseDocx(jobId, request.data, String(request.fileName ?? ''))
}

async function parseDocx(jobId: number, data: ArrayBuffer, fileName: string) {
  try {
    ctx.postMessage({
      jobId,
      parsed: await parseDocxArchive(new Uint8Array(data), fileName),
    })
  } catch (error) {
    ctx.postMessage({
      jobId,
      error: error instanceof Error ? error.message : 'docx worker failed',
    })
  }
}