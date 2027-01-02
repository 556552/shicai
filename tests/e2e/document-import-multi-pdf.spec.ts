import { build } from 'esbuild'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdtemp, open, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const createdAt = '2026-06-27 09:00:00'

function tinyPdfBuffer(label: string, pageCount = 1, pageHeight = 240) {
  const count = Math.max(1, pageCount)
  const pageIds = Array.from({ length: count }, (_, index) => 4 + index * 2)
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map(
      (id) => `${id} 0 R`).join(' ')}] /Count ${count} >>\nendobj\n`,
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ]
  for (let index = 0; index < count; index += 1) {
    const pageId = 4 + index * 2
    const contentId = pageId + 1
    const topY = Math.max(80, pageHeight - 80)
    const bottomOffset = Math.max(80, topY - 40)
    const stream = `BT /F1 18 Tf 48 ${topY} Td (${label} ${index + 1} top) Tj 0 -${bottomOffset} Td (${label} ${index + 1} bottom) Tj ET`
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 ${pageHeight}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
      `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    )
  }
  let content = '%PDF-1.4\n'
  const offsets = objects.map((object) => {
    const offset = Buffer.byteLength(content, 'latin1')
    content += object
    return offset
  })
  const xrefOffset = Buffer.byteLength(content, 'latin1')
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((offset) => `${offset.toString().padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    `${xrefOffset}`,
    '%%EOF',
  ].join('\n')
  return Buffer.from(`${content}${xref}\n`, 'latin1')
}

async function largeSparsePdfFile(fillerBytes: number) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-large-pdf-'))
  const filePath = path.join(directory, 'over-historic-limit.pdf')
  const stream = 'BT /F1 18 Tf 48 150 Td (Large PDF range read) Tj ET'
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [4 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 240] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ]
  let prefix = '%PDF-1.4\n'
  const offsets = objects.map((object) => {
    const offset = Buffer.byteLength(prefix, 'latin1')
    prefix += object
    return offset
  })
  // 将稀疏区域放进合法但未被页面引用的流对象，避免 PDF.js 因文件空洞触发损坏文件恢复扫描。
  offsets.push(Buffer.byteLength(prefix, 'latin1'))
  prefix += `6 0 obj\n<< /Length ${fillerBytes} >>\nstream\n`
  const streamEnd = '\nendstream\nendobj\n'
  const xrefOffset = Buffer.byteLength(prefix, 'latin1') + fillerBytes + Buffer.byteLength(streamEnd, 'latin1')
  const suffix = [
    'xref',
    `0 ${offsets.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((offset) => `${offset.toString().padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${offsets.length + 1} /Root 1 0 R >>`,
    'startxref',
    `${xrefOffset}`,
    '%%EOF',
    '',
  ].join('\n')
  const prefixBytes = Buffer.from(prefix, 'latin1')
  const streamEndBytes = Buffer.from(streamEnd, 'latin1')
  const suffixBytes = Buffer.from(suffix, 'latin1')
  const file = await open(filePath, 'w')
  try {
    await file.write(prefixBytes, 0, prefixBytes.length, 0)
    await file.write(streamEndBytes, 0, streamEndBytes.length, prefixBytes.length + fillerBytes)
    await file.write(suffixBytes, 0, suffixBytes.length, xrefOffset)
  } finally {
    await file.close()
  }
  return { directory, filePath }
}

function appData() {
  const groups = [
    { id: 1, name: '默认素材库', itemCount: 0 },
    { id: 2, name: '高频考点', itemCount: 0 },
  ].map((group) => ({ ...group, createdAt, updatedAt: createdAt }))
  return {
    dbConfig: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'e2e' },
    status: { ok: true, message: 'fixture' },
    settings: {
      defaultGroupId: 1,
      defaultAllowRepeat: true,
      defaultOutputFormat: 'lines',
      autoDeduplicate: true,
      includeIndex: true,
      resultDisplayMode: 'auto',
      resultDensity: 'standard',
      theme: 'system',
      language: 'zh-CN',
      memoryEnabled: false,
      memoryAutoAddHistory: false,
      memoryNotifyTime: '19:00',
      memoryMaxDailyReviews: 50,
      memoryDesiredRetention: 0.9,
    },
    groups,
    activeGroupId: 1,
    items: [],
    materialPage: { total: 0, limit: 60, offset: 0, hasMore: false },
    history: [],
    historyPage: { total: 0, limit: 60, offset: 0, hasMore: false },
    presets: [],
    quoteGroups: [],
    quoteItems: [],
    tagStats: [],
    memory: {
      summary: {
        totalPlans: 0,
        totalReviews: 0,
        reviewedCount: 0,
        pendingCount: 0,
        dueCount: 0,
        overdueCount: 0,
        todayDueCount: 0,
        leechCount: 0,
        recallRate: 0,
        completionRate: 0,
        shouldNotify: false,
        notificationDate: '',
        notificationText: '',
      },
      dueReviews: [],
      upcomingReviews: [],
      dayCounts: [],
    },
  }
}

async function mockApp(page: Page, commandLog?: string[]) {
  const data = appData()
  const paged = { items: data.items, total: 0, limit: 60, offset: 0, hasMore: false }
  const backgroundPage = {
    items: [],
    total: 0,
    limit: 60,
    offset: 0,
    hasMore: false,
    summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
  }
  let importSession = {
    id: 1,
    sessionKey: 'e2e-large-pdf-import',
    targetGroupId: 1,
    targetGroupName: '默认素材库',
    status: 'preparing',
    sourceType: 'document-media',
    sourceFileName: '',
    sourceFileSize: 0,
    sourceFileHash: '',
    config: {},
    targetPolicy: {},
    priority: 0,
    lockedBy: null,
    lockedAt: null,
    heartbeatAt: null,
    nextRetryAt: null,
    retryCount: 0,
    totalCount: 1,
    preparedCount: 0,
    uploadedCount: 0,
    savedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    estimatedBytes: 0,
    checkpoint: {},
    errorMessage: '',
    startedAt: null,
    completedAt: null,
    deletedAt: null,
    createdAt,
    updatedAt: createdAt,
    items: [],
  }

  await page.route('**/api/*', (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const respond = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
    if (command) commandLog?.push(command)

    if (command === 'access_status') return respond({ required: false, authenticated: true })
    if (command === 'load_app_data' || command === 'save_app_settings') return respond(data)
    if (command === 'load_material_page') return respond(paged)
    if (command === 'list_import_sessions') return respond([])
    if (command === 'check_import_capacity') return respond({ ok: true, freeBytes: 10 ** 12, totalBytes: 10 ** 12, stagingBytes: 0, requiredBytes: 0, watermarkBytes: 0, warning: '' })
    if (command === 'create_import_session') {
      const payload = route.request().postDataJSON()
      importSession = { ...importSession, ...payload, id: 1, items: [] }
      return respond(importSession)
    }
    if (command === 'update_import_session') {
      importSession = { ...importSession, ...route.request().postDataJSON(), id: 1, items: [] }
      return respond(importSession)
    }
    if (command === 'upsert_import_items' || command === 'stage_import_item_asset_binary') return respond({ ok: true })
    if (command === 'stage_import_item_assets_binary') {
      // 批量暂存按请求顺序返回每张图片的确认，覆盖实际使用的二进制批次协议。
      const batch = JSON.parse(decodeURIComponent(route.request().headers()['x-import-batch'])) as { items: Array<{ clientItemId: string; assetIndex: number }> }
      return respond({ results: batch.items.map(({ clientItemId, assetIndex }) => ({ clientItemId, assetIndex, ok: true, response: { ok: true } })) })
    }
    if (command === 'enqueue_import_session') {
      importSession = { ...importSession, status: 'queued' }
      return respond(importSession)
    }
    if (command === 'list_background_assets') return respond(backgroundPage)
    if (command === 'load_recycle_bin' || command === 'load_operation_journal') return respond([])
    if (command === 'ops_status') return respond({ ok: true, service: 'fixture', startedAt: createdAt, time: createdAt, uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: null })
    if (command === 'load_history_detail') return respond({ text: '', payload: null, assets: [] })
    return respond({ ok: true, message: 'fixture', data })
  })
}

