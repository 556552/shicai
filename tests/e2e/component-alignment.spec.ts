import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixtureScript = ''
let fixtureStyles = ''

test.beforeAll(async () => {
  // 挂载真实公共组件和业务样式作用域，直接验证浏览器几何，避免把实现字符串当成对齐依据。
  const bundled = await build({
    stdin: { contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { Plus, RefreshCw } from 'lucide-react'
      import { NativeCheckbox } from './src/ui/NativeCheckbox'
      import { NativeButton } from './src/ui/NativeButton'
      import { NativeIconButton } from './src/ui/NativeIconButton'
      import { NativeMenu } from './src/ui/NativeMenu'
      import { NativeSearchField } from './src/ui/NativeSearchField'
      import { NativeSelectField } from './src/ui/NativeSelectField'
      import { NativeTextField } from './src/ui/NativeTextField'
      function Field({ name, label = '选择来源', className }) {
        const [value, setValue] = useState('all')
        return <NativeSelectField className={className} aria-label={name} label={label} value={value} onChange={setValue}
          options={[{ value: 'all', label: '全部来源与较长的选项内容' }, { value: 'one', label: '来源一' }]} />
      }
      function Controls() {
        return <main>
          <div className="fixture-tight-row" data-testid="icon-row">
            <NativeTextField aria-label="占满剩余宽度" style={{ flex: '1 1 250px' }} />
            <NativeIconButton label="新增" icon={<Plus size={18} />} />
          </div>
          <NativeButton className="native-action-button fixture-action" aria-label="直接图标按钮">
            <RefreshCw size={20} /><span>很长的按钮文字仍须为图标保留尺寸</span>
          </NativeButton>
          <div className="fixture-field-row" data-testid="field-row">
            <NativeSearchField aria-label="搜索" defaultValue="查询" />
            <NativeTextField aria-label="普通输入" />
            <NativeMenu aria-label="普通选择"><option>全部来源</option></NativeMenu>
            <NativeCheckbox rootClassName="native-toggle compact-toggle" label="收藏" defaultChecked />
          </div>
          <section data-scope="inline"><Field name="横排选择" /></section>
          <section data-scope="stacked"><div className="form-grid"><Field name="纵排选择" /></div></section>
          <section data-scope="long-label"><Field name="长标签选择" label="来源名称和说明较长时应允许标题换行而不改变选择框内箭头的位置" /></section>
          <section data-scope="no-label"><Field name="无标签选择" label={null} /></section>
          <section data-scope="material" className="native-dialog" data-material-filter>
            <div className="material-filter-primary-fields"><Field name="素材筛选" /></div>
          </section>
          <section data-scope="automation"><div className="automation-task-controls"><Field name="自动化选择" /></div></section>
          <section data-scope="release"><div className="release-policy-grid"><Field name="发布策略选择" /></div></section>
          <section data-scope="relations" className="material-relations-subview">
            <div className="material-relation-overview-filters"><Field name="关系选择" /></div>
          </section>
          <section data-scope="graph"><div className="material-relation-filters material-graph-workbench-filters"><Field name="关系图选择" /></div></section>
          <section data-scope="exam" className="exam-page"><div className="exam-knowledge-form"><Field name="应试选择" /></div></section>
          <section data-scope="icons" className="icon-settings-panel"><div className="form-grid icon-settings-fields"><Field name="图标设置选择" /></div></section>
          <section data-scope="series" className="material-series-dialog"><div className="form-grid"><Field name="序列选择" /></div></section>
          <section data-scope="settings" className="system-settings-drawer" data-settings-level="basic">
            <div className="system-settings-primary"><Field name="基础设置选择" /></div>
          </section>
          <section data-scope="learning"><Field name="学习目标选择" className="learning-goal-picker" /></section>
          <section data-scope="bazi" className="bazi-input-card"><Field name="八字输入选择" /></section>
          <section data-scope="generator" className="generator-page"><div className="generation-display-settings form-grid"><Field name="展示设置选择" /></div></section>
        </main>
      }
      createRoot(document.getElementById('fixture')).render(<Controls />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023', jsx: 'automatic',
  })
  fixtureScript = bundled.outputFiles[0].text
  // 顺序与首屏聚合、移动外壳及业务按需样式一致；不需要完整应用构建或后端数据。
  fixtureStyles = (await Promise.all(['src/index.css', ...[
    'tokens', 'shell', 'controls', 'primitives', 'panels', 'results', 'dialogs', 'identity',
    'typography', 'motion', 'accessibility', 'mobile', 'material-relations', 'exam', 'icon-settings', 'generator-source', 'learning-workspace', 'bazi',
  ].map(name => `src/styles/apple-${name}.css`)].map(path => readFile(path, 'utf8')))).join('\n')
})

for (const touch of [false, true]) {
  test(`public controls and scoped selects stay aligned on ${touch ? 'touch' : 'desktop'}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, hasTouch: touch, viewport: { width: touch ? 390 : 1440, height: 900 }, reducedMotion: 'reduce' })
    const page = await context.newPage()
    try {
      await page.route('**/__component_alignment__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="fixture"></div></body></html>' }))
      await page.goto('/__component_alignment__')
      await page.addStyleTag({ content: fixtureStyles + `
        body { padding: 16px; }
        main { display: grid; gap: 20px; max-width: 760px; }
        main > [data-scope] { display: block; min-width: 0; width: 100%; height: auto; min-height: 0; max-height: none; padding: 0; }
        main > [data-scope="long-label"] { width: 160px; }
        .fixture-tight-row { display: flex; width: 100px; gap: 8px; }
        .fixture-action { width: 92px; min-width: 0; }
        .fixture-action > span { min-width: 0; overflow: hidden; white-space: nowrap; }
        .fixture-field-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: end; gap: 8px; }
      ` })
      await page.addScriptTag({ type: 'module', content: fixtureScript })
      await expect(page.getByRole('button', { name: '新增', exact: true })).toBeVisible()
      await page.evaluate(async () => { await document.fonts.ready; await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))) })
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme })
        await page.evaluate(value => document.documentElement.dataset.theme = value, theme)
        const controls = await page.evaluate(() => {
          const iconButton = document.querySelector<HTMLElement>('[data-testid="icon-row"] button')!
          const icon = iconButton.querySelector('svg')!.getBoundingClientRect()
          const button = iconButton.getBoundingClientRect()
          const action = document.querySelector<HTMLElement>('.fixture-action')!
          const actionIcon = action.querySelector('svg')!.getBoundingClientRect()
          const actionBox = action.getBoundingClientRect()
          const fields = [...document.querySelectorAll<HTMLElement>('[data-testid="field-row"] > *')].map(element => { const box = element.getBoundingClientRect(); return { height: box.height, center: box.top + box.height / 2 } })
          return { iconWidth: button.width, declaredIconWidth: parseFloat(getComputedStyle(iconButton).width),
            centerX: Math.abs(icon.x + icon.width / 2 - button.x - button.width / 2), centerY: Math.abs(icon.y + icon.height / 2 - button.y - button.height / 2),
            actionIconWidth: actionIcon.width, actionIconHeight: actionIcon.height, actionCenterY: Math.abs(actionIcon.y + actionIcon.height / 2 - actionBox.y - actionBox.height / 2), fields }
        })
        expect(controls.iconWidth, `${theme} icon button must retain its configured width`).toBeCloseTo(controls.declaredIconWidth, 1)
        expect(controls.iconWidth).toBeGreaterThanOrEqual(32)
        expect(controls.centerX).toBeLessThanOrEqual(1)
        expect(controls.centerY).toBeLessThanOrEqual(1)
        expect(controls.actionIconWidth).toBeCloseTo(20, 1)
        expect(controls.actionIconHeight).toBeCloseTo(20, 1)
        expect(controls.actionCenterY).toBeLessThanOrEqual(1)
        for (const field of controls.fields) expect(field.height, `${theme} search/input/menu must share the control height`).toBeCloseTo(touch ? 44 : 28, 1)
        for (const field of controls.fields) expect(field.center).toBeCloseTo(controls.fields[0].center, 1)

        const selects = await page.locator('[data-scope] .native-select-field').evaluateAll(fields => fields.map(field => {
          const select = field.querySelector('select')!
          const control = field.querySelector<HTMLElement>('.native-select-control')
          const label = field.querySelector('label')!
          const scope = field.closest<HTMLElement>('[data-scope]')!.dataset.scope
          if (!control) return { scope, present: false }
          const box = control.getBoundingClientRect()
          const selectBox = select.getBoundingClientRect()
          const before = getComputedStyle(control, '::before')
          const after = getComputedStyle(control, '::after')
          const arrowCenter = box.top + (parseFloat(before.top) + parseFloat(before.height) / 2 + parseFloat(after.top) + parseFloat(after.height) / 2) / 2
          return { scope, present: true, controlHeight: box.height, selectHeight: selectBox.height,
            centerOffset: Math.abs(arrowCenter - selectBox.top - selectBox.height / 2),
            inlineHeight: scope === 'inline' ? label.getBoundingClientRect().height : undefined,
            controlWidth: control.clientWidth, controlScroll: control.scrollWidth, controlFlex: getComputedStyle(control).flex, controlMinWidth: getComputedStyle(control).minWidth, selectWidth: select.clientWidth, titleWidth: field.querySelector('.native-select-label')?.getBoundingClientRect().width,
            fieldWidth: field.clientWidth, fieldScroll: field.scrollWidth, labelWidth: label.clientWidth, labelScroll: label.scrollWidth, selectMinHeight: getComputedStyle(select).minHeight,
            fieldOverflow: field.scrollWidth > field.clientWidth + 1 || label.scrollWidth > label.clientWidth + 1,
            arrowsVisible: [before, after].every(style => style.content === '""' && style.display !== 'none' && parseFloat(style.borderRightWidth) > 0 && style.pointerEvents === 'none'),
            labelArrows: ['::before', '::after'].some(pseudo => { const style = getComputedStyle(label, pseudo); return style.content === '""' && style.display !== 'none' }),
            textPadding: parseFloat(getComputedStyle(select).paddingRight), arrowSpace: parseFloat(after.right) + parseFloat(after.width),
            controlFits: selectBox.left >= box.left - 1 && selectBox.right <= box.right + 1,
          }
        }))
        expect(selects).toHaveLength(16)
        for (const metrics of selects) {
          expect(metrics.present, `${theme} ${metrics.scope}: arrows must track the real select`).toBe(true)
          expect(metrics.arrowsVisible, `${theme} ${metrics.scope}: both arrows remain visible`).toBe(true)
          expect(metrics.labelArrows, `${theme} ${metrics.scope}: no duplicate label arrows`).toBe(false)
          expect(metrics.centerOffset, `${theme} ${metrics.scope}: arrow center`).toBeLessThanOrEqual(2)
          expect(metrics.controlHeight, `${theme} ${metrics.scope}: wrapper follows control height`).toBeCloseTo(metrics.selectHeight!, 1)
          expect(metrics.textPadding, `${theme} ${metrics.scope}: selection text must leave room for arrows`).toBeGreaterThan(metrics.arrowSpace! + 2)
          expect(metrics.fieldOverflow, `${theme} ${metrics.scope}: label and select fit their available width: ${JSON.stringify(metrics)}`).toBe(false)
          if (metrics.scope === 'inline') expect(metrics.inlineHeight, JSON.stringify(metrics)).toBeCloseTo(touch ? 44 : 28, 1)
          expect(metrics.controlFits, `${theme} ${metrics.scope}: select stays inside its wrapper`).toBe(true)
        }
        await expect(page.locator('[data-scope="no-label"] .native-select-label')).toHaveCount(0)
      }
      // 几何修复不能改变原生选择器的键盘/表单语义。
      await page.getByRole('combobox', { name: '无标签选择', exact: true }).selectOption('one')
      await expect(page.getByRole('combobox', { name: '无标签选择', exact: true })).toHaveValue('one')
    } finally {
      await context.close()
    }
  })
}