import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

async function openSimple(page: Page) {
  await openCategories(page)
  const mobileNavigation = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  const navigation = await mobileNavigation.isVisible() ? mobileNavigation : page.locator('[data-workspace-module="generator"]')
  await navigation.click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = dialog.getByRole('region', { name: '简单生成', exact: true })
  await expect(panel).toBeVisible()
  return panel
}

const resultsFor = (panel: Locator) => panel.getByRole('region', { name: '简单生成结果', exact: true })
const expectCount = (panel: Locator, count: number) => expect(panel.getByText(`暂存 ${count} 条素材`, { exact: true })).toBeVisible()

test('temporary results copy the exact text while the dialog isolates the background', async ({ page, context, browserName }) => {
  // WebKit 未提供这些测试权限；Chromium 直接读回系统剪贴板，避免仅检查成功提示。
  test.skip(browserName !== 'chromium', 'Clipboard permissions are supported by this test only in Chromium')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const panel = await openSimple(page)
  const value = 'clipboard-exact-value 中文'
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(value)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await panel.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  expect(await page.locator('#root').getAttribute('inert')).not.toBeNull()
  await panel.getByRole('button', { name: '复制结果', exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(value)
})

test('image deduplication preserves different pixels with identical file metadata', async ({ page }) => {
  const panel = await openSimple(page)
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
})

test('repeated multi-image results share a total preview budget and release their object URLs', async ({ page }) => {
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
  const panel = await openSimple(page)
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
  await panel.getByLabel('选择图片', { exact: true }).setInputFiles(Array.from({ length: 100 }, (_, index) => ({ name: `pixel-${index}.png`, mimeType: 'image/png', buffer })))
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expectCount(panel, 1)
  await panel.getByRole('checkbox', { name: '允许重复', exact: true }).check()
  await panel.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('3')
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  const results = resultsFor(panel)
  await expect(results.getByRole('img')).toHaveCount(80)
  await results.getByRole('button', { name: '显示更多图片结果', exact: true }).click()
  await expect(results.getByRole('img')).toHaveCount(160)
  await panel.getByRole('button', { name: '清空全部', exact: true }).click()
  await expect(results.getByRole('img')).toHaveCount(0)
  const counts = await page.evaluate(() => {
    const audit = (window as unknown as { temporaryMediaAudit: { created: string[]; revoked: string[] } }).temporaryMediaAudit
    return { created: audit.created.length, revoked: audit.revoked.length }
  })
  expect(counts.created).toBeGreaterThanOrEqual(160)
  expect(counts.revoked).toBe(counts.created)
})

test('rapid input, repeated additions and clearing during composition leave no pending draft', async ({ page }) => {
  const panel = await openSimple(page)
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
})

test('image deduplication recognizes identical bytes under different file names', async ({ page }) => {
  const panel = await openSimple(page)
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
})

test('closing during a pending image digest cannot refill a reopened temporary session', async ({ page }) => {
  const panel = await openSimple(page)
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
  await dialog.getByRole('button', { name: '关闭并清空', exact: true }).click()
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
  await expect(resultsFor(reopened).getByRole('img')).toHaveCount(0)
})