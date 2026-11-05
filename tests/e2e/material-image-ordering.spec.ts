import { devices, expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPo3vcNAAQXAkDc+JwBAAAAAElFTkSuQmCC'

async function imageDropPoint(target: Locator) {
  // 两行图片有时只同时露出一部分，使用目标卡片仍在可滚动网格内的区域。
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const grid = element.parentElement!.getBoundingClientRect()
    return { x: box.left + box.width / 4, y: (Math.max(box.top, grid.top) + Math.min(box.bottom, grid.bottom)) / 2 }
  })
}

async function pressImageHandle(page: Page, handle: Locator) {
  await handle.scrollIntoViewIfNeeded()
  const sourceBox = (await handle.boundingBox())!
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await expect(handle.locator('xpath=ancestor::figure')).toHaveAttribute('data-dragging', 'true')
}

async function dragImage(page: Page, handle: Locator, target: Locator, accepted: boolean) {
  await target.scrollIntoViewIfNeeded()
  await pressImageHandle(page, handle)
  const drop = await imageDropPoint(target)
  await page.mouse.move(drop.x, drop.y, { steps: 6 })
  if (accepted) await expect(target).toHaveAttribute('data-reorder-edge', /^(top|left)$/)
  else await expect(target).not.toHaveAttribute('data-reorder-edge', /./)
  await page.mouse.up()
}

const savedNames = ['已保存甲.png', '已保存乙.png']

async function openImageEditor(page: Page, context: BrowserContext, names = savedNames) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const date = '2026-11-01 12:00:00'
  const item = { id: 1, groupId: 1, assetCount: names.length, itemType: 'gallery', enabled: true, weight: 1, revision: 1,
    title: '图库素材', value: '图库素材', tags: [], createdAt: date, updatedAt: date, contentHash: 'gallery-order' }
  const assets = names.map((fileName, sortOrder) => ({ id: 11 + sortOrder, itemId: item.id, fileName, sortOrder,
    mimeType: 'image/png', fileSize: Buffer.from(png, 'base64').length, dataUrl: `data:image/png;base64,${png}#${sortOrder}` }))
  await mockFeedbackApp(context, { data: { items: [item] } })
  await page.route('**/api/load_material_page', route => route.fulfill({ json: { items: [item], total: 1, limit: 120, offset: 0, hasMore: false } }))
  await page.route('**/api/get_material_detail', route => route.fulfill({ json: { item, assets } }))
  await page.route('**/api/update_complex_item', route => route.fulfill({ json: { message: '图片顺序已保存' } }))
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const library = page.locator('.material-library-dialog')
  await library.getByRole('button', { name: '更多素材操作', exact: true }).click()
  await library.getByRole('group', { name: '素材操作', exact: true }).getByRole('button', { name: '编辑', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '编辑复杂素材', exact: true })
  const captions = editor.locator('.material-image-grid figcaption > span')
  await expect(captions).toHaveText(names)
  return { editor, captions }
}

test('complex material images drag within each group and retain their order when saved', async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const { editor, captions } = await openImageEditor(page, context)
  const newNames = ['待上传甲.png', '待上传乙.png']
  // 用固定时间戳重复加入同一文件，确保待上传图片与拖动身份共用原有去重规则。
  await editor.locator('input[type=file]').evaluate((element, { names, png }) => {
    const input = element as HTMLInputElement
    const files = new DataTransfer()
    const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
    for (const name of [names[0], names[0], names[1]]) files.items.add(new File([bytes], name, { type: 'image/png', lastModified: 123 }))
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, { names: newNames, png })
  await expect(captions).toHaveText([...savedNames, ...newNames])

  const row = (name: string) => editor.locator('.material-image-tile').filter({ has: page.locator('figcaption > span', { hasText: name }) })
  const handle = (name: string) => editor.getByRole('button', { name: `拖动排序 ${name}`, exact: true })
  await dragImage(page, handle(savedNames[1]), row(newNames[0]), false)
  await expect(captions).toHaveText([...savedNames, ...newNames])
  await dragImage(page, handle(savedNames[1]), row(savedNames[0]), true)
  await dragImage(page, handle(newNames[1]), row(newNames[0]), true)
  const reordered = [savedNames[1], savedNames[0], newNames[1], newNames[0]]
  await expect(captions).toHaveText(reordered)
  await handle(newNames[1]).press('Alt+ArrowDown')
  await expect(captions).toHaveText([savedNames[1], savedNames[0], ...newNames])
  await row(newNames[1]).getByRole('button', { name: '上移图片', exact: true }).click()
  await expect(captions).toHaveText(reordered)

  await editor.getByRole('img', { name: savedNames[1], exact: true }).click()
  const viewer = page.getByRole('dialog', { name: '图片预览', exact: true })
  await expect(viewer.getByRole('region', { name: '图片预览内容', exact: true }).getByRole('img')).toHaveAttribute('alt', savedNames[1])
  await viewer.getByRole('button', { name: '关闭图片预览', exact: true }).click()
  await expect(viewer).toBeHidden()
  const request = page.waitForRequest('**/api/update_complex_item')
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  expect((await request).postDataJSON()).toMatchObject({ keepAssetIds: [12, 11], newImages: [{ fileName: newNames[1] }, { fileName: newNames[0] }] })
  await expect(editor).toBeHidden()
})

