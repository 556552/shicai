type AnalyzeDraft = {
  text: string
  images: File[]
}

export {}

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

type AnalyzeImageRectRequest = {
  type: 'analyzeImageRect'
  file: File
  rect: {
    x: number
    y: number
    width: number
    height: number
  }
  trim: boolean
}

type BatchSliceImageRequest = {
  type: 'batchSliceImage'
  file: File
  rects: Array<{
    x: number
    y: number
    width: number
    height: number
  }>
  fileNamePrefix: string
  mimeType: string
  quality: number
  trim: boolean
  skipBlank: boolean
  blankDarkRatio: number
}

type ImportWorkerRequest = AnalyzeRequest | OptimizeImageRequest | CropImageRequest | AnalyzeImageRectRequest | BatchSliceImageRequest

// 中文注释：是什么：sha256Hex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sha256Hex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function sha256Hex(value: string | ArrayBuffer) {
  const input = typeof value === 'string' ? new TextEncoder().encode(value) : value
  const digest = await crypto.subtle.digest('SHA-256', input)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

// 中文注释：是什么：imageSignature 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 imageSignature 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function imageSignature(file: File) {
  const buffer = await file.arrayBuffer()
  const hash = await sha256Hex(buffer)
  return {
    hash,
    size: file.size,
    type: file.type,
  }
}

// 中文注释：是什么：addEventListener 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addEventListener 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
self.addEventListener('message', (event: MessageEvent<ImportWorkerRequest>) => {
  void handleRequest(event.data)
})

// 中文注释：是什么：handleRequest 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleRequest 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function handleRequest(request: unknown) {
  try {
    if (!isRecord(request)) throw new Error('导入 Worker 请求无效')
    const type = safeGet(request, 'type')
    if (type === 'analyzeDrafts') {
      await analyzeDrafts(safeGet(request, 'drafts'))
      return
    }
    if (type === 'optimizeImage') {
      await optimizeImage(request as OptimizeImageRequest)
      return
    }
    if (type === 'cropImage') {
      await cropImage(request as CropImageRequest)
      return
    }
    if (type === 'analyzeImageRect') {
      await analyzeImageRect(request as AnalyzeImageRectRequest)
      return
    }
    if (type === 'batchSliceImage') {
      await batchSliceImage(request as BatchSliceImageRequest)
      return
    }
    throw new Error('导入 Worker 请求类型无效')
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : safeText(error) || '导入 Worker 执行失败',
    })
  }
}

// 中文注释：是什么：analyzeDrafts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 analyzeDrafts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function analyzeDrafts(drafts: unknown) {
  const items = []
  const sourceDrafts = Array.isArray(drafts) ? drafts : []
  for (const draft of sourceDrafts) {
    const source = isRecord(draft) ? draft : {}
    const images = []
    const draftImages = safeGet(source, 'images')
    const sourceImages = Array.isArray(draftImages) ? draftImages.filter(isFile) : []
    for (const file of sourceImages) {
      images.push(await imageSignature(file))
    }
    items.push({
      contentHash: await sha256Hex(JSON.stringify({
        text: safeText(safeGet(source, 'text')),
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        imageHashes: images.map((image) => image.hash),
      })),
      // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      originalSize: images.reduce((sum, image) => sum + image.size, 0),
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      imageTypes: [...new Set(images.map((image) => image.type).filter(Boolean))],
    })
  }
  self.postMessage({ type: 'analyzedDrafts', items })
}

// 中文注释：是什么：optimizeImage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 optimizeImage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function optimizeImage(request: OptimizeImageRequest) {
  const file = safeGet(request, 'file')
  if (!isFile(file)) throw new Error('图片文件无效')
  const minBytes = Math.max(0, Math.floor(safeNumber(safeGet(request, 'minBytes')) ?? 0))
  const maxDimension = Math.min(8192, Math.max(1, Math.floor(safeNumber(safeGet(request, 'maxDimension')) ?? 1920)))
  const quality = clampNumber(safeNumber(safeGet(request, 'quality')) ?? 0.86, 0.1, 1)
  if (file.type === 'image/gif' || file.size < minBytes) {
    self.postMessage({
      type: 'optimizedImage',
      fileName: file.name,
      mimeType: file.type,
      blob: file,
    })
    return
  }
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('当前环境不支持 Worker 图片压缩')
    context.drawImage(bitmap, 0, 0, width, height)
    const targetMimeType = file.type === 'image/png' && canvasHasTransparency(canvas)
      ? 'image/png'
      : 'image/webp'
    const blob = await canvas.convertToBlob({ type: targetMimeType, quality })
    if (!blob || blob.size >= file.size) {
      self.postMessage({
        type: 'optimizedImage',
        fileName: file.name,
        mimeType: file.type,
        blob: file,
      })
      return
    }
    self.postMessage({
      type: 'optimizedImage',
      fileName: replaceImageExtension(file.name, blob.type || targetMimeType),
      mimeType: blob.type || targetMimeType,
      blob,
    })
  } finally {
    bitmap.close()
  }
}