// 中文注释：PDF 页预览必须有可见墨迹，避免只渲染出白底图片但测试仍然通过。
async function expectImageHasVisibleInk(imageLocator: Locator) {
  const inkRatio = await imageLocator.evaluate(async (image) => {
    if (!(image instanceof HTMLImageElement)) return 0
    await image.decode().catch(() => undefined)
    const width = Math.min(160, image.naturalWidth)
    const height = Math.min(120, image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context || !width || !height) return 0
    context.drawImage(image, 0, 0, width, height)
    const pixels = context.getImageData(0, 0, width, height).data
    let dark = 0
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const gray = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3
      if (gray < 245) dark += 1
    }
    return dark / Math.max(1, pixels.length / 4)
  })
  expect(inkRatio).toBeGreaterThan(0.0005)
}

async function openPdfImport(page: Page, files: Array<{ name: string; buffer: Buffer }>) {
  await mockApp(page)
  await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/')
  await page.locator('[data-import-tasks-trigger]').click()
  await page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ }).click()
  const dialog = page.getByRole('dialog', { name: /文档导入拆分/ })
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: /选择文档/ }).first().click()
  await (await chooser).setFiles(files.map((file) => ({ ...file, mimeType: 'application/pdf' })))
  await expect(dialog.locator('.pdf-source-tab')).toHaveCount(files.length, { timeout: 20_000 })
  await expect(dialog.getByRole('button', { name: '渲染页码', exact: true })).toBeEnabled()
  return dialog
}

async function expectRetinaPdfPreview(image: Locator) {
  // 检查浏览器实际解码的像素与显示尺寸，防止仅设置高清状态却继续拉伸旧位图。
  await expect.poll(() => image.evaluate((element) => {
    const value = element as HTMLImageElement
    return value.naturalWidth / Math.max(1, value.getBoundingClientRect().width)
  })).toBeGreaterThan(1.8)
  await expectImageHasVisibleInk(image)
}

async function installPdfRenderControls(page: Page) {
  await page.addInitScript(() => {
    // 故障注入从用户记忆的总览倍率开始，让适宽确实产生新的高清渲染请求。
    window.localStorage.setItem('random-token-studio-pdf-view-scale', '0.2')
    const controls = {
      failNextRender: false,
      failNextCanvas: false,
      failCanvasCalls: 0,
      holdNextRender: false,
      renderStarts: 0,
      pending: [] as Array<() => void>,
      release() { controls.pending.splice(0).forEach((send) => send()) },
    }
    Object.assign(window, { __pdfRenderTestControls: controls })
    const BrowserWorker = window.Worker
    class ControlledWorker extends BrowserWorker {
      postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
        const request = message as { type?: string; requestId?: number }
        const send = () => super.postMessage(message, options ?? [])
        if (request.type === 'render') controls.renderStarts += 1
        if (request.type === 'render' && controls.holdNextRender) {
          controls.holdNextRender = false
          controls.pending.push(send)
        } else if (request.type === 'render' && controls.failNextRender) {
          controls.failNextRender = false
          controls.failNextCanvas = true
          controls.failCanvasCalls = 2
          queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
            data: { type: 'error', requestId: request.requestId, error: 'fixture preview render failed' },
          })))
        } else send()
      }
    }
    window.Worker = ControlledWorker
    const originalToBlob = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      controls.renderStarts += 1
      if (controls.failNextRender) {
        controls.failNextRender = false
        controls.failNextCanvas = true
        controls.failCanvasCalls = 2
      }
      if (controls.failNextCanvas) {
        controls.failCanvasCalls -= 1
        controls.failNextCanvas = controls.failCanvasCalls > 0
        queueMicrotask(() => callback(null))
      } else if (controls.holdNextRender) {
        controls.holdNextRender = false
        controls.pending.push(() => originalToBlob.call(this, callback, type, quality))
      } else originalToBlob.call(this, callback, type, quality)
    }
  })
}

type PdfRenderTestControls = {
  failNextRender: boolean
  failNextCanvas: boolean
  holdNextRender: boolean
  renderStarts: number
  pending: Array<() => void>
  release: () => void
}

// 中文注释：Worker 本体取消在单元测试覆盖；这里固定渲染响应，专门验证 Dialog 不将取消误作降级。
async function installCancellablePdfWorker(page: Page) {
  await page.addInitScript(() => {
    // 故障注入从用户记忆的总览倍率开始，让适宽确实产生新的高清渲染请求。
    window.localStorage.setItem('random-token-studio-pdf-view-scale', '0.2')
    type Request = { type: string; requestId: number; sourceId: string; file?: File; scale?: number; pageNumbers?: number[] }
    const controls = { holdNext: false, heldIds: [] as number[], cancelledIds: [] as number[], releasedSources: [] as string[], fallbackWorkers: 0 }
    Object.assign(window, { __pdfCancellationControls: controls })
    const BrowserWorker = window.Worker
    class PdfWorker extends EventTarget {
      postMessage(request: Request) {
        const respond = (data: unknown) => this.dispatchEvent(new MessageEvent('message', { data }))
        if (request.type === 'register') {
          void request.file!.text().then((content) => respond({ type: 'registered', requestId: request.requestId, pageCount: Number(/\/Count (\d+)/.exec(content)?.[1] ?? 1) }))
        } else if (request.type === 'cancel') {
          controls.cancelledIds.push(request.requestId)
          controls.heldIds = controls.heldIds.filter((id) => id !== request.requestId)
          queueMicrotask(() => respond({ type: 'error', requestId: request.requestId, error: 'RenderingCancelledException' }))
        } else if (request.type === 'release') controls.releasedSources.push(request.sourceId)
        else if (controls.holdNext) {
          controls.holdNext = false
          controls.heldIds.push(request.requestId)
        } else {
          void Promise.all(request.pageNumbers!.map(async (pageNumber) => {
            const canvas = document.createElement('canvas')
            canvas.width = Math.ceil(320 * request.scale!)
            canvas.height = Math.ceil(240 * request.scale!)
            const context = canvas.getContext('2d')!
            context.fillStyle = 'white'
            context.fillRect(0, 0, canvas.width, canvas.height)
            context.fillStyle = 'black'
            context.fillRect(canvas.width * 0.2, canvas.height * 0.2, canvas.width * 0.6, canvas.height * 0.2)
            const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), 'image/png'))
            const result = { blob, width: canvas.width, height: canvas.height, pageNumber, scale: request.scale }
            canvas.width = 0
            canvas.height = 0
            return result
          })).then((pages) => respond({ type: 'rendered', requestId: request.requestId, pages }))
        }
      }
      terminate() {}
    }
    window.Worker = new Proxy(BrowserWorker, {
      construct(Target, args: ConstructorParameters<typeof Worker>) {
        if (String(args[0]).includes('pdfRenderWorker')) return new PdfWorker()
        if (String(args[0]).includes('pdf.worker')) controls.fallbackWorkers += 1
        return new Target(...args)
      },
    })
  })
}

