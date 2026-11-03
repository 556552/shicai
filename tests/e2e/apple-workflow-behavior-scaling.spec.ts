import { expect, test, type Locator } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function expectContained(root: Locator) {
  await expect.poll(() => root.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
}

test('workflow success keeps long library names readable and actions reachable at large type', async ({ context, page }, info) => {
  await mockFeedbackApp(context)
  const groupName = 'ReferenceMaterial'.repeat(7)
  let installedName = ''
  let undone = false
  await context.route('**/api/install_workflow', route => {
    installedName = route.request().postDataJSON().groupName
    return route.fulfill({ json: { instance: { id: 1, workflowKey: 'draw-lots', workflowVersion: 1, name: '抽签', status: 'ready', currentStep: 'ready', groupId: 1, groupName, contentMode: 'sample', installedItemIds: [1, 2], setup: {}, config: {}, definition: {}, completedAt: '', archivedAt: null, createdAt: '', updatedAt: '' }, reused: false, message: '' } })
  })
  await context.route('**/api/undo_workflow_install', route => { undone = true; return route.fulfill({ json: { message: '已撤销' } }) })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')
  await expect(page.locator('.app-shell')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('random-token-studio:open-workflow-launcher')))
  const dialog = page.locator('.workflow-launcher-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveCSS('width', '980px')
  await dialog.getByRole('button', { name: /抽签/ }).click()
  await dialog.getByRole('textbox', { name: '素材库名称', exact: true }).fill(groupName)
  await dialog.getByRole('button', { name: '开始使用', exact: true }).click()
  const summary = dialog.locator('.workflow-success')
  await expect(summary).toBeVisible()
  expect(installedName).toBe(groupName)
  await expect(summary.locator('dd').first()).toHaveText(groupName)
  const body = dialog.locator('.native-dialog-body')
  const undo = summary.getByRole('button', { name: '撤销本次创建', exact: true })
  for (const [width, fontSize] of [[1440, 16], [390, 16], [320, 32]]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
      await expectContained(body)
      await expectContained(summary.locator('dd').first())
      // 固定标题不能吃掉正文；撤销和继续都必须能滚到视口内并正常操作。
      expect(await body.evaluate(element => element.clientHeight)).toBeGreaterThan(100)
      await summary.getByRole('button', { name: '立即开始', exact: true }).click({ trial: true })
      await undo.scrollIntoViewIfNeeded()
      await expect(undo).toBeInViewport()
      const color = await dialog.locator('.native-dialog-title').evaluate(element => getComputedStyle(element).color)
      await expect(summary.locator('dd').first()).toHaveCSS('color', color)
      await page.screenshot({ path: info.outputPath(`workflow-${width}-${fontSize}-${theme}.png`) })
    }
  }
  await undo.focus()
  await undo.press('Enter')
  await expect.poll(() => undone).toBe(true)
  await expect(dialog.locator('.workflow-catalog')).toBeVisible()
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
})

test('mechanism search scales with text and narrow catalog retains complete terminology', async ({ context, page }, info) => {
  await mockFeedbackApp(context)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/?feedback=1')
  const feedback = page.getByRole('dialog', { name: '反馈训练', exact: true })
  await expect(feedback).toBeVisible()
  await feedback.getByRole('radio', { name: '更多', exact: true }).click()
  await feedback.getByRole('button', { name: /机制.*匹配透明且可验证的影响方法/ }).click()
  const explorer = feedback.locator('.behavior-mechanism-view')
  const search = feedback.getByRole('searchbox', { name: '搜索影响机制', exact: true })
  await expect(search).toBeVisible()
  if (!info.project.use.hasTouch) await expect(search).toHaveCSS('height', '34px')
  await explorer.getByText('目录版本与安全边界', { exact: true }).click()
  for (const [width, fontSize] of [[390, 16], [320, 32], [1440, 32]]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
      await expectContained(explorer)
      await expectContained(explorer.locator('.behavior-mechanism-library-stats'))
      const metrics = await search.evaluate(element => {
        const style = getComputedStyle(element)
        return { contentHeight: element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom), lineHeight: parseFloat(style.lineHeight) }
      })
      expect(metrics.contentHeight).toBeGreaterThanOrEqual(metrics.lineHeight - 1)
      await search.fill('反馈')
      await search.press('Escape')
      await expect(search).toHaveValue('')
      await expect(feedback).toBeVisible()
      await explorer.locator('.behavior-mechanism-library-stats').scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath(`mechanisms-${width}-${fontSize}-${theme}.png`) })
    }
  }
  await page.setViewportSize({ width: 320, height: 844 })
  await feedback.getByRole('radio', { name: '权威对齐', exact: true }).click()
  await feedback.getByRole('searchbox', { name: '搜索权威对齐目录' }).fill('BCIO:050738')
  await expect(feedback.locator('.behavior-alignment-results article')).toHaveCount(1)
  await feedback.locator('.behavior-alignment-results article summary').click()
  await expectContained(explorer)
  await feedback.getByRole('radio', { name: '核心机制', exact: true }).click()
  await feedback.getByRole('button', { name: '用于一次可验证训练', exact: true }).click()
  await feedback.getByRole('textbox', { name: '想改善的具体行为', exact: true }).fill('明确记录观察结果')
  await feedback.getByRole('textbox', { name: '怎样算有效', exact: true }).fill('连续三次明确记录结果')
  await expectContained(explorer)
  await feedback.getByRole('button', { name: '生成训练草稿', exact: true }).click()
  await expect(feedback.getByLabel('这次行动', { exact: true })).toHaveValue(/明确记录观察结果/)
})