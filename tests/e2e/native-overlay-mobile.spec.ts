import { expect, test, type Locator } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function expectReachableBounds(overlay: Locator) {
  await expect.poll(() => overlay.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const viewport = window.visualViewport
    const left = viewport?.offsetLeft ?? 0
    const top = viewport?.offsetTop ?? 0
    return rect.left >= left - 1 && rect.top >= top - 1
      && rect.right <= left + (viewport?.width ?? innerWidth) + 1
      && rect.bottom <= top + (viewport?.height ?? innerHeight) + 1
  })).toBe(true)
}

test('mobile row menus escape clipped lists and keep final actions reachable', async ({ context, page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await mockFeedbackApp(context)
  await page.goto('/')
  await page.locator('.mobile-nav').getByRole('button', { name: '素材', exact: true }).click()
  await page.locator('[data-material-group-id] .material-library-card-main').first().click()
  const library = page.locator('.material-library-dialog-overlay')
  await expect(library).toBeVisible()
  // 模拟列表末端靠近边缘的菜单入口，验证浮层未被真实列表的 overflow 祖先裁剪。
  const anchor = library.locator('.material-row-menu-anchor').first()
  await anchor.evaluate((element) => Object.assign((element as HTMLElement).style, {
    position: 'fixed', left: '8px', top: '450px', zIndex: '10',
  }))
  await library.getByRole('button', { name: '更多素材操作', exact: true }).first().click()
  const menu = library.getByRole('group', { name: '素材操作', exact: true })
  await expectReachableBounds(menu)
  await page.evaluate(() => {
    Object.defineProperties(window.visualViewport!, {
      width: { configurable: true, value: 180 }, offsetLeft: { configurable: true, value: 40 }, scale: { configurable: true, value: 2 },
    })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  await expectReachableBounds(menu)
  await page.evaluate(() => {
    const viewport = window.visualViewport as unknown as Record<string, unknown>
    delete viewport.width
    delete viewport.offsetLeft
    delete viewport.scale
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  await expectReachableBounds(menu)
  await menu.getByRole('button', { name: '删除', exact: true }).click()
  const confirmation = page.getByRole('dialog', { name: '删除素材', exact: true })
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: '取消', exact: true }).click()
  await expect(confirmation).toBeHidden()
  await expect(library).toBeVisible()
})

test('mobile sheets and context menus respect a compressed visual viewport', async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockFeedbackApp(context)
  await page.goto('/')
  await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
  const sheet = page.locator('.mobile-more-sheet')
  await expect(sheet).toBeVisible()
  await page.evaluate(() => {
    const viewport = window.visualViewport!
    Object.defineProperties(viewport, { height: { configurable: true, value: 280 }, offsetTop: { configurable: true, value: 80 } })
    viewport.dispatchEvent(new Event('resize'))
  })
  await expectReachableBounds(sheet)
  await sheet.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(sheet).toBeHidden()
  await page.evaluate(() => {
    const viewport = window.visualViewport!
    delete (viewport as unknown as Record<string, unknown>).height
    delete (viewport as unknown as Record<string, unknown>).offsetTop
    viewport.dispatchEvent(new Event('resize'))
  })
  await page.locator('.mobile-nav').getByRole('button', { name: '素材', exact: true }).click()
  await page.locator('.material-library-card[data-material-group-id]').first().evaluate((element) => {
    element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 380, clientY: 830 }))
  })
  const menu = page.locator('.native-context-menu')
  await expect(menu).toBeVisible()
  const lastAction = menu.getByRole('menuitem').last()
  await lastAction.focus()
  await expect.poll(() => menu.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThan(160)
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, value: 160 })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  await expectReachableBounds(menu)
  await expect(lastAction).toBeFocused()
  await menu.getByRole('menuitem').last().scrollIntoViewIfNeeded()
  await menu.getByRole('menuitem').last().click({ trial: true })
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
})