// 中文注释：是什么：cropImage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cropImage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function cropImage(request: CropImageRequest) {
  const file = safeGet(request, 'file')
  if (!isFile(file)) throw new Error('图片文件无效')
  const mimeType = normalizeImageMimeType(safeGet(request, 'mimeType'), file.type || 'image/png')
  const quality = clampNumber(safeNumber(safeGet(request, 'quality')) ?? 0.92, 0.1, 1)
  const bitmap = await createImageBitmap(file)
  try {
    const rect = normalizeCropRect(safeGet(request, 'rect'), bitmap.width, bitmap.height)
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
    const blob = await canvas.convertToBlob({ type: mimeType, quality })
    self.postMessage({
      type: 'croppedImage',
      fileName: replaceImageExtension(safeGet(request, 'fileName'), blob.type || mimeType),
      mimeType: blob.type || mimeType,
      blob,
    })
  } finally {
    bitmap.close()
  }
}

// 中文注释：是什么：analyzeImageRect 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 analyzeImageRect 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function analyzeImageRect(request: AnalyzeImageRectRequest) {
  const file = safeGet(request, 'file')
  if (!isFile(file)) throw new Error('图片文件无效')
  const bitmap = await createImageBitmap(file)
  try {
    const rect = normalizeCropRect(safeGet(request, 'rect'), bitmap.width, bitmap.height)
    const trim = Boolean(safeGet(request, 'trim'))
    const sampleWidth = Math.min(trim ? 260 : 120, rect.width)
    const sampleHeight = Math.min(trim ? 260 : 120, rect.height)
    const canvas = new OffscreenCanvas(sampleWidth, sampleHeight)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('当前环境不支持 Worker 图片采样')
    context.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height, 0, 0, sampleWidth, sampleHeight)
    const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data
    let dark = 0
    let minX = sampleWidth
    let minY = sampleHeight
    let maxX = 0
    let maxY = 0
    for (let y = 0; y < sampleHeight; y += 1) {
      for (let x = 0; x < sampleWidth; x += 1) {
        const offset = (y * sampleWidth + x) * 4
        const gray = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3
        if (gray < 245) {
          dark += 1
          if (trim) {
            minX = Math.min(minX, x)
            minY = Math.min(minY, y)
            maxX = Math.max(maxX, x)
            maxY = Math.max(maxY, y)
          }
        }
      }
    }
    const darkRatio = dark / Math.max(1, sampleWidth * sampleHeight)
    self.postMessage({
      type: 'imageRectAnalysis',
      darkRatio,
      trimRect: trim && minX <= maxX && minY <= maxY
        ? scaledTrimRect(rect, sampleWidth, sampleHeight, minX, minY, maxX, maxY)
        : rect,
    })
  } finally {
    bitmap.close()
  }
}

// 中文注释：批量切片复用同一次图片解码，避免大页 PDF 切片时为每个切片反复创建 Worker 和 bitmap。
async function batchSliceImage(request: BatchSliceImageRequest) {
  const file = safeGet(request, 'file')
  if (!isFile(file)) throw new Error('图片文件无效')
  const rects = Array.isArray(safeGet(request, 'rects')) ? safeGet(request, 'rects') as unknown[] : []
  const mimeType = normalizeImageMimeType(safeGet(request, 'mimeType'), file.type || 'image/webp')
  const quality = clampNumber(safeNumber(safeGet(request, 'quality')) ?? 0.92, 0.1, 1)
  const trim = Boolean(safeGet(request, 'trim'))
  const skipBlank = Boolean(safeGet(request, 'skipBlank'))
  const blankDarkRatio = clampNumber(safeNumber(safeGet(request, 'blankDarkRatio')) ?? 0.006, 0, 1)
  const fileNamePrefix = safeText(safeGet(request, 'fileNamePrefix')) || file.name.replace(/\.[^.]+$/, '') || 'slice'
  const bitmap = await createImageBitmap(file)
  try {
    const slices = []
    for (const [index, sourceRect] of rects.entries()) {
      const baseRect = normalizeCropRect(sourceRect, bitmap.width, bitmap.height)
      const analysis = analyzeBitmapRect(bitmap, baseRect, trim)
      const rect = analysis.trimRect
      if (skipBlank && analysis.darkRatio < blankDarkRatio) continue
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
      const blob = await canvas.convertToBlob({ type: mimeType, quality })
      slices.push({
        blob,
        fileName: replaceImageExtension(`${fileNamePrefix}-${String(index + 1).padStart(3, '0')}`, blob.type || mimeType),
        mimeType: blob.type || mimeType,
        rect,
        sourceIndex: index,
      })
    }
    self.postMessage({ type: 'batchSlicedImage', slices })
  } finally {
    bitmap.close()
  }
}

