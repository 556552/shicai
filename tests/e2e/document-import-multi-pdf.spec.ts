import { expect, test, type Locator, type Page } from '@playwright/test'

const createdAt = '2026-06-27 09:00:00'

// 中文注释：是什么：tinyPdfBuffer 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 tinyPdfBuffer 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function tinyPdfBuffer(label: string, pageCount = 1, pageHeight = 240) {
  const count = Math.max(1, pageCount)
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const pageIds = Array.from({ length: count }, (_, index) => 4 + index * 2)
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map(
      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ...offsets.map((offset) => `${offset.toString().padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    `${xrefOffset}`,
    '%%EOF',
  ].join('\n')
  return Buffer.from(`${content}${xref}\n`, 'latin1')
}

// 中文注释：是什么：appData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function appData() {
  const groups = [
    { id: 1, name: '默认素材库', itemCount: 0 },
    { id: 2, name: '高频考点', itemCount: 0 },
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：mockApp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mockApp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function mockApp(page: Page) {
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

  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/*', (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    // 中文注释：是什么：respond 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 respond 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const respond = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })

    if (command === 'access_status') return respond({ required: false, authenticated: true })
    if (command === 'load_app_data' || command === 'save_app_settings') return respond(data)
    if (command === 'load_material_page') return respond(paged)
    if (command === 'list_import_sessions') return respond([])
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

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('can collect crops from two selected PDFs into one previewable multi-image material', async ({ page }) => {
  await mockApp(page)
  // 中文注释：是什么：addInitScript 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addInitScript 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'imports')
  })
  await page.goto('/')

  const importPage = page.locator('.import-workspace-page')
  await expect(importPage).toBeVisible()
  const importButton = importPage.getByRole('button', { name: /导入文档/ }).first()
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
  await expect(dialog.getByRole('button', { name: /全屏编辑/ })).toBeVisible()
  await dialog.getByRole('button', { name: /全屏编辑/ }).click()
  await expect(dialog.locator('.pdf-fullscreen-dialog')).toBeVisible()
  await expect(dialog.locator('.document-import-preview')).toBeHidden()
  await expect(dialog.locator('.document-import-inspector')).toBeHidden()
  await expect(dialog.locator('.pdf-source-pane')).toHaveCount(2)
  await expect(dialog.locator('.pdf-page-thumb')).toHaveCount(8)
  await page.keyboard.press('Escape')
  await expect(dialog.locator('.pdf-fullscreen-dialog')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /全屏编辑/ })).toBeVisible()

  // 中文注释：是什么：cropActivePageIntoCurrentMaterial 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cropActivePageIntoCurrentMaterial 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function cropActivePageIntoCurrentMaterial(buttonName: string) {
    const frame = dialog.locator('.pdf-source-pane.active .pdf-crop-frame').first()
    await expect(frame).toBeVisible()
    const box = await frame.boundingBox()
    if (!box) throw new Error('PDF crop frame is not visible')
    await frame.dragTo(frame, {
      sourcePosition: { x: box.width * 0.18, y: box.height * 0.22 },
      targetPosition: { x: box.width * 0.82, y: box.height * 0.58 },
      force: true,
    })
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
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('2/1000 张')
  await expect(dialog.locator('.pdf-gallery-session-thumb-wrap')).toHaveCount(2)
  await dialog.getByRole('button', { name: '删除第 1 张图' }).click()
  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  await expect(dialog.locator('.pdf-gallery-session-thumb-wrap')).toHaveCount(1)
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('1/1000 张')
  await dialog.getByRole('button', { name: /预览当前素材/ }).click()
  const imageViewer = page.getByRole('dialog', { name: /图片预览/ })
  await expect(imageViewer).toBeVisible()
  const viewerToolbar = imageViewer.locator('.image-viewer-toolbar')
  const viewerImage = imageViewer.locator('.image-viewer-stage > img')
  await expect(viewerToolbar).toBeVisible()
  await expect(viewerImage).toBeVisible()
  const toolbarBox = await viewerToolbar.boundingBox()
  const imageBox = await viewerImage.boundingBox()
  if (!toolbarBox || !imageBox) throw new Error('Image viewer geometry is not measurable')
  expect(imageBox.y + 1).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height)
  await imageViewer.getByRole('button', { name: /关闭/ }).click()
  await expect(dialog.getByText(/1 块/).first()).toBeVisible()
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('can add each PDF source current full page into the active multi-image material', async ({ page }) => {
  await mockApp(page)
  // 中文注释：是什么：addInitScript 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addInitScript 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'imports')
  })
  await page.goto('/')

  const importPage = page.locator('.import-workspace-page')
  await expect(importPage).toBeVisible()
  await importPage.getByRole('button', { name: /导入文档/ }).first().click()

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
  await sourcePanes.nth(1).getByRole('button', { name: '选择第 1 页' }).click()
  await expect(sourcePanes.nth(1)).toHaveClass(/active/)

  await firstSourceSlice.click()
  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  await expect(dialog.locator('.document-preview-item')).toContainText('slice-a')
  await expect(dialog.locator('.document-preview-item')).not.toContainText('slice-b')
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('1/1000 张')

  await secondSourceSlice.click()
  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  await expect(dialog.locator('.document-gallery-editor-item')).toHaveCount(2)
  await expect(dialog.locator('.pdf-gallery-session.active')).toContainText('2/1000 张')
})
