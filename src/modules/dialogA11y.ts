import { useEffect, useState } from 'react'
import { useStableEvent } from './useAppEnvironment'
import { focusableElements } from './appSupport'

export const DEFAULT_DIALOG_ROOT_SELECTORS = [
  '[data-dialog-root]',
  '.confirm-overlay',
  '.document-import-overlay',
  '.material-detail-overlay',
  '.material-library-dialog-overlay',
  '.material-editor-overlay',
  '.quote-manager-overlay',
  '.memory-study-overlay',
  '.image-viewer-overlay',
  '.markdown-image-viewer',
  '[data-mermaid-fullscreen]',
  '.result-fullscreen',
  '.background-library-backdrop',
  '.system-settings-overlay',
  '.native-dialog-overlay',
  '.native-dialog',
  '.native-sheet-overlay',
  '.spider-verse-showcase-overlay',
]

export type DialogA11yOptions = {
  active: boolean
  activeKey: string
  onEscape?: (root: HTMLElement) => void
  resolveRestoreFocusTarget?: (root: HTMLElement, previousActive: HTMLElement | null) => HTMLElement | null | undefined
  rootSelectors?: string[]
  /** 为 true 时跳过 NativeDialog / NativeSheet 根节点，避免与组件内 scoped a11y 双重 trap。 */
  skipManagedNative?: boolean
  /** 只在栈顶正好是这个节点时接管，给 NativeDialog / NativeSheet 自管焦点用。 */
  constrainToRef?: { current: HTMLElement | null }
}

// 跨加载占位与原生弹窗接续同一入口；弱引用随对应 DOM 根节点释放。
const dialogRestoreTargets = new WeakMap<HTMLElement, HTMLElement | null>()

function resolveLoadingDialogOpener(target: HTMLElement) {
  // 重试按钮在切回加载态后已卸载，浏览器可能把焦点交给 body；仍从当前加载层接续原入口。
  const loadingOverlay = target.closest<HTMLElement>('.native-dialog-overlay')
    ?? (target === document.body ? findTopDialogRoot(DEFAULT_DIALOG_ROOT_SELECTORS) : null)
  if (!loadingOverlay?.querySelector('.deferred-dialog-loading')) return target
  const loadingPanel = loadingOverlay.querySelector<HTMLElement>('.native-dialog')
  return dialogRestoreTargets.get(loadingOverlay)
    ?? (loadingPanel ? dialogRestoreTargets.get(loadingPanel) : null)
    ?? target
}

