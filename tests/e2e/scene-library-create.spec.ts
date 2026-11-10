import { expect, test } from '@playwright/test'
import type { AppData } from '../../src/modules/appSupport'
import type { ConfigTemplate } from '../../src/modules/configTemplateTypes'
import { BUILT_IN_SCENE_TEMPLATE_PACKAGES } from '../../src/modules/sceneTemplatePackages'
import { mockFeedbackApp } from './feedback-fixture'

test('scene library creation confirms names and resumes failed application on desktop and mobile', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context)
  const scene = BUILT_IN_SCENE_TEMPLATE_PACKAGES[0]
  const templates: ConfigTemplate[] = [{
    id: 1, templateType: 'scene', name: '自定义抽签场景', description: scene.description,
    config: scene.config, sourceGroupId: null, createdAt: null, updatedAt: null,
  }]
  await context.route(/\/api\/(list_auto_tag_rules|load_operation_journal|load_recycle_bin)$/, (route) => route.fulfill({ json: [] }))
  await context.route('**/api/load_config_templates', (route) => route.fulfill({ json: templates }))
  await context.route('**/api/load_analytics_report', (route) => route.fulfill({ json: {
    generatedAt: '', rangeDays: 90, materialGrowth: [], randomHits: [], tagUsage: [], quoteClicks: [], libraryPerformance: [],
    importSuccess: { totals: {}, byStatus: [], trend: [] }, memoryAccuracy: { trend: [], overall: {} },
    historyFrequency: { trend: [], byHour: [], byGroup: [] },
  } }))
  await page.goto('/')
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 20_000 })
  const data: AppData = await page.evaluate(async () => (await fetch('/api/load_app_data', { method: 'POST' })).json())
  await context.route(/\/api\/(load_app_data|save_app_settings)$/, (route) => route.fulfill({ json: data }))
  let failCreate = true
  let failApply = true
  const createdNames: string[] = []
  const appliedGroupIds: number[] = []
  await context.route('**/api/create_group', (route) => {
    const { name } = route.request().postDataJSON() as { name: string }
    if (failCreate) {
      failCreate = false
      return route.fulfill({ status: 422, json: { error: '模拟建库失败，请重试' } })
    }
    createdNames.push(name)
    const group = { ...data.groups[0], id: data.groups.length + 1, name, itemCount: 0, enabledCount: 0 }
    data.groups.push(group)
    data.activeGroupId = group.id
    return route.fulfill({ json: { data, message: '素材库已创建' } })
  })
  await context.route('**/api/add_complex_items', (route) => {
    const { groupId } = route.request().postDataJSON() as { groupId: number }
    appliedGroupIds.push(groupId)
    if (failApply) {
      failApply = false
      return route.fulfill({ status: 422, json: { error: '模拟场景应用失败，请重试' } })
    }
    return route.fulfill({ json: { data, message: '素材已添加' } })
  })
  await context.route('**/api/save_group_display_config', (route) => route.fulfill({ json: { data, message: '展示已保存' } }))
  await context.route('**/api/save_config_template', (route) => route.fulfill({ json: { templates, message: '模板已保存' } }))

  if (testInfo.project.use.isMobile) {
    await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /^设置/ }).click()
  } else await page.getByLabel('打开设置', { exact: true }).click()
  const settings = page.getByRole('dialog', { name: '系统设置', exact: true })
  await settings.getByRole('radio', { name: '高级', exact: true }).click()
  const panel = settings.locator('.template-center-panel')
  const builtIn = panel.locator('.scene-template-card').first().getByRole('button', { name: '一键创建', exact: true })
  const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
  const name = dialog.getByRole('textbox', { name: '新素材库名称', exact: true })
  await builtIn.click()
  await expect(name).toBeFocused()
  await expect(name).toHaveValue(scene.config.material.groupName)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(createdNames).toEqual([])

  await builtIn.click()
  await name.fill('  自定义候选池  ')
  await dialog.getByRole('button', { name: '创建并应用场景', exact: true }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(name).toHaveValue('  自定义候选池  ')
  expect(createdNames).toEqual([])
  await dialog.getByRole('button', { name: '创建并应用场景', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '继续应用场景', exact: true })).toBeEnabled()
  await expect(name).toHaveAttribute('readonly', '')
  expect(createdNames).toEqual(['自定义候选池'])
  await dialog.getByRole('button', { name: '继续应用场景', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(createdNames).toEqual(['自定义候选池'])
  expect(appliedGroupIds).toEqual([2, 2])

  // 自定义场景也使用同一弹窗；应用失败后取消，再点创建会继续已建库。
  await panel.getByRole('combobox', { name: '应用位置', exact: true }).selectOption('new')
  const saved = panel.getByRole('button', { name: '创建场景', exact: true })
  await saved.click()
  await expect(name).toHaveValue(scene.config.material.groupName)
  await name.fill('自定义场景库')
  failApply = true
  await dialog.getByRole('button', { name: '创建并应用场景', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '继续应用场景', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(panel.getByRole('combobox', { name: '应用位置', exact: true })).toHaveValue('3')
  await saved.click()
  await expect.poll(() => appliedGroupIds).toEqual([2, 2, 3, 3])
  await expect(dialog).toBeHidden()
  expect(createdNames).toEqual(['自定义候选池', '自定义场景库'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
})