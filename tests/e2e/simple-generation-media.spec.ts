import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const dialogFor = (page: Page) => page.getByRole('dialog', { name: '选择生成范围', exact: true })
const settingsFor = (page: Page) => page.getByRole('region', { name: '生成设置', exact: true })
const resultsFor = (page: Page) => page.getByTestId('generation-results')
const expectCount = (panel: Locator, count: number) => expect(panel.getByText(`暂存 ${count} 条素材`, { exact: true })).toBeVisible()

async function openNavigation(page: Page, module: 'generator' | 'materials' = 'generator') {
  const mobileNavigation = page.locator(`.mobile-nav [data-mobile-tab-value="${module}"]`)
  const navigation = mobileNavigation.or(page.locator(`[data-workspace-module="${module}"]`)).filter({ visible: true }).first()
  await navigation.click()
}

async function selectSimple(page: Page) {
  await dialogFor(page).getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = dialogFor(page).getByRole('region', { name: '简单生成', exact: true })
  await expect(panel).toBeVisible()
  return panel
}

async function openSimple(page: Page) {
  const persistentRequests: string[] = []
  page.on('request', (request) => {
    const command = new URL(request.url()).pathname
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events|record_display_observation|(?:save|record)_random_\w+)$/.test(command)) persistentRequests.push(command)
  })
  await openCategories(page)
  await page.route('**/api/pick_background_asset', (route) => route.fulfill({ json: null }))
  await page.route('**/api/get_background_asset', (route) => route.fulfill({ json: null }))
  await openNavigation(page)
  return { panel: await selectSimple(page), persistentRequests }
}

async function applyTemporary(page: Page) {
  await dialogFor(page).getByRole('button', { name: '使用临时素材', exact: true }).click()
  await expect(dialogFor(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('临时素材')
}

async function generate(page: Page, count: number) {
  await settingsFor(page).getByRole('spinbutton', { name: '生成数量', exact: true }).fill(String(count))
  await page.getByTestId('generation-submit').click()
  await expect(resultsFor(page)).toContainText(`${count} 条`)
}

test('temporary results copy the exact text from the main generator', async ({ page, context, browserName }) => {
  // WebKit 未提供这些测试权限；Chromium 直接读回系统剪贴板，避免仅检查成功提示。
  test.skip(browserName !== 'chromium', 'Clipboard permissions are supported by this test only in Chromium')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { panel, persistentRequests } = await openSimple(page)
  const value = 'clipboard-exact-value 中文'
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(value)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await applyTemporary(page)
  await settingsFor(page).getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await generate(page, 1)
  await resultsFor(page).getByRole('button', { name: '复制', exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(value)
  expect(persistentRequests).toEqual([])
})

test('image deduplication preserves different pixels with identical file metadata', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  // 默认保留重复素材；显式开启去重，验证内容身份而非绕过判断。
  await panel.getByRole('checkbox', { name: '自动去重', exact: true }).check()
  const picker = panel.getByLabel('选择图片', { exact: true })
  const buffers = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext('2d')!
    const result: number[][] = []
    for (const color of ['red', 'blue']) {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), 'image/png'))
      result.push(Array.from(new Uint8Array(await blob.arrayBuffer())))
    }
    // PNG 允许文件尾部填充，使文件大小也相同；图像内容仍分别为红、蓝。
    const length = Math.max(...result.map((entry) => entry.length))
    return result.map((entry) => entry.concat(Array<number>(length - entry.length).fill(0)))
  })
  expect(buffers[0]).not.toEqual(buffers[1])
  for (const [index, bytes] of buffers.entries()) {
    await picker.evaluate((element, imageBytes) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(imageBytes)], 'same-name.png', { type: 'image/png', lastModified: 123 }))
      ;(element as HTMLInputElement).files = transfer.files
      element.dispatchEvent(new Event('change', { bubbles: true }))
    }, bytes)
    await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
    await expectCount(panel, index + 1)
  }
  expect(persistentRequests).toEqual([])
})