export function useDialogA11y({
  active,
  activeKey,
  onEscape,
  resolveRestoreFocusTarget,
  rootSelectors = DEFAULT_DIALOG_ROOT_SELECTORS,
  skipManagedNative = false,
  constrainToRef,
}: DialogA11yOptions) {
  const selectorsKey = rootSelectors.join(',')
  const handleEscape = useStableEvent((root: HTMLElement) => onEscape?.(root))
  const resolveFocus = useStableEvent((root: HTMLElement, previous: HTMLElement | null) => resolveRestoreFocusTarget?.(root, previous))
  // 原生弹窗在子控件 autoFocus 提交前记录入口，重渲染和退场动画都保留这个入口。
  const [opener] = useState(() => constrainToRef && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
    ? resolveLoadingDialogOpener(document.activeElement) : null)

  useEffect(() => {
    if (!active) return

    const root = findTopDialogRoot(rootSelectors, skipManagedNative)
    if (!root) return
    if (constrainToRef && root !== constrainToRef.current) return

    const restoreSiblings = isolateDialogBackground(root)
    const restoreScroll = lockDialogScroll()
    const restoreViewport = fitDialogViewport(root)
    const previousTabIndex = root.getAttribute('tabindex')
    const hadTabIndex = root.hasAttribute('tabindex')
    // 同一弹层内容刷新时保留入口，嵌套层各自记录，避免刷新后把入口改成 null。
    if (!dialogRestoreTargets.has(root)) {
      dialogRestoreTargets.set(root, opener && !root.contains(opener) ? opener
        : document.activeElement instanceof HTMLElement && !root.contains(document.activeElement) ? document.activeElement : null)
    }
    const previousActive = dialogRestoreTargets.get(root) ?? null

    root.setAttribute('tabindex', previousTabIndex ?? '-1')

    const focusTimer = window.setTimeout(() => {
      if (!document.contains(root) || findTopDialogRoot(rootSelectors) !== root) return
      if (document.querySelector('.native-context-menu:not(.closing)')) return
      // 中文注释：焦点已在弹层内（嵌套弹层关闭回落、内容重挂载）时不抢占，避免把用户拽回首个控件。
      if (root.contains(document.activeElement)) return
      const focusables = focusableElements(root)
      const target = focusables.find((element) => element.hasAttribute('data-dialog-autofocus')) ?? focusables[0] ?? root
      target.focus({ preventScroll: true })
    }, 0)

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (!document.contains(root)) return
      // 中文注释：局部全屏等嵌套弹层出现后，宿主弹层不再处理 Escape 与 Tab。
      if (findTopDialogRoot(rootSelectors, skipManagedNative) !== root) return
      // A nested menu is a temporary focus scope and handles Escape/Tab itself.
      if (document.querySelector('.native-context-menu:not(.closing)')) return
      // inert 不保证立即移走已有焦点；退场时拦住紧接 Escape 的 Enter，避免误提交。
      if (root.inert || root.classList.contains('closing')) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      // WebKit 确认或取消输入法候选时可能只设置 229，不能将其作为弹窗快捷键。
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        if (root.dataset.dialogBusy === 'true') return
        // 局部编辑器先用 Escape 撤销草稿；退出编辑后再由弹层接管关闭。
        if (event.target instanceof Element && root.contains(event.target)
          && event.target.closest('[data-dialog-escape="local"]')) return
        // 搜索控件先处理 Escape 清空内容；空搜索再按 Escape 才关闭弹层。
        if (event.target instanceof HTMLInputElement && root.contains(event.target)
          && event.target.type === 'search' && event.target.value.length) return
        event.preventDefault()
        event.stopPropagation()
        handleEscape(root)
        return
      }

      if (event.key !== 'Tab') return
      const currentFocusables = dialogFocusables(root)
      if (!currentFocusables.length) {
        event.preventDefault()
        root.focus({ preventScroll: true })
        return
      }

      // WebKit 可能按系统设置跳过按钮；显式推进弹层焦点，避免中间控件直接 Tab 到浏览器工具栏。
      event.preventDefault()
      const currentIndex = currentFocusables.indexOf(document.activeElement as HTMLElement)
      const nextIndex = currentIndex < 0 ? (event.shiftKey ? currentFocusables.length - 1 : 0)
        : (currentIndex + (event.shiftKey ? -1 : 1) + currentFocusables.length) % currentFocusables.length
      // Tab 导航让浏览器滚入目标，避免长弹层中的焦点停在裁剪区外。
      currentFocusables[nextIndex].focus()
    }

    document.addEventListener('keydown', handleDialogKeyDown, true)

    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown, true)
      window.clearTimeout(focusTimer)
      restoreScroll()
      restoreViewport()
      if (hadTabIndex) root.setAttribute('tabindex', previousTabIndex ?? '')
      else root.removeAttribute('tabindex')
      restoreSiblings()
      window.requestAnimationFrame(() => {
        const restoreFocusTarget = resolveFocus(root, previousActive)
        const target = restoreFocusTarget === undefined ? previousActive : restoreFocusTarget
        // 仅向当前弹层或已恢复的工作区还焦点，避免嵌套弹层切换时抢焦点。
        const topRoot = findTopDialogRoot(rootSelectors)
        const current = document.activeElement
        // 非模态页面通过底栏主动离开时保留用户的新焦点，不能再跳回旧入口。
        if (root.hasAttribute('data-leave-workspace-chrome') && current instanceof HTMLElement
          && isWorkspaceChromeTarget(current) && canRestoreFocus(current)) return
        if (!canRestoreFocus(target) || (topRoot && !topRoot.contains(target)
          && !(topRoot.hasAttribute('data-leave-workspace-chrome') && isWorkspaceChromeTarget(target)))) return
        target.focus({ preventScroll: true })
      })
    }
  }, [active, activeKey, constrainToRef, handleEscape, opener, resolveFocus, rootSelectors, selectorsKey, skipManagedNative])
}

/**
 * NativeDialog / NativeSheet 专用：只在「自己就是栈顶」时接管 inert / 锁滚 / Escape，
 * 避免再抄一份 focus trap，也不和全局 useDialogA11y 抢同一个根节点。
 */
