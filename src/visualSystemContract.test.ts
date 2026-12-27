import { describe, expect, it } from 'vitest'
import appGeneratorRouteSource from './modules/appGeneratorRoute.tsx?raw'
import examWorkspaceSource from './modules/examWorkspace.tsx?raw'
import generatorSource from './modules/generatorInspector.tsx?raw'
import historySource from './modules/historyPanel.tsx?raw'
import identitySource from './modules/workspaceIdentity.tsx?raw'
import materialWorkspaceSource from './modules/materialLibraryWorkspace.tsx?raw'
import memoryWorkspaceSource from './modules/memoryWorkspace.tsx?raw'
import moduleInspectorsSource from './modules/moduleInspectors.tsx?raw'
import workspaceSource from './modules/workspaceShell.tsx?raw'

// Keep test-only file access out of the browser type surface used by the application build.
const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const identityStyles = readFileSync(new URL('./styles/apple-identity.css', import.meta.url), 'utf8')
const panelStyles = readFileSync(new URL('./styles/apple-panels.css', import.meta.url), 'utf8')
const resultStyles = readFileSync(new URL('./styles/apple-results.css', import.meta.url), 'utf8')
const tokenStyles = readFileSync(new URL('./styles/apple-tokens.css', import.meta.url), 'utf8')

function selectorBlock(source: string, selector: string) {
  const start = source.indexOf(`${selector} {`)
  if (start < 0) return ''
  const bodyStart = source.indexOf('{', start) + 1
  const end = source.indexOf('\n}', bodyStart)
  return end < 0 ? '' : source.slice(bodyStart, end)
}

