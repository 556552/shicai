type AnalyzeDraft = {
  text: string
  images: File[]
}

type AnalyzeRequest = {
  type: 'analyzeDrafts'
  drafts: AnalyzeDraft[]
}

type OptimizeImageRequest = {
  type: 'optimizeImage'
  file: File
  maxDimension: number
  minBytes: number
  quality: number
}

type CropImageRequest = {
  type: 'cropImage'
  file: File
  rect: {
    x: number
    y: number
    width: number
    height: number
  }
  fileName: string
  mimeType: string
  quality: number
}

type ImportWorkerRequest = AnalyzeRequest | OptimizeImageRequest | CropImageRequest

async function sha256Hex(value: string | ArrayBuffer) {
  const input = typeof value === 'string' ? new TextEncoder().encode(value) : value
  const digest = await crypto.subtle.digest('SHA-256', input)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function imageSignature(file: File) {
  const buffer = await file.arrayBuffer()
  const hash = await sha256Hex(buffer)
  return {
    hash,
    size: file.size,
    type: file.type,
  }
}

self.addEventListener('message', (event: MessageEvent<ImportWorkerRequest>) => {
  void handleRequest(event.data)
})

async function handleRequest(request: ImportWorkerRequest) {
  try {
    if (request.type === 'analyzeDrafts') {
      await analyzeDrafts(request.drafts)
      return
    }
    if (request.type === 'optimizeImage') {
      await optimizeImage(request)
      return
    }
    if (request.type === 'cropImage') {
      await cropImage(request)
    }
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    })
  }
}

async function analyzeDrafts(drafts: AnalyzeDraft[]) {
  const items = []
  for (const draft of drafts) {
    const images = []
    for (const file of draft.images) {
      images.push(await imageSignature(file))
    }
    items.push({
      contentHash: await sha256Hex(JSON.stringify({
        text: draft.text,
        imageHashes: images.map((image) => image.hash).sort(),
      })),
      originalSize: images.reduce((sum, image) => sum + image.size, 0),
      imageTypes: [...new Set(images.map((image) => image.type).filter(Boolean))],
    })
  }
  self.postMessage({ type: 'analyzedDrafts', items })
}

async function optimizeImage(request: OptimizeImageRequest) {
  if (request.file.type === 'image/gif' || request.file.size < request.minBytes) {
    self.postMessage({
      type: 'optimizedImage',
      fileName: request.file.name,
      mimeType: request.file.type,
      blob: request.file,
    })
    return
  }
  const bitmap = await createImageBitmap(request.file)
  try {
    const scale = Math.min(1, request.maxDimension / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('当前环境不支持 Worker 图片压缩')
    context.drawImage(bitmap, 0, 0, width, height)
    const targetMimeType = request.file.type === 'image/png' && canvasHasTransparency(canvas)
      ? 'image/png'
      : 'image/webp'
    const blob = await canvas.convertToBlob({ type: targetMimeType, quality: request.quality })
    if (!blob || blob.size >= request.file.size) {
      self.postMessage({
        type: 'optimizedImage',
        fileName: request.file.name,
        mimeType: request.file.type,
        blob: request.file,
      })
      return
    }
    self.postMessage({
      type: 'optimizedImage',
      fileName: replaceImageExtension(request.file.name, blob.type || targetMimeType),
      mimeType: blob.type || targetMimeType,
      blob,
    })
  } finally {
    bitmap.close()
  }
}

async function cropImage(request: CropImageRequest) {
  const bitmap = await createImageBitmap(request.file)
  try {
    const rect = normalizeCropRect(request.rect, bitmap.width, bitmap.height)
    const canvas = new OffscreenCanvas(rect.width, rect.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('当前环境不支持 Worker 图片裁剪')
    context.drawImage(
      bitmap,
      rect.x,
      rect.y,
      rect.width,
      rect.height,
      0,
      0,
      rect.width,
      rect.height,
    )
    const blob = await canvas.convertToBlob({ type: request.mimeType, quality: request.quality })
    self.postMessage({
      type: 'croppedImage',
      fileName: replaceImageExtension(request.fileName, blob.type || request.mimeType),
      mimeType: blob.type || request.mimeType,
      blob,
    })
  } finally {
    bitmap.close()
  }
}

function canvasHasTransparency(canvas: OffscreenCanvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] < 255) return true
  }
  return false
}

function normalizeCropRect(
  rect: CropImageRequest['rect'],
  imageWidth: number,
  imageHeight: number,
) {
  const x = clampNumber(Math.round(rect.x), 0, imageWidth - 1)
  const y = clampNumber(Math.round(rect.y), 0, imageHeight - 1)
  const width = clampNumber(Math.round(rect.width), 1, imageWidth - x)
  const height = clampNumber(Math.round(rect.height), 1, imageHeight - y)
  return { x, y, width, height }
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function replaceImageExtension(fileName: string, mimeType: string) {
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp'
  const baseName = fileName.replace(/\.[^.]+$/, '')
  return `${baseName || 'image'}.${extension}`
}