test('local multi-image selections render in the main grid and release shared URLs when cleared', async ({ page }) => {
  await page.addInitScript(() => {
    const created: string[] = []
    const revoked: string[] = []
    const create = URL.createObjectURL.bind(URL)
    const revoke = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = (blob) => {
      const url = create(blob)
      created.push(url)
      return url
    }
    URL.revokeObjectURL = (url) => { revoked.push(url); revoke(url) }
    Object.assign(window, { temporaryMediaAudit: { created, revoked } })
  })
  const { panel, persistentRequests } = await openSimple(page)
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
  await panel.getByLabel('选择图片', { exact: true }).setInputFiles(Array.from({ length: 2 }, (_, index) => ({ name: `pixel-${index}.png`, mimeType: 'image/png', buffer })))
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expectCount(panel, 1)
  await applyTemporary(page)
  await settingsFor(page).getByRole('checkbox', { name: '允许重复', exact: true }).check()
  // 超过主结果默认首批数量，继续复用主模块的分页和虚拟化。
  await generate(page, 50)
  const results = resultsFor(page)
  await expect(results.locator('.media-result-grid')).toBeVisible()
  const preview = results.getByRole('img', { name: 'pixel-0.png', exact: true }).first()
  await preview.scrollIntoViewIfNeeded()
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => preview.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true)
  const assetIds = await results.locator('[data-result-asset]').evaluateAll((elements) => elements.map((element) => Number(element.getAttribute('data-result-asset'))))
  expect(assetIds.length).toBeGreaterThan(0)
  expect(assetIds.every((id) => id < 0)).toBe(true)
  // 从真实生成结果进入图片预览，再从结果全屏进入；关闭图片只退一层。
  await preview.click()
  const viewer = page.getByRole('dialog', { name: '图片预览', exact: true })
  const image = viewer.getByRole('region', { name: '图片预览内容', exact: true }).getByRole('img')
  await expect(image).toHaveAttribute('alt', 'pixel-0.png')
  await viewer.getByRole('button', { name: '下一张', exact: true }).click()
  await expect(image).toHaveAttribute('alt', 'pixel-1.png')
  await viewer.getByRole('group', { name: '图片缩略图', exact: true }).getByRole('button', { name: '查看第 1 张图片', exact: true }).click()
  await expect(image).toHaveAttribute('alt', 'pixel-0.png')
  await viewer.getByRole('button', { name: '关闭图片预览', exact: true }).click()
  await expect(viewer).toHaveCount(0)
  await results.getByTestId('generation-fullscreen').click()
  const fullscreen = page.getByRole('dialog', { name: '结果预览', exact: true })
  await fullscreen.getByRole('img', { name: 'pixel-0.png', exact: true }).first().click()
  await expect(viewer).toBeVisible()
  await viewer.getByRole('button', { name: '关闭图片预览', exact: true }).click()
  await expect(fullscreen).toBeVisible()
  await fullscreen.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
  await expect(fullscreen).toHaveCount(0)
  await expect(preview).toBeVisible()
  await settingsFor(page).getByRole('button', { name: '清空临时素材', exact: true }).click()
  await expect(results.getByRole('img')).toHaveCount(0)
  const counts = await page.evaluate(() => {
    const audit = (window as unknown as { temporaryMediaAudit: { created: string[]; revoked: string[] } }).temporaryMediaAudit
    return { created: audit.created.length, revoked: audit.revoked.length }
  })
  expect(counts.created).toBe(2)
  expect(counts.revoked).toBe(counts.created)
  expect(persistentRequests).toEqual([])
})

test('rapid input, repeated additions and clearing during composition leave no pending draft', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  const input = panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })
  for (let index = 0; index < 3; index += 1) {
    await input.fill(`快速素材${index}`)
    await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
    await expectCount(panel, index + 1)
    await expect(input).toHaveValue('')
  }
  await input.fill('待清空缓冲草稿')
  await panel.getByRole('button', { name: '清空全部', exact: true }).click()
  await expectCount(panel, 0)
  await expect(input).toHaveValue('')
  // 等待超过输入缓冲提交期，确认过时的定时提交不会重新填回草稿。
  await page.waitForTimeout(250)
  await expect(input).toHaveValue('')
  await input.focus()
  await input.dispatchEvent('compositionstart')
  await input.fill('未完成组合草稿')
  await panel.getByRole('button', { name: '清空全部', exact: true }).click()
  await expect(input).toHaveValue('')
  await page.waitForTimeout(250)
  await expect(input).toHaveValue('')
  expect(persistentRequests).toEqual([])
})

test('image deduplication recognizes identical bytes under different file names', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  await panel.getByRole('checkbox', { name: '自动去重', exact: true }).check()
  const picker = panel.getByLabel('选择图片', { exact: true })
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
  for (const name of ['original.png', 'renamed.png']) {
    await picker.setInputFiles({ name, mimeType: 'image/png', buffer })
    await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
    await expectCount(panel, 1)
  }
  await expect(panel.getByRole('status')).toContainText('跳过 1 条重复素材')
  expect(persistentRequests).toEqual([])
})

