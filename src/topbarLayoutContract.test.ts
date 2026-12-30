import { describe, expect, it } from 'vitest'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}

const actionCounterStyles = readFileSync(
  new URL('./styles/apple-action-counter.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')
const systemStyles = readFileSync(
  new URL('./styles/apple-system.css', import.meta.url),
  'utf8',
)
const mobileStyles = readFileSync(
  new URL('./styles/apple-mobile.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')
const shellStyles = readFileSync(
  new URL('./styles/apple-shell.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')
const topbarSource = readFileSync(
  new URL('./modules/workspaceTopbar.tsx', import.meta.url),
  'utf8',
)
const moreMenuSource = readFileSync(
  new URL('./modules/workspaceMoreMenu.tsx', import.meta.url),
  'utf8',
)
const environmentSource = readFileSync(
  new URL('./modules/useAppEnvironment.ts', import.meta.url),
  'utf8',
)

function selectorBlock(source: string, selector: string) {
  const start = source.indexOf(`${selector} {`)
  if (start < 0) return ''
  const bodyStart = source.indexOf('{', start) + 1
  const end = source.indexOf('\n}', bodyStart)
  return end < 0 ? '' : source.slice(bodyStart, end)
}

function mediaBlock(source: string, query: string, last = false) {
  // 精确匹配查询，避免同宽度的横屏复合条件抢先命中平板规则。
  const start = last ? source.lastIndexOf(`@media ${query} {`) : source.indexOf(`@media ${query} {`)
  if (start < 0) return ''
  const bodyStart = source.indexOf('{', start) + 1
  let depth = 1
  let index = bodyStart
  while (index < source.length && depth > 0) {
    if (source[index] === '{') depth += 1
    else if (source[index] === '}') depth -= 1
    index += 1
  }
  return source.slice(bodyStart, index - 1)
}

describe('lazy widget styles stay out of the first-screen aggregator', () => {
  it('does not pull counter, feedback-base, custom-fields or mechanism sheets into apple-system.css', () => {
    expect(systemStyles).not.toContain('apple-action-counter.css')
    expect(systemStyles).not.toContain('apple-feedback-base.css')
    expect(systemStyles).not.toContain('apple-custom-fields.css')
    expect(systemStyles).not.toContain('apple-behavior-mechanisms.css')
    expect(shellStyles).toContain('.topbar-activity-rail')
    expect(shellStyles).toContain('.topbar-menu-badge')
  })
})

describe('topbar activity rail keeps counter icons usable', () => {
  it('does not shrink the rail when the quote widget wants space', () => {
    expect(selectorBlock(shellStyles, '.topbar-activity-rail')).toMatch(/flex:\s*0\s+0\s+auto/)
    expect(selectorBlock(shellStyles, '.topbar-activity-rail')).not.toMatch(/flex:\s*0\s+1\s+430px/)
    expect(selectorBlock(shellStyles, '.quote-widget')).toMatch(/min-width:\s*0/)
    expect(selectorBlock(shellStyles, '.quote-widget')).not.toContain('min-width: 260px')
  })

  it('keeps the counter chip wide enough for the click, showcase and settings buttons', () => {
    const compact = mediaBlock(actionCounterStyles, '(max-width: 1160px)')
    expect(compact).toMatch(/\.action-counter-trigger-copy\s*\{[\s\S]*display:\s*none/)
    expect(compact).not.toContain('.action-counter-trigger-copy small')
    expect(compact).not.toContain('flex-basis: 94px')
    expect(actionCounterStyles).not.toContain('flex-basis: 94px')
    expect(selectorBlock(actionCounterStyles, '.action-counter-trigger')).toContain('min-width: var(--apple-control-height)')
  })

  it('reserves the responsive timer footprint while its lazy chunk is loading', () => {
    expect(topbarSource).toContain('fallback={<span className="timer-widget timer-widget-placeholder" aria-hidden="true" />}')
    expect(selectorBlock(shellStyles, '.topbar-activity-rail > .timer-widget')).toMatch(/width:\s*236px/)
    expect(selectorBlock(shellStyles, '.topbar-activity-rail > .timer-widget')).toMatch(/flex:\s*0\s+0\s+236px/)
    expect(mediaBlock(shellStyles, '(max-width: 1080px)')).toMatch(
      /\.topbar-activity-rail > \.timer-widget\s*\{[\s\S]*width:\s*170px[\s\S]*flex-basis:\s*170px/,
    )
    expect(mediaBlock(shellStyles, '(max-width: 1023px)')).toMatch(
      /\.topbar-activity-rail > \.timer-widget\s*\{[\s\S]*width:\s*var\(--apple-touch-height\)[\s\S]*flex:\s*0\s+0\s+var\(--apple-touch-height\)/,
    )
  })
})

describe('mobile topbar keeps chrome out of the status bar and first row', () => {
  it('owns top and side safe-area from both the override variable and env()', () => {
    expect(mobileStyles).toContain('max(var(--apple-safe-area-top), env(safe-area-inset-top, 0px))')
    expect(mobileStyles).toContain('max(var(--apple-safe-area-right), env(safe-area-inset-right, 0px))')
    expect(mobileStyles).toContain('max(var(--apple-safe-area-left), env(safe-area-inset-left, 0px))')
    expect(mobileStyles).toContain('body .topbar')
    expect(mobileStyles).not.toMatch(
      /\.topbar\s*\{[^{}]*padding:\s*var\(--apple-space-2\)/,
    )
  })

  it('keeps tools from overlapping by wrapping activity groups and hiding secondary actions', () => {
    expect(mobileStyles).toMatch(
      /\.topbar\s*\{[^{}]*display:\s*flex;[^{}]*flex-wrap:\s*wrap/,
    )
    expect(mobileStyles).toMatch(/\.topbar-context \.workspace-identity-icon\s*\{[^{}]*width:\s*30px/)
    expect(mobileStyles).not.toMatch(/\.topbar-context \.workspace-identity-icon\s*\{[^{}]*46px/)
    // 窄屏用模块短标签替代完整标题，避免两份身份文案同时占用首行。
    expect(mobileStyles).toMatch(/\.topbar-context-copy strong\s*\{[^{}]*display:\s*none/)
    expect(mobileStyles).toMatch(/\.topbar-context-copy small\s*\{[^{}]*display:\s*block/)
    expect(topbarSource).toContain('ref={mobile ? inspectorTriggerRef : undefined}')
    expect(topbarSource).toContain('ref={mobile ? undefined : inspectorTriggerRef}')
    expect(topbarSource).toContain('<WorkspaceMoreMenu')
    expect(moreMenuSource).toContain('<span>检查器</span>')
    expect(moreMenuSource).toContain('<span>命令面板</span>')
    expect(topbarSource).toContain('className="topbar-more-sheet"')
    expect(topbarSource).toContain('MOBILE_CHROME_QUERY')
    // 底栏也有「更多」工作区入口；窄屏顶栏触发器必须叫「更多操作」，避免两个同名按钮。
    expect(topbarSource).toContain("title={mobile ? '更多操作' : '更多'}")
    expect(topbarSource).toContain("aria-label={mobile ? '更多操作' : '更多'}")
    expect(topbarSource).toContain('title="更多操作"')
    expect(mobileStyles).toContain('.topbar-more-sheet')
  })

  it('keeps first-row items below the topbar content-box and inside the viewport width', () => {
    // 仓库没有 jsdom，用源码锁住「top >= content-box top」和「scrollWidth <= innerWidth」的结构：
    // 安全区只进 padding，第一行走文档流，禁止负 margin / 绝对定位把子项拽进 padding；
    // 外壳裁横向溢出，次要按钮和 30px 图标保证 320px 也不撑开。
    const topbarStart = mobileStyles.indexOf('\n  .topbar {')
    const topbarBlock = topbarStart < 0 ? '' : mobileStyles.slice(topbarStart, mobileStyles.indexOf('\n  }', topbarStart + 1))
    expect(topbarBlock).not.toMatch(/margin-top:\s*-/)
    expect(topbarBlock).not.toContain('position: absolute')
    expect(topbarBlock).not.toContain('transform:')

    const bodyTopbarStart = mobileStyles.indexOf('body .topbar {')
    const bodyTopbarBlock = bodyTopbarStart < 0 ? '' : mobileStyles.slice(bodyTopbarStart, mobileStyles.indexOf('\n  }', bodyTopbarStart))
    // 顶部安全区统一由覆盖手机/平板的 body 规则承担，不再要求早期规则重复声明。
    expect(bodyTopbarBlock).toContain('padding-top: calc(var(--apple-space-2) + max(var(--apple-safe-area-top), env(safe-area-inset-top, 0px)))')
    expect(bodyTopbarBlock).toContain('var(--apple-safe-area-top)')
    expect(bodyTopbarBlock).toContain('env(safe-area-inset-top')

    expect(mobileStyles).toMatch(/\.topbar > \.topbar-context\s*\{[^{}]*flex:\s*1\s+0\s+(?:30px|max-content)/)
    expect(mobileStyles).toMatch(/\.topbar-actions\s*\{[^{}]*flex-wrap:\s*nowrap/)
    expect(mediaBlock(shellStyles, '(max-width: 1023px)')).toMatch(
      /\.topbar-activity-rail\s*\{[\s\S]*flex:\s*none/,
    )
    expect(mobileStyles).toMatch(/\.app-shell\s*\{[^{}]*overflow-x:\s*hidden/)
    expect(mobileStyles).toMatch(/\.topbar-actions \[data-mobile-secondary-action\]\s*\{[^{}]*display:\s*none/)
  })

  it('keeps the narrow more menu as a bottom sheet and the 781-1023 topbar on two rows', () => {
    expect(topbarSource).toContain('DialogPortal')
    expect(topbarSource).toContain('NativeSheet')
    expect(topbarSource).toContain('className="topbar-more-sheet"')
    expect(topbarSource).toContain('MOBILE_CHROME_QUERY')
    // 关闭和焦点恢复交给公共 Sheet/Dialog，移动与桌面入口仍保持不同容器。
    expect(topbarSource).toMatch(/\{mobile \? \([\s\S]*<NativeSheet[\s\S]*active=\{moreOpen\}/)
    expect(topbarSource).toContain("resolveRestoreFocusTarget={() => moreAnchorRef.current?.querySelector('button') ?? null}")
    expect(topbarSource).toContain('<NativeDialog className="topbar-more-dialog"')
    expect(topbarSource).toContain('onClose={() => setMoreOpen(false)}')
    expect(mobileStyles).toContain('.topbar-more-sheet')
    expect(mobileStyles).toContain(':not(.mobile-more-sheet):not(.topbar-more-sheet)')
    expect(mobileStyles).toContain(':not(.mobile-more-sheet-overlay):not(.topbar-more-sheet-overlay)')

    expect(mobileStyles).toMatch(
      /@media \(max-width: 780px\), \(max-width: 1023px\) and \(max-height: 520px\)[\s\S]*\.mobile-nav \{[\s\S]*display:\s*flex/,
    )

    const tabletTopbar = mediaBlock(mobileStyles, '(max-width: 1023px)')
    expect(tabletTopbar).toMatch(/\.topbar\s*\{[\s\S]*display:\s*flex;[\s\S]*flex-wrap:\s*wrap/)
    expect(tabletTopbar).toMatch(/\.topbar \.quote-widget\s*\{[\s\S]*order:\s*1/)
    expect(tabletTopbar).toMatch(/\.topbar-context \.workspace-identity-icon\s*\{[\s\S]*width:\s*30px/)
    expect(tabletTopbar).toMatch(/\.topbar-actions \[data-mobile-secondary-action\]\s*\{[\s\S]*display:\s*none/)
    expect(tabletTopbar).not.toContain('.mobile-nav')

    expect(environmentSource).toContain("export const MOBILE_CHROME_QUERY = '(max-width: 1023px)'")
    expect(environmentSource).toContain('export const MOBILE_TAB_BAR_QUERY')
    expect(environmentSource).toContain('export function useMobileTabBarLayout()')
    expect(mobileStyles).toContain(':not(.command-palette-overlay)')
    expect(mobileStyles).toContain(':not(.command-palette-dialog)')
    expect(mobileStyles).toMatch(
      /body \.material-library-dialog-overlay,\s*body \.result-fullscreen,\s*body \.quote-manager-overlay,\s*body \.system-settings-overlay,\s*body \.command-palette-overlay,\s*body \.native-dialog-overlay\.command-palette-overlay,\s*body \[data-leave-workspace-chrome\]\s*\{[\s\S]*bottom:\s*calc\(var\(--mobile-nav-height\) \+ max\(var\(--apple-space-2\)/,
    )
    const chromeSheet = mediaBlock(mobileStyles, '(max-width: 1023px)', true)
    expect(chromeSheet).toContain('.topbar-more-sheet')
    expect(chromeSheet).not.toContain('.mobile-nav')
    // 桌面桥接限定精细指针；搜索使用桌面宽度查询的末段。
    const desktopBridge = mediaBlock(shellStyles, '(min-width: 1024px) and (pointer: fine)')
    expect(desktopBridge).toContain('.topbar-activity-rail .action-counter-widget')
    expect(desktopBridge).toContain('.topbar-activity-rail .action-counter-trigger')
    expect(topbarSource).toContain('topbar-search-action')
    expect(mediaBlock(shellStyles, '(min-width: 1024px)', true)).toMatch(/\.topbar-actions > \.topbar-search-action\s*\{[\s\S]*display:\s*none/)
  })
})
