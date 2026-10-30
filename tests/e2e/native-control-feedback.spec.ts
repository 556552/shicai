import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const codeItem = {
  assetCount: 0, contentHash: 'native-control-feedback', createdAt: '2026-10-30 09:00:00', enabled: true,
  groupId: 1, id: 1, itemType: 'text', tags: [], title: '代码控件', updatedAt: '2026-10-30 09:00:00',
  value: '```typescript\nconst message = "keyboard tooltip"\n```', weight: 1,
}

test('code tooltips describe their trigger and escape clipped surfaces without closing the dialog', async ({ context, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context, { data: { items: [codeItem] } })
  await context.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: [codeItem], total: 1, limit: 120, offset: 0, hasMore: false } }))
  await context.route('**/api/get_material_detail', (route) => route.fulfill({ json: { item: codeItem, assets: [] } }))
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/')
  await page.locator('[data-material-group-id] .material-library-card-main').first().click()
  await page.locator('.material-library-dialog .material-display-button').first().click()
  const detail = page.locator('.material-detail-dialog')
  await detail.getByRole('radio', { name: 'Markdown', exact: true }).click()
  const code = detail.locator('.display-code-block').first()
  const wrap = code.getByRole('button', { name: '自动换行', exact: true })
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    // 真实代码区会裁切内容；工具提示应通过顶层绘制，不靠扩大祖先溢出来规避。
    await code.evaluate((element) => { (element as HTMLElement).style.overflow = 'hidden' })
    await wrap.focus()
    const tooltip = code.getByRole('tooltip', { name: '自动换行，长行不再横向滚动' })
    await expect(tooltip).toBeVisible()
    await expect(wrap).toHaveAccessibleDescription('自动换行，长行不再横向滚动')
    expect(await tooltip.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return element.matches(':popover-open') && element.contains(hit)
        && rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
    })).toBe(true)
    await page.keyboard.press('Escape')
    await expect(tooltip).toBeHidden()
    await expect(detail).toBeVisible()
    await expect(wrap).toBeFocused()
    await code.getByRole('button', { name: '复制代码', exact: true }).focus()
  }
})

test('disabled switches retain only their dimmed visual track in both appearances', async ({ context, page }) => {
  await mockFeedbackApp(context)
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/')
  await page.locator('[data-material-group-id] .material-library-card-main').first().click()
  const toggle = page.locator('.material-library-dialog input.native-switch-input').first()
  await expect(toggle).toBeVisible()
  // 保留真实公共组件 DOM，只切换原生 disabled 状态以覆盖任意业务的忙碌/只读条件。
  await toggle.evaluate((element) => { (element as HTMLInputElement).disabled = true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value }, theme)
    await expect(toggle).toBeDisabled()
    await expect(toggle).toHaveCSS('opacity', '0')
    expect(await toggle.evaluate((element) => {
      const track = element.nextElementSibling!
      return Number(getComputedStyle(track).opacity) < 1 && track.getBoundingClientRect().width > 0
    })).toBe(true)
  }
})