import { expect, test, type Locator } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function expectActiveCommand(search: Locator, list: Locator, index: number) {
  const selected = list.getByRole('option', { selected: true })
  await expect(selected).toHaveCount(1)
  await expect(list.getByRole('option').nth(index)).toHaveAttribute('aria-selected', 'true')
  const listId = await list.getAttribute('id')
  expect(listId, '搜索框应关联真实命令列表').toBeTruthy()
  await expect(search).toHaveAttribute('aria-controls', listId!)
  const optionId = await selected.getAttribute('id')
  expect(optionId, '当前命令应有可供读屏跟踪的唯一标识').toBeTruthy()
  await expect(search).toHaveAttribute('aria-activedescendant', optionId!)
  await expect.poll(() => search.evaluate((element) => {
    const activeId = element.getAttribute('aria-activedescendant')
    const listId = element.getAttribute('aria-controls')
    const list = listId ? document.getElementById(listId) : null
    const active = activeId ? document.getElementById(activeId) : null
    return Boolean(list && active && list.contains(active) && active.getAttribute('aria-selected') === 'true'
      && Array.from(document.querySelectorAll('[id]')).filter((node) => node.id === activeId).length === 1)
  })).toBe(true)
  await expect(search).toBeFocused()
}

test('Figma command keyboard exposes the active option and preserves IME input and opener focus', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await page.goto('/')
  await expect(page.locator('main.app-ready')).toBeVisible()
  const opener = page.getByRole('button', { name: '命令面板', exact: true })
  await expect(opener).toBeVisible()
  await expect(opener).toBeEnabled()
  await opener.focus()
  await expect(opener).toBeFocused()
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.locator('.command-palette-dialog')
  await expect(dialog).toBeVisible()
  const search = dialog.getByRole('searchbox', { name: '搜索命令', exact: true })
  const list = dialog.getByRole('listbox', { name: '可执行命令', exact: true })
  await expectActiveCommand(search, list, 0)

  // 搜索框始终接收按键，活动命令及读屏引用随方向键和重新筛选同步。
  const count = await list.getByRole('option').count()
  expect(count).toBeGreaterThan(1)
  await search.press('End')
  await expectActiveCommand(search, list, count - 1)
  await search.press('Home')
  await expectActiveCommand(search, list, 0)
  await search.press('ArrowDown')
  await expectActiveCommand(search, list, 1)
  await search.press('ArrowUp')
  await expectActiveCommand(search, list, 0)
  await search.press('End')
  await search.fill('素材')
  await expect(list.getByRole('option').first()).toContainText('全局搜索：素材')
  await expectActiveCommand(search, list, 0)

  // 兼容组合事件和 WebKit 的 229 键码，空搜索与有内容搜索均不得误关闭或清空。
  for (const query of ['', '素材']) {
    await search.fill(query)
    for (const event of [
      { key: 'Enter', code: 'Enter', isComposing: true },
      { key: 'Escape', code: 'Escape', isComposing: true },
      { key: 'Enter', code: 'Enter', keyCode: 229 },
      { key: 'Escape', code: 'Escape', keyCode: 229 },
    ]) {
      await search.dispatchEvent('keydown', { ...event, bubbles: true, cancelable: true })
      await expect(dialog).toBeVisible()
      await expect(search).toHaveValue(query)
      await expect(search).toBeFocused()
    }
    await expectActiveCommand(search, list, 0)
  }
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(dialog).toBeVisible()
  await expectActiveCommand(search, list, 0)
  await expect.poll(() => dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return { width: rect.width, height: rect.height }
  })).toEqual({ width: 680, height: 720 })
  await page.screenshot({ path: testInfo.outputPath('command-desktop.png') })
  await search.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()

})