/** 色板是 light-dark(浅, 深) 的单一真相源，取哪一侧由参数决定；对比度仍要两侧分别校验。 */
function themeHex(source: string, name: string, theme: 'light' | 'dark') {
  const declaration = (source.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim() ?? '')
    .replace(/^var\(--user-appearance-[\w-]+,\s*(light-dark\(.+\))\)$/, '$1')
  const pair = /^light-dark\(\s*(#[0-9a-fA-F]{6})\s*,\s*(#[0-9a-fA-F]{6})\s*\)$/.exec(declaration)
  if (pair) return theme === 'light' ? pair[1] : pair[2]
  return /^#[0-9a-fA-F]{6}$/.test(declaration) ? declaration : ''
}

function relativeLuminance(hex: string) {
  const channels = hex.slice(1).match(/.{2}/g)?.map((value) => Number.parseInt(value, 16) / 255) ?? []
  const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

function contrastRatio(first: string, second: string) {
  const firstLuminance = relativeLuminance(first)
  const secondLuminance = relativeLuminance(second)
  return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05)
}

describe('visual system contract', () => {
  it('keeps semantic colors centralized and legacy aliases token-driven', () => {
    for (const token of [
      'semantic-text-primary',
      'semantic-text-secondary',
      'semantic-text-tertiary',
      'semantic-action-primary',
      'semantic-status-info',
      'semantic-status-success',
      'semantic-status-warning',
      'semantic-status-danger',
      'semantic-module-generator',
      'semantic-module-materials',
      'semantic-module-history',
      'semantic-module-memory',
      'semantic-module-exam',
    ]) {
      expect(tokenStyles).toContain(`--${token}:`)
    }
    expect(tokenStyles).toContain('--apple-text: var(--semantic-text-primary)')
    expect(tokenStyles).toContain('--apple-accent: var(--semantic-action-primary)')
    expect(panelStyles).toContain('var(--semantic-status-')
    expect(resultStyles).toContain('var(--semantic-status-')
  })

  it('maintains readable text and primary actions in light and dark themes', () => {
    const palette = selectorBlock(tokenStyles, ':root')

    for (const theme of ['light', 'dark'] as const) {
      for (const background of ['semantic-canvas', 'semantic-surface', 'semantic-surface-muted']) {
        for (const foreground of ['semantic-text-secondary', 'semantic-text-tertiary']) {
          expect(contrastRatio(themeHex(palette, foreground, theme), themeHex(palette, background, theme))).toBeGreaterThanOrEqual(4.5)
        }
      }
      // 填充按钮的文字走 text-on-action：墨蓝两档都是中深色，不像状态色那样翻转，用 text-inverse 会在
      // 深色档反成近黑、只剩 3.3:1。text-inverse 则继续为「两档明暗相反」的状态色底把关。
      // 当前项也包含普通字号的标签，不能只按图标的 3:1 下限验收。
      for (const background of ['semantic-selected-bg', 'semantic-control', 'semantic-surface-muted']) {
        expect(contrastRatio(themeHex(palette, 'semantic-selected', theme), themeHex(palette, background, theme))).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrastRatio(themeHex(palette, 'semantic-text-on-action', theme), themeHex(palette, 'semantic-action-primary', theme))).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(themeHex(palette, 'semantic-text-inverse', theme), themeHex(palette, 'semantic-status-warning', theme))).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(themeHex(palette, 'semantic-focus-ring', theme), themeHex(palette, 'semantic-canvas', theme))).toBeGreaterThanOrEqual(3)
    }
  })

  it('uses one icon geometry and one page hierarchy across the core pages', () => {
    expect(identitySource).toContain('WORKSPACE_ICON_SIZES')
    expect(identitySource).toContain('strokeWidth={1.9}')
    expect(workspaceSource).toContain('<WorkspaceIcon module={module} size={size} glyphs=')
    expect(identityStyles).toContain('.workspace-identity-navigation')
    expect(identityStyles).toContain('.workspace-page-header')
    expect(identityStyles).toContain('.workspace-metric-strip')
    expect(identitySource).toContain('WorkspacePageOverview')
    expect(identitySource).toContain('? <h1>{title}</h1>')
    expect(identitySource).toContain(': <><h1>{heading ?? workspaceRegistration(module).label}</h1>')

    expect(appGeneratorRouteSource).toContain('<GeneratorWorkspaceOverview')
    expect(generatorSource).toContain('className="generator-home-heading"')
    expect(generatorSource).toContain('module="generator"')
    expect(materialWorkspaceSource).toContain('module="materials"')
    expect(historySource).toContain('module="history"')
    expect(memoryWorkspaceSource).toContain('module="memory"')
    expect(examWorkspaceSource).toContain('module="exam"')
    // 生成首页沿用公共页头提供的唯一 h1，不能再插入第二个标题。
    expect(generatorSource.match(/<WorkspacePageHeader\b/g)).toHaveLength(1)
    expect(generatorSource).toContain('title="随机生成"')
    expect(generatorSource).not.toContain('<h1')
    expect(materialWorkspaceSource).toContain('<WorkspacePageOverview')
    expect(historySource).toContain('<WorkspacePageOverview')
    expect(memoryWorkspaceSource).toContain('<WorkspacePageOverview')
    expect(examWorkspaceSource).toContain('<WorkspacePageOverview')
  })

  it('keeps diagnostics in inspectors instead of page-level metric strips', () => {
    // 中文注释：chrome 减负契约——核心四页首屏只留内容，诊断指标由各模块 Inspector 的 stats 网格承载，不得回涨页面统计条。
    for (const source of [generatorSource, materialWorkspaceSource, historySource, memoryWorkspaceSource]) {
      expect(source).not.toContain('summary={{')
    }
    expect(moduleInspectorsSource).toContain('module-inspector-stats')
    expect(moduleInspectorsSource).toContain('记忆率')
    expect(moduleInspectorsSource).toContain('materialCategoryCount')
  })

  it('keeps ordinary result cards on the theme-aware surface instead of the always-dark immersive well', () => {
    // 底色必须走 light-dark 的 surface-solid。系统深色查询里刷 immersive 会在「系统深、应用浅」
    // 时留下黑底深字：沉浸色板不进 light-dark()，而字色仍按 color-scheme 取浅色侧。
    const cardRuleStart = resultStyles.indexOf('.media-result-card,\n.text-result-card,')
    expect(cardRuleStart).toBeGreaterThan(-1)
    const cardBlock = resultStyles.slice(
      resultStyles.indexOf('{', cardRuleStart) + 1,
      resultStyles.indexOf('\n}', resultStyles.indexOf('{', cardRuleStart)),
    )
    expect(cardBlock).toContain('background: var(--apple-surface-solid)')
    // 结果样式里只要再出现 immersive 面色，就是把永远深色的浮层刷回普通卡片。
    expect(resultStyles).not.toMatch(/--(?:apple|semantic)-immersive-/)
  })
})