function analyzeBitmapRect(bitmap: ImageBitmap, rect: ReturnType<typeof normalizeCropRect>, trim: boolean) {
  const sampleWidth = Math.min(trim ? 260 : 120, rect.width)
  const sampleHeight = Math.min(trim ? 260 : 120, rect.height)
  const canvas = new OffscreenCanvas(sampleWidth, sampleHeight)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return { darkRatio: 1, trimRect: rect }
  context.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height, 0, 0, sampleWidth, sampleHeight)
  const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data
  let dark = 0
  let minX = sampleWidth
  let minY = sampleHeight
  let maxX = 0
  let maxY = 0
  for (let y = 0; y < sampleHeight; y += 1) {
    for (let x = 0; x < sampleWidth; x += 1) {
      const offset = (y * sampleWidth + x) * 4
      const gray = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3
      if (gray < 245) {
        dark += 1
        if (trim) {
          minX = Math.min(minX, x)
          minY = Math.min(minY, y)
          maxX = Math.max(maxX, x)
          maxY = Math.max(maxY, y)
        }
      }
    }
  }
  return {
    darkRatio: dark / Math.max(1, sampleWidth * sampleHeight),
    trimRect: trim && minX <= maxX && minY <= maxY
      ? scaledTrimRect(rect, sampleWidth, sampleHeight, minX, minY, maxX, maxY)
      : rect,
  }
}

// 中文注释：是什么：canvasHasTransparency 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 canvasHasTransparency 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function canvasHasTransparency(canvas: OffscreenCanvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] < 255) return true
  }
  return false
}

// 中文注释：是什么：normalizeCropRect 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeCropRect 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeCropRect(
  rect: unknown,
  imageWidth: number,
  imageHeight: number,
) {
  const source = isRecord(rect) ? rect : {}
  const safeImageWidth = Math.max(1, Math.floor(safeNumber(imageWidth) ?? 1))
  const safeImageHeight = Math.max(1, Math.floor(safeNumber(imageHeight) ?? 1))
  const x = clampNumber(Math.round(safeNumber(safeGet(source, 'x')) ?? 0), 0, safeImageWidth - 1)
  const y = clampNumber(Math.round(safeNumber(safeGet(source, 'y')) ?? 0), 0, safeImageHeight - 1)
  const width = clampNumber(Math.round(safeNumber(safeGet(source, 'width')) ?? safeImageWidth), 1, safeImageWidth - x)
  const height = clampNumber(Math.round(safeNumber(safeGet(source, 'height')) ?? safeImageHeight), 1, safeImageHeight - y)
  return { x, y, width, height }
}

// 中文注释：是什么：scaledTrimRect 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scaledTrimRect 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scaledTrimRect(
  rect: ReturnType<typeof normalizeCropRect>,
  sampleWidth: number,
  sampleHeight: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
) {
  const pad = 8
  const scaleX = rect.width / sampleWidth
  const scaleY = rect.height / sampleHeight
  const left = clampNumber(Math.round(rect.x + (minX - pad) * scaleX), rect.x, rect.x + rect.width - 1)
  const top = clampNumber(Math.round(rect.y + (minY - pad) * scaleY), rect.y, rect.y + rect.height - 1)
  const right = clampNumber(Math.round(rect.x + (maxX + 1 + pad) * scaleX), left + 1, rect.x + rect.width)
  const bottom = clampNumber(Math.round(rect.y + (maxY + 1 + pad) * scaleY), top + 1, rect.y + rect.height)
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  }
}

// 中文注释：是什么：clampNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clampNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clampNumber(value: number, min: number, max: number) {
  const safeValue = Number.isFinite(value) ? value : min
  return Math.min(max, Math.max(min, safeValue))
}

// 中文注释：是什么：replaceImageExtension 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 replaceImageExtension 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function replaceImageExtension(fileName: unknown, mimeType: unknown) {
  const safeMimeType = normalizeImageMimeType(mimeType)
  const extension = safeMimeType === 'image/png' ? 'png' : safeMimeType === 'image/jpeg' ? 'jpg' : 'webp'
  const baseName = safeText(fileName).replace(/\.[^.]+$/, '')
  return `${baseName || 'image'}.${extension}`
}

// 中文注释：是什么：normalizeImageMimeType 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeImageMimeType 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeImageMimeType(value: unknown, fallback = 'image/png') {
  const mimeType = safeText(value).toLowerCase()
  if (mimeType === 'image/png' || mimeType === 'image/jpeg' || mimeType === 'image/webp') return mimeType
  return fallback === 'image/jpeg' || fallback === 'image/webp' ? fallback : 'image/png'
}

// 中文注释：是什么：safeGet 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeGet 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeGet(value: unknown, key: PropertyKey) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof key === 'symbol') return undefined
  const safeKey = typeof key === 'number' ? key : String(key)
  try {
    return (value as Record<string | number, unknown>)[safeKey]
  } catch {
    return undefined
  }
}

// 中文注释：是什么：isRecord 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isRecord 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// 中文注释：是什么：isFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isFile(value: unknown): value is File {
  return typeof File !== 'undefined' && value instanceof File
}

// 中文注释：是什么：safeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
  } catch {
    return undefined
  }
}
