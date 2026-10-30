import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function expectReadableButton(button: Locator) {
  const ratio = await button.evaluate((element) => {
    const style = getComputedStyle(element)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')!
    const luminance = (color: string) => {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
    }
    const foreground = luminance(style.color)
    const background = luminance(style.backgroundColor)
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
  })
  expect(ratio).toBeGreaterThanOrEqual(4.5)
}

async function checkStates(page: Page, button: Locator) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value }, theme)
    await page.mouse.move(0, 0)
    await expectReadableButton(button)
    await button.hover()
    await expectReadableButton(button)
    await page.mouse.down()
    await expectReadableButton(button)
    // 在同一操作区域的留白松开，既不删除，也不触发弹窗背板关闭。
    const neutral = await button.evaluate((element) => {
      const bounds = element.parentElement!.getBoundingClientRect()
      return { x: bounds.left + 1, y: bounds.top + 1 }
    })
    await page.mouse.move(neutral.x, neutral.y)
    await page.mouse.up()
  }
}

test('knowledge deletion keeps readable confirmation states without changing cancel behavior', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await page.goto('/?workspace=knowledge')
  await page.getByRole('button', { name: '添加知识', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '添加知识', exact: true })
  await editor.getByRole('textbox', { name: '标题 必填' }).fill('危险操作可读性')
  await editor.getByRole('textbox', { name: '分类 必填' }).fill('界面验收')
  await editor.getByRole('textbox', { name: '摘要 必填' }).fill('浅深两套主题均可读')
  await editor.getByRole('textbox', { name: '正文 必填' }).fill('删除之前保留确认和取消。')
  await editor.getByRole('button', { name: '添加知识', exact: true }).click()
  await expect(editor).toBeHidden()
  await page.getByRole('button', { name: '删除', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '删除这条知识？', exact: true })
  await checkStates(page, dialog.getByRole('button', { name: '删除知识', exact: true }))
  await dialog.screenshot({ path: testInfo.outputPath('knowledge-delete-dark.png') })
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.knowledge-reader h2')).toHaveText('危险操作可读性')
})

test('competition deletion keeps readable confirmation states and its record on cancel', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await page.route('**/api/list_competition_runs', (route) => route.fulfill({ json: {
    hasMore: false, items: [{ id: 1, createdAt: '2026-10-30 10:00:00', title: '可读性验收', populationSize: 30, userTotal: 80, maxTotal: 100, userRank: 4, exact: true }],
  } }))
  await page.goto('/?workspace=competition')
  await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
  await page.getByRole('button', { name: '删除模拟记录：可读性验收', exact: true }).click()
  const history = page.locator('.competition-history-list')
  await checkStates(page, history.getByRole('button', { name: '确认删除', exact: true }))
  await history.screenshot({ path: testInfo.outputPath('competition-delete-dark.png') })
  await history.getByRole('button', { name: '取消', exact: true }).click()
  await expect(history.getByRole('button', { name: '确认删除', exact: true })).toHaveCount(0)
  await expect(history.locator('li')).toHaveCount(1)
})