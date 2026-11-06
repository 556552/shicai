import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const sourceDialog = (page: Page) => page.getByRole('dialog', { name: '选择生成范围', exact: true, includeHidden: true })
const editorDialog = (page: Page) => page.getByRole('dialog', { name: '编辑临时素材', exact: true })
const temporaryPanel = (page: Page) => sourceDialog(page).getByRole('region', { name: '简单生成', exact: true, includeHidden: true })
// 内层编辑弹窗会正确隐藏背景的无障碍树；只读检查原列表时显式包含隐藏区域。
const rowsFor = (panel: Locator) => panel.getByRole('region', { name: '临时素材', exact: true, includeHidden: true }).locator('ol > li')

async function selectSimple(page: Page) {
  await sourceDialog(page).getByRole('radiogroup', { name: '生成范围类型', exact: true }).getByRole('radio', { name: '简单生成', exact: true }).click()
  await expect(temporaryPanel(page)).toBeVisible()
  return temporaryPanel(page)
}

async function openSimple(page: Page) {
  const persistentRequests: string[] = []
  page.on('request', (request) => {
    const command = new URL(request.url()).pathname
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events|(?:save|record)_random_\w+)$/.test(command)) persistentRequests.push(command)
  })
  await openCategories(page)
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  return { panel: await selectSimple(page), persistentRequests }
}

async function addLines(panel: Locator, text: string) {
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(text)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
}

async function edit(page: Page, index: number) {
  await temporaryPanel(page).getByRole('button', { name: `编辑临时素材 ${index}`, exact: true }).click()
  await expect(editorDialog(page)).toBeVisible()
  return editorDialog(page)
}

async function saveEdit(page: Page) {
  await editorDialog(page).getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(editorDialog(page)).toHaveCount(0)
}

async function applyAndGenerate(page: Page, count: number) {
  await sourceDialog(page).getByRole('button', { name: '使用临时素材', exact: true }).click()
  await expect(sourceDialog(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText(`临时素材 · ${count} 条`)
  const settings = page.getByRole('region', { name: '生成设置', exact: true })
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill(String(count))
  await settings.getByRole('checkbox', { name: '允许重复', exact: true }).uncheck()
  await settings.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await page.getByTestId('generation-submit').click()
}

async function reopen(page: Page) {
  await page.getByRole('button', { name: '选择生成范围', exact: true }).click()
  return selectSimple(page)
}

async function copyText(page: Page) {
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
    configurable: true,
    value: async (value: string) => { (window as unknown as Record<string, unknown>).__temporaryEditedText = value },
  }))
  await page.getByTestId('generation-results').getByRole('button', { name: '复制', exact: true }).click()
  const feedback = page.getByRole('dialog', { name: '已复制', exact: true })
  await expect(feedback).toBeVisible()
  const text = await page.evaluate(() => String((window as unknown as Record<string, unknown>).__temporaryEditedText ?? ''))
  await feedback.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(feedback).toHaveCount(0)
  return text
}

test('editing a temporary number replaces its value while inner and outer cancel preserve the committed pool', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await addLines(panel, '111')
  let editor = await edit(page, 1)
  await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('未保存的修改')
  await editor.getByRole('button', { name: '取消', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect(rowsFor(panel)).toHaveCount(1)
  await expect(rowsFor(panel).first()).toContainText('111')
  await expect(rowsFor(panel).first()).not.toContainText('未保存的修改')

  editor = await edit(page, 1)
  await editor.getByRole('textbox', { name: '素材标题', exact: true }).fill('修改后的标题')
  await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('777')
  await saveEdit(page)
  await expect(rowsFor(panel)).toHaveCount(1)
  await expect(rowsFor(panel).first()).toContainText('修改后的标题')
  await expect(rowsFor(panel).first()).toContainText('777')
  await applyAndGenerate(page, 1)
  await expect(page.getByTestId('generation-results')).toContainText('777')
  await expect(page.getByTestId('generation-results')).not.toContainText('111')
  const committed = await copyText(page)
  expect(committed).toContain('777')

  await reopen(page)
  editor = await edit(page, 1)
  await expect(editor.getByRole('textbox', { name: '素材标题', exact: true })).toHaveValue('修改后的标题')
  await expect(editor.getByRole('textbox', { name: '素材内容', exact: true })).toHaveValue('777')
  await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('999')
  await saveEdit(page)
  await expect(rowsFor(panel)).toHaveCount(1)
  await sourceDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(sourceDialog(page)).toHaveCount(0)
  await page.getByTestId('generation-submit').click()
  await expect(page.getByTestId('generation-results')).toContainText('777')
  expect(await copyText(page)).toBe(committed)
  expect(persistentRequests).toEqual([])
})

test('temporary edits reject duplicates when requested and reject empty text without losing existing candidates', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await addLines(panel, '111\n222')
  await panel.getByRole('checkbox', { name: '自动去重', exact: true }).check()
  const editor = await edit(page, 1)
  await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('222')
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText(/重复/)
  await expect(rowsFor(panel)).toHaveCount(2)
  await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('   ')
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText(/文本|内容|图片|输入/)
  await expect(rowsFor(panel).first()).toContainText('111')
  await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('333')
  await saveEdit(page)
  await expect(rowsFor(panel)).toHaveCount(2)
  await expect(rowsFor(panel).nth(0)).toContainText('333')
  await expect(rowsFor(panel).nth(1)).toContainText('222')
  expect(persistentRequests).toEqual([])
})