test('phone and tablet dialogs keep their close control above the keyboard', async ({ context, page }) => {
  await mockFeedbackApp(context)
  for (const width of [390, 1024, 1366]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/?feedback=1')
    const dialog = page.getByRole('dialog', { name: '反馈训练', exact: true })
    await expect(dialog).toBeVisible()
    const originalStyles = await dialog.evaluate((element) => {
      const panel = element.querySelector<HTMLElement>('.native-sheet')!
      panel.style.minHeight = '120px'
      panel.style.maxHeight = '700px'
      return { root: (element as HTMLElement).style.cssText, panel: panel.style.cssText }
    })
    await page.evaluate(() => {
      Object.defineProperties(window.visualViewport!, {
        height: { configurable: true, value: 280 }, offsetTop: { configurable: true, value: 80 },
      })
      window.visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expectReachableBounds(dialog.locator('.native-sheet'))
    await page.evaluate(() => {
      const viewport = window.visualViewport as unknown as Record<string, unknown>
      delete viewport.height
      delete viewport.offsetTop
      window.visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expect.poll(() => dialog.evaluate((element) => ({
      root: (element as HTMLElement).style.cssText,
      panel: element.querySelector<HTMLElement>('.native-sheet')!.style.cssText,
    }))).toEqual(originalStyles)
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(dialog).toBeHidden()
  }
})


test('mobile workspace dialogs fit above the keyboard and restore their tab bar space', async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockFeedbackApp(context)
  await page.goto('/')
  await page.locator('main.app-ready').waitFor()
  for (const surface of ['commands', 'settings']) {
    await expect(page.locator('.mobile-nav')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+k')
    const commands = page.locator('.command-palette-dialog')
    await expect(commands).toBeVisible()
    if (surface === 'settings') {
      await commands.getByRole('searchbox', { name: '搜索命令', exact: true }).fill('打开设置')
      await commands.getByRole('option', { name: '打开设置', exact: true }).click()
    }
    const root = page.locator(surface === 'commands' ? '.command-palette-overlay' : '.system-settings-overlay')
    const panel = root.locator(surface === 'commands' ? '.command-palette-dialog' : '.system-settings-drawer')
    await expect(root).toHaveAttribute('data-leave-workspace-chrome', '')
    const original = await root.evaluate((element) => ({
      root: (element as HTMLElement).style.cssText,
      panel: (element.firstElementChild as HTMLElement).style.cssText,
    }))
    // 底栏仍可访问的非模态页面也要避让键盘，不能继续沿用完整布局视口高度。
    await page.evaluate(() => {
      Object.defineProperties(window.visualViewport!, {
        height: { configurable: true, value: 280 }, offsetTop: { configurable: true, value: 80 },
      })
      window.visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expectReachableBounds(root)
    await expectReachableBounds(panel)
    await expectReachableBounds(panel.getByRole('button', { name: surface === 'commands' ? '关闭' : '关闭系统设置', exact: true }))
    if (surface === 'commands') {
      const search = commands.getByRole('searchbox', { name: '搜索命令', exact: true })
      const list = commands.getByRole('listbox', { name: '可执行命令', exact: true })
      // 首尾命令须完整进入内部滚动区，不能仅落在软键盘上方但仍被列表裁剪。
      for (const key of ['End', 'Home', 'End']) {
        await search.press(key)
        await expect(search).toBeFocused()
        await expectReachableBounds(commands.getByRole('option', { selected: true }))
        await expect.poll(() => list.evaluate((element) => {
          const active = element.querySelector('[aria-selected="true"]')!.getBoundingClientRect()
          const bounds = element.getBoundingClientRect()
          return active.top >= bounds.top - 1 && active.bottom <= bounds.bottom + 1
        })).toBe(true)
      }
    }
    await page.evaluate(() => {
      const viewport = window.visualViewport as unknown as Record<string, unknown>
      delete viewport.height
      delete viewport.offsetTop
      window.visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expect.poll(() => root.evaluate((element) => ({
      root: (element as HTMLElement).style.cssText,
      panel: (element.firstElementChild as HTMLElement).style.cssText,
    }))).toEqual(original)
    await expect(page.locator('.mobile-nav')).toBeVisible()
    await expect(page.locator('#root')).not.toHaveAttribute('inert')
    await panel.getByRole('button', { name: surface === 'commands' ? '关闭' : '关闭系统设置', exact: true }).click()
    await expect(root).toBeHidden()
  }
})

test('desktop modal hides an open background popover and restores it on close', async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockFeedbackApp(context)
  // 本例验证浮层焦点交接，提供完整空闲快照，避免响应校验将计时器保持在连接中。
  await page.route('**/api/load_timer_state', (route) => route.fulfill({ json: {
    activeSession: null,
    preferences: { hapticsEnabled: false, notificationsEnabled: false, soundEnabled: false },
    recentRecords: [],
    serverNowMs: Date.now(),
  } }))
  await page.goto('/')
  await page.locator('.timer-trigger').click()
  const popover = page.locator('.timer-widget .native-popover')
  await expect(popover).toBeVisible()
  await expect(popover.getByRole('textbox', { name: '计时名称', exact: true })).toBeFocused()
  const minutes = popover.getByRole('spinbutton')
  await minutes.focus()
  await page.evaluate(() => {
    window.visualViewport!.dispatchEvent(new Event('resize'))
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await expect(minutes).toBeFocused()
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.locator('.command-palette-dialog')
  await expect(dialog).toBeVisible()
  await expect(popover).toBeHidden()
  const commandSearch = dialog.getByRole('searchbox', { name: '搜索命令', exact: true })
  const commandList = dialog.getByRole('listbox', { name: '可执行命令', exact: true })
  // 中文输入法确认候选词时的 Enter 不得触发当前命令。
  await commandSearch.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await expect(dialog).toBeVisible()
  // 键盘切换到长列表的两端时，所选命令仍须可见，并继续在搜索框接收按键。
  for (const key of ['End', 'Home']) {
    await commandSearch.press(key)
    await expect(commandSearch).toBeFocused()
    await expect(commandList.getByRole('option', { selected: true })).toHaveCount(1)
    await expect.poll(() => commandList.evaluate((element) => {
      const active = element.querySelector('[aria-selected="true"]')!.getBoundingClientRect()
      const list = element.getBoundingClientRect()
      return active.top >= list.top - 1 && active.bottom <= list.bottom + 1
    })).toBe(true)
  }
  await commandSearch.fill('素材')
  await page.keyboard.press('Escape')
  await expect(dialog.getByRole('searchbox', { name: '搜索命令', exact: true })).toHaveValue('')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(popover).toBeVisible()
  await popover.getByRole('button', { name: '关闭计时器', exact: true }).click()
  await expect(popover).toBeHidden()
})