test('closing during a pending image digest cannot refill a reopened temporary session', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  await panel.getByRole('checkbox', { name: '自动去重', exact: true }).check()
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
  await panel.getByLabel('选择图片', { exact: true }).setInputFiles({ name: 'pending-image.png', mimeType: 'image/png', buffer })
  // 仅在页面就绪后拦截当前图片长度的摘要；其他应用摘要继续使用真实实现。
  await page.evaluate((imageLength) => {
    const original = crypto.subtle.digest.bind(crypto.subtle)
    const audit = { intercepted: 0, finished: false, release: () => undefined as void }
    crypto.subtle.digest = (algorithm, bytes) => {
      if (bytes.byteLength !== imageLength) return original(algorithm, bytes)
      audit.intercepted += 1
      return new Promise<ArrayBuffer>((resolve, reject) => {
        audit.release = () => {
          crypto.subtle.digest = original
          void original(algorithm, bytes).then((digest) => { audit.finished = true; resolve(digest) }, reject)
        }
      })
    }
    Object.assign(window, { temporaryDigestAudit: audit })
  }, buffer.length)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { temporaryDigestAudit: { intercepted: number } }).temporaryDigestAudit.intercepted)).toBe(1)
  await expect(page.locator('.simple-generation-panel')).toHaveAttribute('aria-busy', 'true')
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const mobileNavigation = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  const navigation = await mobileNavigation.isVisible() ? mobileNavigation : page.locator('[data-workspace-module="generator"]')
  await navigation.click()
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const reopened = dialog.getByRole('region', { name: '简单生成', exact: true })
  await expectCount(reopened, 0)
  await page.evaluate(() => (window as unknown as { temporaryDigestAudit: { release: () => void } }).temporaryDigestAudit.release())
  await expect.poll(() => page.evaluate(() => (window as unknown as { temporaryDigestAudit: { finished: boolean } }).temporaryDigestAudit.finished)).toBe(true)
  await expectCount(reopened, 0)
  await reopened.getByRole('radio', { name: '复杂素材', exact: true }).click()
  await expect(reopened.getByText('pending-image.png', { exact: true })).toHaveCount(0)
  await expect(reopened.getByRole('textbox', { name: '临时复杂素材内容', exact: true })).toHaveValue('')
  await expect(resultsFor(page).getByRole('img')).toHaveCount(0)
  expect(persistentRequests).toEqual([])
})

test('leaving the generator and reloading discard applied local images and generated results', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
  await panel.getByLabel('选择图片', { exact: true }).setInputFiles({ name: 'discard-on-leave.png', mimeType: 'image/png', buffer })
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expectCount(panel, 1)
  await applyTemporary(page)
  await generate(page, 1)
  await expect(resultsFor(page).getByRole('img', { name: 'discard-on-leave.png', exact: true })).toBeVisible()
  await openNavigation(page, 'materials')
  await openNavigation(page)
  const returned = await selectSimple(page)
  await expectCount(returned, 0)
  await dialogFor(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(resultsFor(page).getByRole('img')).toHaveCount(0)
  await expect(resultsFor(page)).not.toContainText('discard-on-leave.png')
  await page.getByRole('button', { name: '选择生成范围', exact: true }).click()
  const editing = await selectSimple(page)
  await editing.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('discard-on-reload')
  await editing.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await applyTemporary(page)
  await generate(page, 1)
  await expect(resultsFor(page)).toContainText('discard-on-reload')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('.material-category-outline')).toBeVisible()
  await openNavigation(page)
  const reloaded = await selectSimple(page)
  await expectCount(reloaded, 0)
  await dialogFor(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(resultsFor(page)).not.toContainText('discard-on-reload')
  await expect(resultsFor(page).getByRole('img')).toHaveCount(0)
  expect(persistentRequests).toEqual([])
})