test('Escape cancels image dragging before it can close the editor or discard the draft', async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const { editor, captions } = await openImageEditor(page, context)
  const title = editor.getByRole('textbox', { name: '素材标题', exact: true })
  await title.fill('还没有保存的编辑草稿')
  const handle = editor.getByRole('button', { name: `拖动排序 ${savedNames[1]}`, exact: true })
  const target = editor.locator('.material-image-tile').first()
  await pressImageHandle(page, handle)
  try {
    const drop = await imageDropPoint(target)
    await page.mouse.move(drop.x, drop.y)
    await expect(target).toHaveAttribute('data-reorder-edge', /^(top|left)$/)
    await page.keyboard.press('Escape')
    await expect(editor).toBeVisible()
    await expect(editor.locator('[data-dragging=true], [data-reorder-edge]')).toHaveCount(0)
  } finally {
    await page.mouse.up()
  }
  await expect(captions).toHaveText(savedNames)
  await expect(title).toHaveValue('还没有保存的编辑草稿')
  await page.keyboard.press('Escape')
  await expect(editor).toBeHidden()
})

test.describe('touch image sorting', () => {
  test.use({ viewport: devices['Pixel 7'].viewport, isMobile: true, hasTouch: true })

  test('dragging through a gap at the bottom of a tall grid keeps auto-scrolling', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', '真实触摸拖动通过 Chromium CDP 派发')
    const names = Array.from({ length: 8 }, (_, index) => `图片 ${index + 1}.png`)
    const { editor, captions } = await openImageEditor(page, context, names)
    const grid = editor.locator('.material-image-grid')
    const scrollBody = editor.locator('.material-editor-body')
    const { x, y, initialScroll, inGap } = await grid.evaluate((element) => {
      const scroll = element.closest<HTMLElement>('.material-editor-body')!
      const cards = [...element.querySelectorAll('[data-reorder-key]')]
      const firstRowTop = cards[0].getBoundingClientRect().top
      const laterRow = cards.find((card) => card.getBoundingClientRect().top > firstRowTop)!
      const bottom = Math.min(scroll.getBoundingClientRect().bottom, innerHeight)
      // 下一行刚好藏在底边外，触点留在网格里且未命中任何卡片。
      scroll.scrollTop += laterRow.getBoundingClientRect().top - bottom - 1
      const first = cards[0].getBoundingClientRect()
      const x = first.left + first.width / 2
      const y = bottom - 3
      const hit = document.elementFromPoint(x, y)
      return { x, y, initialScroll: scroll.scrollTop, inGap: Boolean(hit && element.contains(hit) && !hit.closest('[data-reorder-key]')) }
    })
    expect(inGap).toBe(true)
    const handle = editor.getByRole('button', { name: `拖动排序 ${names[0]}`, exact: true })
    const source = (await handle.boundingBox())!
    const session = await context.newCDPSession(page)
    try {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: source.x + source.width / 2, y: source.y + source.height / 2 }] })
      await expect(editor.locator('[data-dragging=true]')).toHaveCount(1)
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
      await expect.poll(() => scrollBody.evaluate((element) => element.scrollTop)).toBeGreaterThan(initialScroll + 8)
    } finally {
      await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
      await session.detach()
    }
    await expect(editor.locator('[data-dragging=true]')).toHaveCount(0)
    await expect(captions).toHaveText(names)
  })
})