test('editing a candidate beyond the first rendered batch preserves all 100 positions and candidate count', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await addLines(panel, Array.from({ length: 100 }, (_, index) => String(index + 1)).join('\n'))
  await expect(panel.getByText('暂存 100 条素材', { exact: true })).toBeVisible()
  await expect(rowsFor(panel)).toHaveCount(80)
  await panel.getByRole('button', { name: '显示更多素材', exact: true }).click()
  await expect(rowsFor(panel)).toHaveCount(100)
  const editor = await edit(page, 85)
  await expect(editor.getByRole('textbox', { name: '素材内容', exact: true })).toHaveValue('85')
  await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('8085')
  await saveEdit(page)
  await expect(rowsFor(panel)).toHaveCount(100)
  await expect(rowsFor(panel).nth(83)).toContainText('84. 84')
  await expect(rowsFor(panel).nth(84)).toContainText('85. 8085')
  await expect(rowsFor(panel).nth(85)).toContainText('86. 86')
  await expect(panel.getByText('暂存 100 条素材', { exact: true })).toBeVisible()
  await applyAndGenerate(page, 100)
  const values = (await copyText(page)).split('\n')
  expect(values).toHaveLength(100)
  expect(values).toContain('8085')
  expect(values).not.toContain('85')
  expect(new Set(values).size).toBe(100)
  expect(persistentRequests).toEqual([])
})

test('the 320px editor adds and removes local images while preserving multiline content as one candidate', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 850 })
  const { panel, persistentRequests } = await openSimple(page)
  await addLines(panel, '原始素材')
  let editor = await edit(page, 1)
  await editor.getByRole('textbox', { name: '素材标题', exact: true }).fill('图文编辑标题')
  await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('编辑后第一行\n编辑后第二行')
  await editor.getByLabel('选择图片', { exact: true }).setInputFiles({
    name: 'edited-local-pixel.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'),
  })
  await expect(editor.getByRole('button', { name: '移除图片 1', exact: true })).toBeVisible()
  expect(await editor.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  await expect(editor.getByRole('button', { name: '保存修改', exact: true })).toBeInViewport()
  await editor.screenshot({ path: testInfo.outputPath('temporary-edit-320.png') })
  await saveEdit(page)
  await expect(rowsFor(panel)).toHaveCount(1)
  await applyAndGenerate(page, 1)
  const result = page.getByTestId('generation-results')
  await expect(result).toContainText('编辑后第一行')
  await expect(result).toContainText('编辑后第二行')
  const image = result.getByRole('img', { name: 'edited-local-pixel.png', exact: true })
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true)
  await reopen(page)
  editor = await edit(page, 1)
  await editor.getByRole('button', { name: '移除图片 1', exact: true }).click()
  await saveEdit(page)
  await expect(rowsFor(panel)).toHaveCount(1)
  await applyAndGenerate(page, 1)
  await expect(result).toContainText('编辑后第一行')
  await expect(result.getByRole('img', { name: 'edited-local-pixel.png', exact: true })).toHaveCount(0)
  expect(persistentRequests).toEqual([])
})

test('canceling or closing an image edit during its digest leaves the original candidate intact and permits another save', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await addLines(panel, '原素材保持不变')
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
  for (const closeAction of ['取消', '关闭']) {
    const editor = await edit(page, 1)
    await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill(`异步${closeAction}不应写入`)
    await editor.getByLabel('选择图片', { exact: true }).setInputFiles({ name: 'pending-edit.png', mimeType: 'image/png', buffer })
    // 只延迟当前图片的摘要；关闭后再释放，验证旧编辑请求不能回写已恢复的素材池。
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
      Object.assign(window, { temporaryEditDigestAudit: audit })
    }, buffer.length)
    await editor.getByRole('button', { name: '保存修改', exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { temporaryEditDigestAudit: { intercepted: number } }).temporaryEditDigestAudit.intercepted)).toBe(1)
    await expect(editor.locator('.simple-generation-edit-form')).toHaveAttribute('aria-busy', 'true')
    await editor.getByRole('button', { name: closeAction, exact: true }).click()
    await expect(editor).toHaveCount(0)
    await page.evaluate(() => (window as unknown as { temporaryEditDigestAudit: { release: () => void } }).temporaryEditDigestAudit.release())
    await expect.poll(() => page.evaluate(() => (window as unknown as { temporaryEditDigestAudit: { finished: boolean } }).temporaryEditDigestAudit.finished)).toBe(true)
    await expect(rowsFor(panel)).toHaveCount(1)
    await expect(rowsFor(panel).first()).toContainText('原素材保持不变')
    await expect(rowsFor(panel).first()).not.toContainText(`异步${closeAction}不应写入`)
    await expect(rowsFor(panel).first()).not.toContainText('pending-edit.png')
  }
  const reopened = await edit(page, 1)
  await expect(reopened.getByRole('textbox', { name: '素材内容', exact: true })).toHaveValue('原素材保持不变')
  await expect(reopened.getByRole('button', { name: '移除图片 1', exact: true })).toHaveCount(0)
  await reopened.getByRole('textbox', { name: '素材内容', exact: true }).fill('重新编辑成功')
  await saveEdit(page)
  await expect(rowsFor(panel)).toHaveCount(1)
  await expect(rowsFor(panel).first()).toContainText('重新编辑成功')
  expect(persistentRequests).toEqual([])
})