type PdfCancellationControls = { holdNext: boolean; heldIds: number[]; cancelledIds: number[]; releasedSources: string[]; fallbackWorkers: number }

test('PDF 暂存重建文件失败后仍保留原图并结束任务', async ({ page }) => {
  await page.route('**/pdf-spool', (route) => route.fulfill({ contentType: 'text/html', body: '<main></main>' }))
  await page.goto('/pdf-spool')
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import { pdfOutputSpool } from './src/modules/documentPdfOutput'
      window.checkSpool = async () => {
        const file = new File(['preview'], 'page.png', { type: 'image/png', lastModified: 123 })
        const items = [{ images: [file] }]
        const spool = pdfOutputSpool(1)
        const original = window.File
        window.File = new Proxy(original, { construct() { throw new DOMException('rebuild failed', 'InvalidStateError') } })
        try {
          await spool.stage(items, file.size)
          return [items[0].images[0] === file, await items[0].images[0].text()]
        } finally {
          window.File = original
          spool.close()
        }
      }
    ` }, bundle: true, write: false, define: { 'import.meta.env': '{}' },
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await page.evaluate(() => Promise.race([
    (window as unknown as { checkSpool: () => Promise<unknown[]> }).checkSpool(),
    new Promise((resolve) => setTimeout(() => resolve('timeout'), 3000)),
  ]))
  expect(result).toEqual([true, 'preview'])
})

test('imports and queues a 391 MB PDF through range reads', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', '大文件回归在 Chromium 单次验证，避免重复传输大型 fixture')
  test.setTimeout(60_000)
  const fixture = await largeSparsePdfFile(391 * 1024 * 1024)
  const commandLog: string[] = []
  try {
    await mockApp(page, commandLog)
    await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'materials'))
    await page.goto('/')
    // 中文注释：IA 减法后文档导入从素材库工具栏的导入任务 Sheet 进入。
    await page.locator('[data-import-tasks-trigger]').click()
    await page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ }).click()
    const dialog = page.getByRole('dialog', { name: /文档导入拆分/ })
    const chooser = page.waitForEvent('filechooser')
    await dialog.getByRole('button', { name: /选择文档/ }).first().click()
    await (await chooser).setFiles(fixture.filePath)
    await expect(dialog.locator('.document-import-header')).toContainText('391.0 MB')
    await expect(dialog.locator('.pdf-source-tab')).toContainText('over-historic-limit.pdf', { timeout: 30_000 })
    const renderedPage = dialog.locator('.pdf-source-pane.active .pdf-crop-frame img').first()
    await expect(renderedPage).toBeVisible({ timeout: 30_000 })
    await expectImageHasVisibleInk(renderedPage)
    // 中文注释：即使 PDF 含有文本层，也不应自动生成已勾选的文本素材干扰多图单条保存。
    await expect(dialog.locator('.document-preview-item')).toHaveCount(0)
    await dialog.getByRole('button', { name: '整页加入', exact: true }).click()
    await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
    await dialog.getByRole('button', { name: '直接保存', exact: true }).click()
    await expect(page.getByText('已从文档直接保存 1 条素材')).toBeVisible()
    expect(commandLog).toEqual(expect.arrayContaining([
      'check_import_capacity',
      'create_import_session',
      'upsert_import_items',
      'stage_import_item_assets_binary',
      'enqueue_import_session',
    ]))
  } finally {
    await rm(fixture.directory, { force: true, recursive: true })
  }
})

for (const viewport of [
  { width: 320, height: 568 },
  { width: 412, height: 839 },
  { width: 667, height: 375 },
  { width: 820, height: 1180 },
]) {
  test(`mobile PDF viewport ${viewport.width}x${viewport.height} keeps the canvas and tools reachable`, async ({ page }, testInfo) => {
    test.skip(!testInfo.project.use.isMobile, 'touch PDF workspace regression')
    await page.setViewportSize(viewport)
    await mockApp(page)
    await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'materials'))
    await page.goto('/')
    await page.locator('[data-import-tasks-trigger]').click()
    await page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ }).click()
    const dialog = page.getByRole('dialog', { name: /文档导入拆分/ })
    const chooser = page.waitForEvent('filechooser')
    await dialog.getByRole('button', { name: /选择文档/ }).first().click()
    await (await chooser).setFiles([
      { name: 'layout-main.pdf', mimeType: 'application/pdf', buffer: tinyPdfBuffer('Layout main', 2) },
      { name: 'layout-reference.pdf', mimeType: 'application/pdf', buffer: tinyPdfBuffer('Layout reference') },
    ])

    // 真实点击正文里的延迟页码，能发现工具栏和页脚挤空正文后截获点击的问题。
    await dialog.getByRole('button', { name: '加载并选择第 2 页', exact: true }).click()
    await expect(dialog.getByRole('button', { name: '选择第 2 页', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: '全屏编辑', exact: true }).click()
    const fullscreen = dialog.locator('.pdf-fullscreen-dialog')
    await expect(fullscreen).toBeVisible()
    const layout = await fullscreen.evaluate((root) => {
      const crop = root.querySelector<HTMLElement>('.pdf-crop-stage')!
      const tools = root.querySelector<HTMLElement>('.pdf-slice-actions')!
      const body = root.querySelector<HTMLElement>('.document-import-body')!
      const workbench = root.querySelector<HTMLElement>('.document-pdf-workbench')!
      const editor = root.querySelector<HTMLElement>('.pdf-dual-editor')!
      return {
        cropRatio: crop.getBoundingClientRect().height / root.getBoundingClientRect().height,
        combinedCropRatio: Array.from(root.querySelectorAll<HTMLElement>('.pdf-crop-stage'))
          .reduce((height, stage) => height + stage.getBoundingClientRect().height, 0) / root.getBoundingClientRect().height,
        cropHeight: crop.getBoundingClientRect().height,
        bodyHeight: body.getBoundingClientRect().height,
        workbenchHeight: workbench.getBoundingClientRect().height,
        editorHeight: editor.getBoundingClientRect().height,
        gridRows: getComputedStyle(body).gridTemplateRows,
        gridAreas: getComputedStyle(body).gridTemplateAreas,
        toolHeight: tools.clientHeight,
        tallestControl: Math.max(...Array.from(tools.querySelectorAll('button, input'), (control) => control.getBoundingClientRect().height)),
        bodyRows: getComputedStyle(body).gridTemplateRows.trim().split(/\s+/).length,
      }
    })
    if (viewport.width === 820) {
      // 平板竖屏将两份 PDF 纵向排列；两画布共享同一工作区轨道，不应要求各自占满一半屏幕。
      expect(layout.combinedCropRatio, JSON.stringify(layout)).toBeGreaterThan(0.55)
      expect(layout.workbenchHeight).toBeGreaterThanOrEqual(layout.bodyHeight - 1)
      expect(layout.editorHeight).toBeGreaterThan(layout.bodyHeight * 0.8)
    } else expect(layout.cropRatio, JSON.stringify(layout)).toBeGreaterThan(0.4)
    expect(layout.toolHeight).toBeGreaterThanOrEqual(layout.tallestControl)
    expect(layout.bodyRows).toBe(1)

    const frame = fullscreen.locator('.pdf-source-pane.active .pdf-crop-frame')
    const initialWidth = (await frame.boundingBox())!.width
    // 初始即为适宽；先真实缩小，再确认适宽恢复画布，避免把默认适宽误判为无响应。
    await fullscreen.getByRole('button', { name: '14%', exact: true }).click()
    await expect.poll(async () => (await frame.boundingBox())!.width).toBeLessThan(initialWidth / 2)
    await fullscreen.getByRole('button', { name: '适宽', exact: true }).click()
    await expect.poll(async () => (await frame.boundingBox())!.width).toBeCloseTo(initialWidth, 0)
    await expectImageHasVisibleInk(frame.locator('img'))
    await frame.click({ trial: true })
    await fullscreen.getByRole('button', { name: '全部PDF来源', exact: true }).click({ trial: true })
    await page.screenshot({ path: testInfo.outputPath('pdf-fullscreen.png'), animations: 'disabled' })
    await fullscreen.getByRole('button', { name: '退出全屏', exact: true }).click()
    await expect(fullscreen).toBeHidden()
    await expect(dialog.locator('.document-import-preview')).toBeVisible()
  })
}

test('PDF fit width preserves the selected page and crop while each source stays sharp and output keeps its configured scale', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'Retina display and output scale regression')
  await page.setViewportSize({ width: 820, height: 1180 })
  const dialog = await openPdfImport(page, [
    { name: 'retina-a.pdf', buffer: tinyPdfBuffer('Retina A', 3) },
    { name: 'retina-b.pdf', buffer: tinyPdfBuffer('Retina B') },
  ])
  await dialog.getByLabel('渲染倍率', { exact: true }).fill('0.8')
  await dialog.getByLabel('结束页', { exact: true }).fill('3')
  await dialog.getByRole('button', { name: '渲染页码', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '选择第 3 页', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '选择第 3 页', exact: true }).click()
  await dialog.getByRole('button', { name: '全屏编辑', exact: true }).click()

  const firstPane = dialog.locator('.pdf-source-pane').filter({ hasText: 'retina-a.pdf' })
  const frame = firstPane.locator('.pdf-crop-frame')
  await frame.scrollIntoViewIfNeeded()
  const box = await frame.boundingBox()
  if (!box) throw new Error('PDF crop frame is not visible')
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.7, { steps: 4 })
  await page.mouse.up()
  const crop = frame.locator('.pdf-crop-rect')
  await expect(crop).toBeVisible()
  const originalCrop = await crop.getAttribute('style')
  const originalThumbnail = await firstPane.getByRole('button', { name: '选择第 3 页', exact: true }).locator('img').getAttribute('src')

  await dialog.getByRole('button', { name: '适宽', exact: true }).click()
  await expectRetinaPdfPreview(frame.locator('img'))
  await expect(firstPane.getByRole('button', { name: '选择第 3 页', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(crop).toHaveAttribute('style', originalCrop!)
  await expect(firstPane.getByRole('button', { name: '选择第 3 页', exact: true }).locator('img')).toHaveAttribute('src', originalThumbnail!)

  const secondPane = dialog.locator('.pdf-source-pane').filter({ hasText: 'retina-b.pdf' })
  await dialog.locator('.pdf-source-tab').filter({ hasText: 'retina-b.pdf' }).getByRole('button').first().click()
  await dialog.getByRole('button', { name: '适宽', exact: true }).click()
  await expectRetinaPdfPreview(secondPane.locator('.pdf-crop-frame img'))
  await dialog.getByRole('button', { name: '退出全屏', exact: true }).click()
  await expect(dialog.getByLabel('渲染倍率', { exact: true })).toHaveValue('0.8')
  await firstPane.getByRole('button', { name: '加入 retina-a.pdf 第 3 页到当前素材', exact: true }).click()
  const outputImage = dialog.locator('.pdf-gallery-session-thumb img').first()
  await expect.poll(() => outputImage.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(256)
})

test('PDF preview cancellation preserves crop and output scale without releasing sources or falling back', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium' || !testInfo.project.use.isMobile, 'controlled cancellation integration')
  await installCancellablePdfWorker(page)
  await page.setViewportSize({ width: 820, height: 1180 })
  const dialog = await openPdfImport(page, [
    { name: 'cancel-a.pdf', buffer: tinyPdfBuffer('Cancel A', 3) },
    { name: 'cancel-b.pdf', buffer: tinyPdfBuffer('Cancel B') },
  ])
  await dialog.getByLabel('渲染倍率', { exact: true }).fill('0.8')
  await dialog.getByLabel('结束页', { exact: true }).fill('3')
  await dialog.getByRole('button', { name: '渲染页码', exact: true }).click()
  const firstPane = dialog.locator('.pdf-source-pane').filter({ hasText: 'cancel-a.pdf' })
  await expect(firstPane.getByRole('button', { name: '选择第 3 页', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '全屏编辑', exact: true }).click()
  const frame = firstPane.locator('.pdf-crop-frame')
  const fit = dialog.getByRole('button', { name: '适宽', exact: true })
  await fit.click()
  await expectRetinaPdfPreview(frame.locator('img'))
  await frame.scrollIntoViewIfNeeded()
  const box = await frame.boundingBox()
  if (!box) throw new Error('PDF crop frame is not visible')
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.7, { steps: 4 })
  await page.mouse.up()
  const crop = frame.locator('.pdf-crop-rect')
  await expect(crop).toBeVisible()
  const originalCrop = await crop.getAttribute('style')
  const originalThumbnail = await firstPane.getByRole('button', { name: '选择第 1 页', exact: true }).locator('img').getAttribute('src')
  await page.evaluate(() => { (window as unknown as { __pdfCancellationControls: PdfCancellationControls }).__pdfCancellationControls.holdNext = true })
  // 适宽副本已经缓存；放大产生新的高清请求，再用适宽取消，验证实际取消路径。
  await dialog.getByTitle('放大 PDF', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pdfCancellationControls: PdfCancellationControls }).__pdfCancellationControls.heldIds.length)).toBe(1)
  const heldId = await page.evaluate(() => (window as unknown as { __pdfCancellationControls: PdfCancellationControls }).__pdfCancellationControls.heldIds[0])
  await fit.click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pdfCancellationControls: PdfCancellationControls }).__pdfCancellationControls.cancelledIds)).toContain(heldId)
  await expectRetinaPdfPreview(frame.locator('img'))
  await expect(crop).toHaveAttribute('style', originalCrop!)
  await expect(firstPane.getByRole('button', { name: '选择第 1 页', exact: true }).locator('img')).toHaveAttribute('src', originalThumbnail!)
  // 旧页高清渲染未完成时切换到已加载页，取消只影响显示副本。
  await page.evaluate(() => { (window as unknown as { __pdfCancellationControls: PdfCancellationControls }).__pdfCancellationControls.holdNext = true })
  await dialog.getByTitle('放大 PDF', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pdfCancellationControls: PdfCancellationControls }).__pdfCancellationControls.heldIds.length)).toBe(1)
  await firstPane.getByRole('button', { name: '选择第 2 页', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pdfCancellationControls: PdfCancellationControls }).__pdfCancellationControls.heldIds.length)).toBe(0)
  await expectRetinaPdfPreview(frame.locator('img'))
  await expect(firstPane.getByRole('button', { name: '选择第 2 页', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await firstPane.getByRole('button', { name: '加入 cancel-a.pdf 第 2 页到当前素材', exact: true }).click()
  await expect.poll(() => dialog.locator('.pdf-gallery-session-thumb img').first().evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(256)
  const secondPane = dialog.locator('.pdf-source-pane').filter({ hasText: 'cancel-b.pdf' })
  await dialog.locator('.pdf-source-tab').filter({ hasText: 'cancel-b.pdf' }).getByRole('button').first().click()
  await fit.click()
  await expectRetinaPdfPreview(secondPane.locator('.pdf-crop-frame img'))
  await secondPane.getByRole('button', { name: '加入 cancel-b.pdf 第 1 页到当前素材', exact: true }).click()
  await expect(dialog.locator('.pdf-gallery-session-thumb-wrap')).toHaveCount(2)
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('2/2000 张')
  const controls = await page.evaluate(() => (window as unknown as { __pdfCancellationControls: PdfCancellationControls }).__pdfCancellationControls)
  expect(controls.releasedSources).toEqual([])
  expect(controls.fallbackWorkers).toBe(0)
  await dialog.getByRole('button', { name: '退出全屏', exact: true }).click()
  await expect(dialog.getByLabel('渲染倍率', { exact: true })).toHaveValue('0.8')
  await dialog.getByRole('button', { name: '直接保存', exact: true }).click()
  await expect(page.getByText('已从文档直接保存 1 条素材')).toBeVisible()
  await expect(dialog).toBeHidden()
})

test('PDF fit width requested during an output render upgrades after the busy operation completes', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium' || !testInfo.project.use.isMobile, 'controlled Worker regression')
  await installPdfRenderControls(page)
  await page.setViewportSize({ width: 820, height: 1180 })
  const dialog = await openPdfImport(page, [{ name: 'busy-preview.pdf', buffer: tinyPdfBuffer('Busy preview') }])
  await dialog.getByLabel('渲染倍率', { exact: true }).fill('0.8')
  await page.evaluate(() => {
    (window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }).__pdfRenderTestControls.holdNextRender = true
  })
  await dialog.getByRole('button', { name: '渲染页码', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (
    window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }
  ).__pdfRenderTestControls.pending.length)).toBe(1)
  await dialog.getByRole('button', { name: '适宽', exact: true }).click()
  await page.evaluate(() => {
    (window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }).__pdfRenderTestControls.release()
  })
  await expect(dialog.getByRole('button', { name: '渲染页码', exact: true })).toBeEnabled()
  await expectRetinaPdfPreview(dialog.locator('.pdf-crop-frame img'))
  await expect(dialog.getByLabel('渲染倍率', { exact: true })).toHaveValue('0.8')
})

test('PDF fit width retries after a preview render failure', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium' || !testInfo.project.use.isMobile, 'controlled Worker recovery regression')
  await installPdfRenderControls(page)
  await page.setViewportSize({ width: 820, height: 1180 })
  const dialog = await openPdfImport(page, [{ name: 'retry-preview.pdf', buffer: tinyPdfBuffer('Retry preview') }])
  const image = dialog.locator('.pdf-crop-frame img')
  const initialPixels = await image.evaluate(async (element) => {
    const img = element as HTMLImageElement
    await img.decode()
    return img.naturalWidth
  })
  await page.evaluate(() => {
    (window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }).__pdfRenderTestControls.failNextRender = true
  })
  await dialog.getByRole('button', { name: '适宽', exact: true }).click()
  await expect.poll(() => page.evaluate(() => {
    const controls = (window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }).__pdfRenderTestControls
    return !controls.failNextRender && !controls.failNextCanvas
  })).toBe(true)
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(initialPixels)
  await dialog.getByRole('button', { name: '适宽', exact: true }).click()
  await expectRetinaPdfPreview(image)
})

test('PDF fit width keeps one render in flight across repeated requests and completes the latest preview', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium' || !testInfo.project.use.isMobile, 'controlled render concurrency regression')
  await installPdfRenderControls(page)
  await page.setViewportSize({ width: 820, height: 1180 })
  const dialog = await openPdfImport(page, [{ name: 'single-flight.pdf', buffer: tinyPdfBuffer('Single flight') }])
  const image = dialog.locator('.pdf-crop-frame img')
  const initialPixels = await image.evaluate(async (element) => {
    const img = element as HTMLImageElement
    await img.decode()
    return img.naturalWidth
  })
  await page.evaluate(() => {
    const controls = (window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }).__pdfRenderTestControls
    controls.renderStarts = 0
    controls.holdNextRender = true
  })
  const fit = dialog.getByRole('button', { name: '适宽', exact: true })
  await fit.click()
  await expect.poll(() => page.evaluate(() => (
    window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }
  ).__pdfRenderTestControls.pending.length)).toBe(1)
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await fit.click()
    // 有意越过 180 ms 防抖窗口：重复点击必须跨越 effect 生命周期，才会暴露并发渲染。
    await page.waitForTimeout(240)
  }
  const pending = await page.evaluate(() => {
    const controls = (window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }).__pdfRenderTestControls
    return { pending: controls.pending.length, started: controls.renderStarts }
  })
  expect(pending).toEqual({ pending: 1, started: 1 })
  expect(await image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(initialPixels)
  await page.evaluate(() => {
    (window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }).__pdfRenderTestControls.release()
  })
  await expectRetinaPdfPreview(image)
  // 旧请求在多次适宽后失效，释放它之后只补一次最新请求，不重放所有点击。
  await expect.poll(() => page.evaluate(() => (
    window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }
  ).__pdfRenderTestControls.renderStarts)).toBe(2)
})

test('can collect crops from two selected PDFs into one previewable multi-image material', async ({ page }) => {
  await mockApp(page)
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'materials')
  })
  await page.goto('/')

  // 中文注释：IA 减法后文档导入从素材库工具栏的导入任务 Sheet 进入。
  await page.locator('[data-import-tasks-trigger]').click()
  const importButton = page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ })
  await expect(importButton).toBeEnabled()
  await importButton.click()

  const dialog = page.getByRole('dialog', { name: /文档导入拆分/ })
  await expect(dialog).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: /选择文档/ }).first().click()
  await (await chooser).setFiles([
    { name: 'multi-a.pdf', mimeType: 'application/pdf', buffer: tinyPdfBuffer('PDF A', 7) },
    { name: 'multi-b.pdf', mimeType: 'application/pdf', buffer: tinyPdfBuffer('PDF B') },
  ])

  await expect(dialog.getByText(/2 个来源/)).toBeVisible({ timeout: 20_000 })
  const sourcePanes = dialog.locator('.pdf-source-pane')
  await expect(sourcePanes).toHaveCount(2)
  await expect(dialog.locator('.pdf-source-pane-head')).toHaveCount(0)
  await expect(dialog.locator('.pdf-page-thumb')).toHaveCount(8)
  await expect(dialog.locator('.pdf-page-thumb.pending')).toHaveCount(6)
  await expectImageHasVisibleInk(dialog.locator('.pdf-source-pane.active .pdf-crop-frame img').first())
  await expect(sourcePanes.nth(0).locator('.pdf-page-strip')).toHaveAttribute('aria-label', /multi-a\.pdf/)
  await expect(sourcePanes.nth(1).locator('.pdf-page-strip')).toHaveAttribute('aria-label', /multi-b\.pdf/)
  await expect(sourcePanes.first().getByRole('button', { name: /选择第 1 页/ })).toBeVisible()
  await dialog.getByRole('button', { name: /加载并选择第 7 页/ }).click()
  await expect(dialog.getByRole('button', { name: '选择第 7 页' })).toBeVisible({ timeout: 10_000 })
  await expect(dialog.locator('.pdf-page-thumb.pending')).toHaveCount(5)
  await sourcePanes.nth(1).getByRole('button', { name: '选择第 1 页' }).click()
  await expect(sourcePanes.nth(0).locator('.pdf-page-strip')).toHaveAttribute('aria-label', /multi-a\.pdf/)
  await expect(sourcePanes.nth(1).locator('.pdf-page-strip')).toHaveAttribute('aria-label', /multi-b\.pdf/)
  await expect(sourcePanes.nth(1)).toHaveClass(/active/)
  await expect(dialog.locator('.pdf-source-tab.active')).toContainText('multi-a.pdf')
  await expect(dialog.locator('.pdf-zoom-controls > span')).toHaveText('100%')
  await expect(dialog.locator('.pdf-crop-zoom-shell').first()).toHaveAttribute('style', /width: 100%/)
  await expect(dialog.getByRole('button', { name: /全屏编辑/ })).toBeVisible()
  await dialog.getByRole('button', { name: /全屏编辑/ }).click()
  await expect(dialog.locator('.pdf-fullscreen-dialog')).toBeVisible()
  await expect(dialog.locator('.document-import-preview')).toBeHidden()
  await expect(dialog.locator('.document-import-inspector')).toBeHidden()
  await expect(dialog.locator('.pdf-source-pane')).toHaveCount(2)
  await expect(dialog.locator('.pdf-page-thumb')).toHaveCount(8)
  const fullscreenLayout = await dialog.locator('.pdf-fullscreen-dialog').evaluate((root) => {
    const rootRect = root.getBoundingClientRect()
    const cropStage = root.querySelector<HTMLElement>('.pdf-crop-stage')
    const pageStrip = root.querySelector<HTMLElement>('.pdf-page-strip.compact')
    const editor = root.querySelector<HTMLElement>('.pdf-dual-editor')
    return {
      cropStageRatio: (cropStage?.getBoundingClientRect().height ?? 0) / Math.max(1, rootRect.height),
      pageStripHeight: pageStrip?.getBoundingClientRect().height ?? 0,
      editorBottomPadding: editor ? Number.parseFloat(getComputedStyle(editor).paddingBottom) : 999,
    }
  })
  expect(fullscreenLayout.cropStageRatio).toBeGreaterThan(0.4)
  expect(fullscreenLayout.pageStripHeight).toBeLessThanOrEqual(60)
  expect(fullscreenLayout.editorBottomPadding).toBeLessThanOrEqual(60)
  await page.keyboard.press('Escape')
  await expect(dialog.locator('.pdf-fullscreen-dialog')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /全屏编辑/ })).toBeVisible()

  async function cropActivePageIntoCurrentMaterial(buttonName: string) {
    const frame = dialog.locator('.pdf-source-pane.active .pdf-crop-frame').first()
    await expect(frame).toBeVisible()
    await frame.scrollIntoViewIfNeeded()
    const box = await frame.boundingBox()
    if (!box) throw new Error('PDF crop frame is not visible')
    await page.mouse.move(box.x + box.width * 0.18, box.y + box.height * 0.22)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.82, box.y + box.height * 0.58, { steps: 4 })
    await page.mouse.up()
    const cropPanel = dialog.locator('.pdf-crop-selection-panel')
    await expect(cropPanel).toBeVisible()
    await cropPanel.getByRole('button', { name: buttonName, exact: true }).click()
  }

  for (const [index, fileName] of ['multi-a.pdf', 'multi-b.pdf'].entries()) {
    await dialog.locator('.pdf-source-tab').filter({ hasText: fileName }).getByRole('button').first().click()
    await cropActivePageIntoCurrentMaterial(index === 0 ? '创建多图素材' : '加入当前素材')
  }

  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  await expect(dialog.locator('.document-gallery-editor-item')).toHaveCount(2)
  await expect(dialog.locator('.document-gallery-editor-item').first()).toHaveAttribute('draggable', 'true')
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('2/2000 张')
  await expect(dialog.locator('.pdf-gallery-session-thumb-wrap')).toHaveCount(2)
  await dialog.getByRole('button', { name: '删除第 1 张图' }).click()
  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  await expect(dialog.locator('.pdf-gallery-session-thumb-wrap')).toHaveCount(1)
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('1/2000 张')
  await dialog.getByRole('button', { name: /预览当前素材/ }).click()
  const imageViewer = page.getByRole('dialog', { name: /图片预览/ })
  await expect(imageViewer).toBeVisible()
  const viewerToolbar = imageViewer.locator('.image-viewer-toolbar')
  const viewerImage = imageViewer.getByRole('region', { name: '图片预览内容', exact: true }).getByRole('img')
  await expect(viewerToolbar).toBeHidden()
  await expect(viewerImage).toBeVisible()
  await imageViewer.getByRole('button', { name: '显示工具栏' }).click()
  await expect(viewerToolbar).toBeVisible()
  const toolbarBox = await viewerToolbar.boundingBox()
  const imageBox = await viewerImage.boundingBox()
  if (!toolbarBox || !imageBox) throw new Error('Image viewer geometry is not measurable')
  expect(imageBox.y + 1).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height)
  await imageViewer.getByRole('button', { name: /关闭/ }).click()
  await expect(dialog.getByText(/1 块/).first()).toBeVisible()
})

test('renders the complete selected page range beyond the internal batch size', async ({ page }) => {
  await mockApp(page)
  await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/')

  await page.locator('[data-import-tasks-trigger]').click()
  await page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ }).click()
  const dialog = page.getByRole('dialog', { name: /文档导入拆分/ })
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: /选择文档/ }).first().click()
  await (await chooser).setFiles({
    name: 'range-pages.pdf',
    mimeType: 'application/pdf',
    buffer: tinyPdfBuffer('Range page', 14),
  })

  await expect(dialog.locator('.pdf-source-tab')).toContainText('range-pages.pdf', { timeout: 20_000 })
  await dialog.getByLabel('起始页').fill('2')
  await dialog.getByLabel('结束页').fill('14')
  await dialog.getByRole('button', { name: '渲染页码', exact: true }).click()

  const pageStrip = dialog.locator('.pdf-source-pane.active .pdf-page-strip')
  await expect(pageStrip.locator('.pdf-page-thumb:not(.pending)')).toHaveCount(13, { timeout: 20_000 })
  await expect(pageStrip.getByRole('button', { name: '选择第 14 页' })).toBeVisible()
  await expect(dialog.getByText(/range-pages\.pdf 已渲染第 2-14 页，共 13 页/)).toBeVisible()
})

test('distribution menus open with the selected library only and allow every writable destination', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await mockApp(page)
  const data = appData()
  data.groups = Array.from({ length: 5000 }, (_, index) => ({ ...data.groups[0], id: index + 1, name: '目标库 ' + (index + 1) }))
  await page.route('**/api/load_app_data', (route) => route.fulfill({ json: data }))
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/')
  await page.locator('[data-import-tasks-trigger]').click()
  await page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ }).click()
  const panel = page.locator('.document-distribution-panel')
  await expect(panel.locator('select option')).toHaveCount(4)
  // 空导入态隐藏分发区，选择文件后按真实键盘路径切换目标。
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('dialog', { name: /文档导入拆分/ }).getByRole('button', { name: /选择文档/ }).first().click()
  await (await chooser).setFiles({ name: 'targets.txt', mimeType: 'text/plain', buffer: Buffer.from('目标库测试') })
  const menu = panel.getByLabel('默认目标库', { exact: true })
  await expect(menu).toBeVisible()
  await expect(menu).toBeEnabled()
  await menu.focus()
  const pages = panel.getByLabel('素材库页码')
  await expect(pages).toBeVisible()
  await pages.focus()
  await pages.selectOption({ index: (await pages.locator('option').count()) - 1 })
  await menu.focus()
  await menu.selectOption('5000')
  await panel.getByLabel('页码从').focus()
  await expect(menu).toHaveValue('5000')
  await expect(panel.locator('select option')).toHaveCount(4)
})

test('latest cached PDF selection wins and batch output protects its gallery', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'controlled Worker timing')
  await page.setViewportSize({ width: 393, height: 852 })
  await installPdfRenderControls(page)
  const dialog = await openPdfImport(page, [{ name: 'race.pdf', buffer: tinyPdfBuffer('Race', 12) }])
  await dialog.getByLabel('结束页').fill('5')
  await dialog.getByRole('button', { name: '渲染页码', exact: true }).click()
  await expect(dialog.locator('.pdf-page-thumb:not(.pending)')).toHaveCount(5)
  const controls = (action: 'hold' | 'release' | 'count') => page.evaluate((command) => {
    const state = (window as unknown as { __pdfRenderTestControls: PdfRenderTestControls }).__pdfRenderTestControls
    if (command === 'hold') state.holdNextRender = true
    if (command === 'release') state.release()
    return state.pending.length
  }, action)
  const select = (n: number) => dialog.locator(`.pdf-page-thumb[data-page-number="${n}"]`)
  await controls('hold')
  await select(5).click()
  await expect.poll(() => controls('count')).toBe(1)
  await select(2).click()
  await controls('release')
  const add = dialog.getByRole('button', { name: /加入 race.pdf 第 2 页到当前素材/ })
  await expect(add).toBeEnabled()
  await expect(select(2)).toHaveAttribute('aria-pressed', 'true')
  await add.click()
  const all = dialog.getByRole('button', { name: '当前PDF全部页', exact: true })
  await controls('hold')
  await all.click()
  await expect.poll(() => controls('count')).toBe(1)
  await expect(dialog.locator('.document-preview-item button[title="删除"]')).toBeDisabled()
  await controls('release')
  await expect(all).toBeEnabled({ timeout: 20_000 })
  await expect(dialog.locator('.pdf-gallery-session-thumb')).toHaveCount(13)
})

test('keeps PDF page images bounded and restores the original output scale and order', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await page.addInitScript(() => {
    const urls = new Set<string>()
    const create = URL.createObjectURL.bind(URL)
    const revoke = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = (blob) => {
      const url = create(blob)
      if (blob instanceof File && blob.type.startsWith('image/')) urls.add(url)
      return url
    }
    URL.revokeObjectURL = (url) => { urls.delete(url); revoke(url) }
    Object.assign(window, { __pdfImageUrls: urls })
  })
  const dialog = await openPdfImport(page, [{ name: 'cache.pdf', buffer: tinyPdfBuffer('Cache', 24) }])
  await dialog.getByLabel('渲染倍率', { exact: true }).fill('0.8')
  await dialog.getByLabel('结束页').fill('24')
  await dialog.getByRole('button', { name: '渲染页码', exact: true }).click()
  await expect(dialog.locator('.pdf-page-thumb:not(.pending)')).toHaveCount(24, { timeout: 20_000 })
  const urls = await page.evaluate(() => (window as Window & { __pdfImageUrls?: Set<string> }).__pdfImageUrls!.size)
  expect(urls).toBeLessThan(24)
  await dialog.getByLabel('渲染倍率', { exact: true }).fill('1.5')
  const last = dialog.getByRole('button', { name: '选择第 24 页' })
  await last.scrollIntoViewIfNeeded()
  await expect(last.locator('img')).toHaveAttribute('src', /^blob:/)
  await expectImageHasVisibleInk(last.locator('img'))
  await last.click()
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: '整页加入', exact: true }).click()
  const items = dialog.locator('.document-preview-item')
  await expect(items).toHaveCount(24, { timeout: 20_000 })
  for (const index of [0, 11, 23]) {
    await expect(items.nth(index)).toContainText('第 ' + (index + 1) + ' 页')
    const image = items.nth(index).locator('img').first()
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(256)
  }
})

test('can add each PDF source current full page into the active multi-image material', async ({ page }) => {
  await mockApp(page)
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'materials')
  })
  await page.goto('/')

  // 中文注释：IA 减法后文档导入从素材库工具栏的导入任务 Sheet 进入。
  await page.locator('[data-import-tasks-trigger]').click()
  await page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ }).click()

  const dialog = page.getByRole('dialog', { name: /文档导入拆分/ })
  await expect(dialog).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: /选择文档/ }).first().click()
  await (await chooser).setFiles([
    { name: 'slice-a.pdf', mimeType: 'application/pdf', buffer: tinyPdfBuffer('Slice A', 1, 600) },
    { name: 'slice-b.pdf', mimeType: 'application/pdf', buffer: tinyPdfBuffer('Slice B', 1, 600) },
  ])

  await expect(dialog.getByText(/2 个来源/)).toBeVisible({ timeout: 20_000 })
  const sourcePanes = dialog.locator('.pdf-source-pane')
  await expect(sourcePanes).toHaveCount(2)
  await expect(sourcePanes.locator('.pdf-source-pane-actions')).toHaveCount(2)

  const firstSourceSlice = sourcePanes.nth(0).getByRole('button', { name: /加入 slice-a\.pdf 第 1 页到当前素材/ })
  const secondSourceSlice = sourcePanes.nth(1).getByRole('button', { name: /加入 slice-b\.pdf 第 1 页到当前素材/ })
  await expect(firstSourceSlice).toBeEnabled()
  await expect(secondSourceSlice).toBeEnabled()
  await firstSourceSlice.click()
  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  await expect(dialog.locator('.document-preview-item')).toContainText('slice-a')
  await expect(dialog.locator('.document-preview-item')).not.toContainText('slice-b')
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('1/2000 张')

  await sourcePanes.nth(1).getByRole('button', { name: '选择第 1 页' }).click()
  await expect(sourcePanes.nth(1)).toHaveClass(/active/)
  await secondSourceSlice.click()
  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  await expect(dialog.locator('.document-gallery-editor-item')).toHaveCount(2)
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('2/2000 张')
  await expect(dialog.getByText('待保存 1 条')).toBeVisible()
  await dialog.getByRole('button', { name: '直接保存', exact: true }).click()
  await expect(page.getByText('已从文档直接保存 1 条素材')).toBeVisible()
})

test('PDF starts at fit width and remembers manual zoom across document reloads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let dialog = await openPdfImport(page, [{ name: 'fit-first.pdf', buffer: tinyPdfBuffer('First view') }])
  await expect(dialog.locator('.pdf-zoom-controls > span')).toHaveText('100%')
  const shell = dialog.locator('.pdf-crop-zoom-shell').first()
  // 中文注释：测实际画布宽度，防止状态写成适宽但手机仍显示邮票大小的页面。
  await expect.poll(() => shell.evaluate((element) => element.getBoundingClientRect().width / element.parentElement!.clientWidth)).toBeGreaterThan(0.85)
  await dialog.getByRole('button', { name: '50%', exact: true }).click()
  await expect(dialog.locator('.pdf-zoom-controls > span')).toHaveText('50%')
  dialog = await openPdfImport(page, [{ name: 'fit-next.pdf', buffer: tinyPdfBuffer('Next view') }])
  await expect(dialog.locator('.pdf-zoom-controls > span')).toHaveText('50%')
  await expect(dialog.locator('.pdf-crop-zoom-shell').first()).toHaveAttribute('style', /width: 50%/)
  // 适宽入口在预设前，窄屏无需横滚到末尾；关闭后重新打开也保留用户选择。
  await dialog.getByRole('button', { name: '适宽', exact: true }).click()
  await expect(dialog.locator('.pdf-zoom-controls > span')).toHaveText('100%')
  const fit = dialog.getByRole('button', { name: '适宽', exact: true })
  await expect.poll(() => fit.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const controls = element.closest('.pdf-zoom-controls')!.getBoundingClientRect()
    return rect.left >= controls.left - 1 && rect.right <= controls.right + 1
  })).toBe(true)
})


test('document import keeps long sources readable and scaled tools reachable', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockApp(page)
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/')
  await page.locator('[data-import-tasks-trigger]').click()
  await page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ }).click()
  const dialog = page.getByRole('dialog', { name: /文档导入拆分/ })
  const header = dialog.locator('.document-import-header')
  await expect.poll(() => header.evaluate(element => element.getBoundingClientRect().height)).toBe(99)
  const name = `资料来源_${'LongName_'.repeat(18)}.pdf`
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: /选择文档/ }).first().click()
  await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer: tinyPdfBuffer('Readable source') })
  await expect(header.locator('strong')).toHaveText(name)
  const source = dialog.getByRole('region', { name: '导入来源信息', exact: true })
  for (const [width, theme] of [[320, 'light'], [390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(theme => { document.documentElement.style.fontSize = '32px'; document.documentElement.dataset.theme = theme }, theme)
    await expect(page.locator('html')).toHaveCSS('font-size', '32px')
    await expect.poll(() => source.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
    const closeBefore = await header.getByRole('button', { name: '关闭', exact: true }).boundingBox()
    await source.focus()
    await source.press('End')
    await expect.poll(() => source.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    expect(await header.getByRole('button', { name: '关闭', exact: true }).boundingBox()).toEqual(closeBefore)
    await source.press('Home')
    const seed = dialog.locator('.document-preview-seed-row')
    await expect.poll(() => seed.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    // 消除溢出时仍保留随字号缩放的完整触控目标。
    expect(await seed.locator('.native-icon-action').evaluate(button => {
      const bounds = button.getBoundingClientRect()
      const touchHeight = parseFloat(getComputedStyle(document.documentElement).fontSize) * 2.75
      return bounds.width >= touchHeight && bounds.height >= touchHeight
    })).toBe(true)
    const zoom = dialog.locator('.pdf-range-row .pdf-zoom-controls')
    await zoom.scrollIntoViewIfNeeded()
    expect(await zoom.locator('button').evaluateAll(buttons => buttons.filter(button => button.scrollWidth > button.clientWidth + 1).map(button => button.textContent))).toEqual([])
    await dialog.getByRole('button', { name: '50%', exact: true }).click()
    await expect(zoom.locator(':scope > span')).toHaveText('50%')
    await page.screenshot({ path: testInfo.outputPath(`document-import-${width}-${theme}-200.png`) })
    await dialog.locator('.document-import-footer').getByRole('button', { name: '取消', exact: true }).click({ trial: true })
  }
})