test('mixed clipboard text replaces the selection while images survive composing and editing', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'This test writes mixed image and text clipboard items using Chromium permissions')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { panel, persistentRequests } = await openSimple(page)
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  const input = panel.getByRole('textbox', { name: '临时复杂素材内容', exact: true })
  await input.fill('前文待替换后文')
  const writeMixedClipboard = async (text: string) => page.evaluate(async (value) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const image = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), 'image/png'))
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([value], { type: 'text/plain' }),
      'image/png': image,
    })])
  }, text)
  await writeMixedClipboard('混合粘贴文字')
  const pasteShortcut = process.platform === 'darwin' ? 'Meta+V' : 'Control+V'
  await input.focus()
  await input.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(2, 5))
  await page.keyboard.press(pasteShortcut)
  await expect(input).toHaveValue('前文混合粘贴文字后文')
  await expect(panel.getByRole('button', { name: '移除图片 1', exact: true })).toBeVisible()
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expectCount(panel, 1)
  await panel.getByRole('button', { name: '编辑临时素材 1', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '编辑临时素材', exact: true })
  const editorInput = editor.getByRole('textbox', { name: '素材内容', exact: true })
  await expect(editorInput).toHaveValue('前文混合粘贴文字后文')
  await writeMixedClipboard('编辑替换文字')
  await editorInput.focus()
  await editorInput.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(2, 8))
  await page.keyboard.press(pasteShortcut)
  await expect(editorInput).toHaveValue('前文编辑替换文字后文')
  await expect(editor.getByRole('button', { name: '移除图片 2', exact: true })).toBeVisible()
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expectCount(panel, 1)
  await applyTemporary(page)
  await generate(page, 1)
  const result = resultsFor(page)
  await expect(result).toContainText('前文编辑替换文字后文')
  await expect(result.locator('[data-result-asset]')).toHaveCount(2)
  const preview = result.getByRole('img').first()
  await expect(preview).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => preview.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true)
  expect(persistentRequests).toEqual([])
})

test('repeated temporary image sessions release superseded URLs and preserve the current URL on errors', async ({ page }) => {
  await page.addInitScript(() => {
    const active = new Set<string>()
    const created: string[] = []
    const revoked: string[] = []
    const create = URL.createObjectURL.bind(URL)
    const revoke = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = (value) => {
      const url = create(value)
      // 仅跟踪本用例的真实 File，其他模块或媒体运行时的 URL 不参与断言。
      if (value instanceof File && value.name.startsWith('session-url-lifecycle-')) {
        active.add(url)
        created.push(url)
      }
      return url
    }
    URL.revokeObjectURL = (url) => {
      if (active.delete(url)) revoked.push(url)
      revoke(url)
    }
    Object.assign(window, { sessionImageUrlAudit: { active, created, revoked } })
  })
  const audit = () => page.evaluate(() => {
    const state = (window as unknown as { sessionImageUrlAudit: { active: Set<string>; created: string[]; revoked: string[] } }).sessionImageUrlAudit
    return { active: Array.from(state.active), created: state.created.length, revoked: state.revoked.length }
  })
  const { panel: initialPanel, persistentRequests } = await openSimple(page)
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
  for (let session = 0; session < 3; session += 1) {
    if (session > 0) await openNavigation(page)
    const panel = session === 0 ? initialPanel : await selectSimple(page)
    await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
    const name = `session-url-lifecycle-${session}.png`
    await panel.getByLabel('选择图片', { exact: true }).setInputFiles({ name, mimeType: 'image/png', buffer })
    await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
    await expectCount(panel, 1)
    await applyTemporary(page)
    await settingsFor(page).getByRole('checkbox', { name: '允许重复', exact: true }).uncheck()
    const preview = resultsFor(page).getByRole('img', { name, exact: true })
    let previousUrl = ''
    for (let generation = 0; generation < 4; generation += 1) {
      await generate(page, 1)
      // 结果数量相同仍须等待新 URL，避免误把上一次结果当作本次生成成功。
      await expect.poll(async () => {
        const url = await preview.getAttribute('src')
        return url && url !== previousUrl ? url : null
      }).toMatch(/^blob:/)
      previousUrl = (await preview.getAttribute('src'))!
      await expect.poll(() => preview.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true)
      const created = session * 4 + generation + 1
      await expect.poll(audit).toEqual({ active: [previousUrl], created, revoked: created - 1 })
    }
    await settingsFor(page).getByRole('spinbutton', { name: '生成数量', exact: true }).fill('2')
    await page.getByTestId('generation-submit').click()
    await expect(resultsFor(page).getByRole('alert')).toContainText('最多生成 1 条')
    const created = (session + 1) * 4
    await expect.poll(audit).toEqual({ active: [previousUrl], created, revoked: created - 1 })
    if (session === 1) await openNavigation(page, 'materials')
    else await settingsFor(page).getByRole('button', { name: '清空临时素材', exact: true }).click()
    await expect.poll(audit).toEqual({ active: [], created, revoked: created })
  }
  expect(persistentRequests).toEqual([])
})