export function useScopedDialogA11y(
  rootRef: { current: HTMLElement | null },
  { active, activeKey, onEscape }: { active: boolean; activeKey: string; onEscape?: () => void },
) {
  useDialogA11y({
    active,
    activeKey,
    constrainToRef: rootRef,
    onEscape: () => onEscape?.(),
    rootSelectors: DEFAULT_DIALOG_ROOT_SELECTORS,
  })
}

/** 非模态页面与实际露出的工作区栏共用焦点顺序，覆盖区下的正文不参与 Tab。 */
function dialogFocusables(root: HTMLElement) {
  const content = focusableElements(root)
  if (!root.hasAttribute('data-leave-workspace-chrome')) return content
  const appRoot = document.getElementById('root')
  const topbar = appRoot?.querySelector<HTMLElement>('.topbar')
  const navigation = appRoot?.querySelector<HTMLElement>('.mobile-nav')
  return [...new Set([
    ...exposedChromeFocusables(topbar),
    ...content,
    ...exposedChromeFocusables(navigation),
  ])]
}

function exposedChromeFocusables(root: HTMLElement | null | undefined) {
  // 只在 Tab 时批量读取少量导航控件；CSS 可见不代表手机弹层下方的顶栏实际可操作。
  const controls = root ? focusableElements(root).map((element) => ({ element, rect: element.getBoundingClientRect() })) : []
  return controls.filter(({ element, rect }) => isExposedControl(element, rect)).map(({ element }) => element)
}

function isExposedControl(element: HTMLElement, rect: DOMRect) {
  const left = Math.max(0, rect.left), right = Math.min(window.innerWidth, rect.right)
  const top = Math.max(0, rect.top), bottom = Math.min(window.innerHeight, rect.bottom)
  return right > left && bottom > top && element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
}

function isWorkspaceChromeTarget(element: HTMLElement) {
  return Boolean(document.getElementById('root')?.contains(element) && element.closest('.topbar, .mobile-nav')
    && isExposedControl(element, element.getBoundingClientRect()))
}

function canRestoreFocus(element: HTMLElement | null): element is HTMLElement {
  return Boolean(
    element?.isConnected &&
    !element.closest('[inert]') &&
    !element.matches(':disabled') &&
    element.getAttribute('aria-hidden') !== 'true' &&
    element.getClientRects().length,
  )
}

function isManagedNativeRoot(element: HTMLElement) {
  return element.dataset.managedNative === 'true'
}

function fitDialogViewport(root: HTMLElement) {
  const viewport = window.visualViewport
  if (!viewport) return () => undefined
  let frame = 0
  const originals = new Map<HTMLElement, Map<string, [string, string]>>()
  const setStyle = (element: HTMLElement, property: string, value: string) => {
    let properties = originals.get(element)
    if (!properties) originals.set(element, properties = new Map<string, [string, string]>())
    if (!properties.has(property)) properties.set(property, [element.style.getPropertyValue(property), element.style.getPropertyPriority(property)])
    element.style.setProperty(property, value)
  }
  const clear = () => {
    // 保留可调整弹层原来的行内尺寸；键盘关闭或弹层卸载时逐项还原。
    for (const [element, properties] of originals) {
      for (const [property, [value, priority]] of properties) {
        if (value) element.style.setProperty(property, value, priority)
        else element.style.removeProperty(property)
      }
    }
    originals.clear()
  }
  const sync = () => {
    frame = 0
    // 移动键盘缩小 visualViewport，100dvh 仍可能保持布局视口高度；捏合缩放保留浏览器原生平移。
    // 保留工作区底栏的非模态页面也要避让键盘，收起后再恢复各自的底栏留白。
    if (viewport.scale !== 1 || viewport.height >= window.innerHeight - 1) {
      clear()
      return
    }
    setStyle(root, 'top', `${viewport.offsetTop}px`)
    setStyle(root, 'bottom', 'auto')
    setStyle(root, 'height', `${viewport.height}px`)
    // 网格自动行会沿用面板固定高度，导致 max-height:100% 仍撑出键盘视口；约束可用行高。
    setStyle(root, 'grid-template-rows', 'minmax(0, 1fr)')
    for (const panel of root.querySelectorAll<HTMLElement>(':scope > :is(.native-dialog, .native-sheet, .material-detail-dialog, .material-editor-dialog, .document-import-dialog, .import-report-dialog, .quote-manager, .memory-study-panel, .material-library-dialog, .confirm-dialog, .system-settings-dialog, .system-settings-drawer, .background-library-panel, .result-fullscreen-panel)')) {
      setStyle(panel, 'min-height', '0')
      setStyle(panel, 'max-height', '100%')
    }
  }
  const schedule = () => { if (!frame) frame = window.requestAnimationFrame(sync) }
  sync()
  viewport.addEventListener('resize', schedule)
  viewport.addEventListener('scroll', schedule)
  window.addEventListener('resize', schedule)
  return () => {
    window.cancelAnimationFrame(frame)
    viewport.removeEventListener('resize', schedule)
    viewport.removeEventListener('scroll', schedule)
    window.removeEventListener('resize', schedule)
    clear()
  }
}

function findTopDialogRoot(rootSelectors: string[], skipManagedNative = false) {
  const roots = rootSelectors.flatMap((selector) =>
    Array.from(document.querySelectorAll<HTMLElement>(selector)),
  // 常驻但未激活的 Sheet 不参与弹层栈；不要排除仅因背景隔离而 inert 的已打开弹窗。
  ).filter((element, index, list) => !element.hidden && list.indexOf(element) === index)
    .filter((element) => !element.classList.contains('native-dialog') || !element.parentElement?.closest('[data-managed-native="true"]'))
  const top = roots.map((element) => ({
    element,
    zIndex: Number(window.getComputedStyle(element).zIndex) || 0,
  })).sort((left, right) => {
    if (left.zIndex !== right.zIndex) return left.zIndex - right.zIndex
    return left.element.compareDocumentPosition(right.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
  }).at(-1)?.element ?? null
  // 全局控制器遇到自管弹窗应让出整层，不能退回父层并把新弹窗设为 inert。
  return top && skipManagedNative && isManagedNativeRoot(top) ? null : top
}

function isolateDialogBackground(root: HTMLElement) {
  // 中文注释：让出工作区顶栏/底栏的预览仍挂在 body。不能把 #root 标 inert / aria-hidden，
  // 否则露出来的「更多」和 Tab 对读屏与指针都不可用；若上一层 Sheet 残留了这两属性，这里一并清掉。
  if (root.hasAttribute('data-leave-workspace-chrome')) {
    const appRoot = document.getElementById('root')
    if (appRoot) {
      appRoot.removeAttribute('inert')
      if (appRoot.getAttribute('aria-hidden') === 'true') appRoot.removeAttribute('aria-hidden')
    }
    return () => undefined
  }
  const parent = root.parentElement
  if (!parent) return () => undefined

  const siblings = Array.from(parent.children).filter(
    // 活动菜单通过 Portal 挂在 body，仍属于当前弹层的临时焦点作用域。
    (element): element is HTMLElement => element instanceof HTMLElement && element !== root
      && !element.matches('.native-context-menu:not(.closing)'),
  )
  for (const element of siblings) {
    const existing = isolatedElements.get(element)
    if (existing) existing.count += 1
    else isolatedElements.set(element, {
      count: 1,
      ariaHidden: element.getAttribute('aria-hidden'),
      hadInert: element.hasAttribute('inert'),
    })
    element.setAttribute('aria-hidden', 'true')
    element.setAttribute('inert', '')
  }

  return () => {
    for (const element of siblings) {
      const record = isolatedElements.get(element)
      if (!record || --record.count > 0) continue
      if (record.ariaHidden !== null) element.setAttribute('aria-hidden', record.ariaHidden)
      else element.removeAttribute('aria-hidden')
      if (!record.hadInert) element.removeAttribute('inert')
      isolatedElements.delete(element)
    }
  }
}

// 嵌套弹窗共享背景隔离和滚动锁；最后一层释放时才恢复原始属性。
const isolatedElements = new WeakMap<HTMLElement, { count: number; ariaHidden: string | null; hadInert: boolean }>()
let scrollLocks = 0
let originalOverflow = ''
function lockDialogScroll() {
  if (scrollLocks++ === 0) originalOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  return () => {
    if (--scrollLocks === 0) document.body.style.overflow = originalOverflow
  }
}
