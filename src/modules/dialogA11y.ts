import { useEffect } from 'react'
import { focusableElements } from './appSupport'

export const DEFAULT_DIALOG_ROOT_SELECTORS = [
  '[data-dialog-root]',
  '.confirm-overlay',
  '.document-import-overlay',
  '.import-report-overlay',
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

  useEffect(() => {
    if (!active) return

    const root = findTopDialogRoot(rootSelectors, skipManagedNative)
    if (!root) return
    if (constrainToRef && root !== constrainToRef.current) return

    const restoreSiblings = isolateDialogBackground(root)
    const previousOverflow = document.body.style.overflow
    const previousTabIndex = root.getAttribute('tabindex')
    const hadTabIndex = root.hasAttribute('tabindex')
    const previousActive = document.activeElement instanceof HTMLElement && !root.contains(document.activeElement)
      ? document.activeElement
      : null

    root.setAttribute('tabindex', previousTabIndex ?? '-1')
    document.body.style.overflow = 'hidden'

    window.setTimeout(() => {
      if (!document.contains(root)) return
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

      if (event.key === 'Escape' && !event.isComposing) {
        if (root.dataset.dialogBusy === 'true') return
        event.preventDefault()
        event.stopPropagation()
        onEscape?.(root)
        return
      }

      if (event.key !== 'Tab') return
      const currentFocusables = focusableElements(root)
      if (!currentFocusables.length) {
        event.preventDefault()
        root.focus({ preventScroll: true })
        return
      }

      const first = currentFocusables[0]
      const last = currentFocusables[currentFocusables.length - 1]
      if (!root.contains(document.activeElement)) {
        event.preventDefault()
        first.focus({ preventScroll: true })
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus({ preventScroll: true })
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus({ preventScroll: true })
      } else {
        const currentIndex = currentFocusables.indexOf(document.activeElement as HTMLElement)
        const direction = event.shiftKey ? -1 : 1
        const fallbackIndex = currentIndex < 0
          ? (event.shiftKey ? currentFocusables.length - 1 : 0)
          : (currentIndex + direction + currentFocusables.length) % currentFocusables.length
        const fallbackTarget = currentFocusables[fallbackIndex]
        // iOS WebKit 接硬件键盘时可能把按钮 Tab 到 body；保留原生顺序，只在下一帧确认逸出后兜底拉回。
        window.requestAnimationFrame(() => {
          if (document.contains(root) && !root.contains(document.activeElement)) {
            fallbackTarget?.focus({ preventScroll: true })
          }
        })
      }
    }

    document.addEventListener('keydown', handleDialogKeyDown, true)

    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown, true)
      document.body.style.overflow = previousOverflow
      if (hadTabIndex) root.setAttribute('tabindex', previousTabIndex ?? '')
      else root.removeAttribute('tabindex')
      restoreSiblings()
      const customRestoreFocusTarget = resolveRestoreFocusTarget?.(root, previousActive)
      if (customRestoreFocusTarget === undefined) {
        if (canRestoreFocus(previousActive)) previousActive.focus({ preventScroll: true })
        return
      }
      window.requestAnimationFrame(() => {
        const restoreFocusTarget = resolveRestoreFocusTarget?.(root, previousActive) ?? customRestoreFocusTarget
        // 中文注释：仍有弹层在栈顶时，只要恢复目标就在该弹层内（宿主弹层里的触发按钮）就照常回落。
        const topRoot = findTopDialogRoot(rootSelectors, skipManagedNative)
        if ((topRoot && !topRoot.contains(restoreFocusTarget)) || !canRestoreFocus(restoreFocusTarget)) return
        restoreFocusTarget.focus({ preventScroll: true })
      })
    }
  }, [active, activeKey, constrainToRef, onEscape, resolveRestoreFocusTarget, rootSelectors, selectorsKey, skipManagedNative])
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

function findTopDialogRoot(rootSelectors: string[], skipManagedNative = false) {
  const roots = rootSelectors.flatMap((selector) =>
    Array.from(document.querySelectorAll<HTMLElement>(selector)),
  ).filter((element, index, list) => list.indexOf(element) === index)
  const topRoot = roots.map((element) => ({
    element,
    zIndex: Number(window.getComputedStyle(element).zIndex) || 0,
  })).sort((left, right) => {
    if (left.zIndex !== right.zIndex) return left.zIndex - right.zIndex
    return left.element.compareDocumentPosition(right.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
  }).at(-1)?.element ?? null
  // NativeDialog / NativeSheet 自管当前焦点域；全局控制器此时必须暂停，不能退回隔离下一层弹窗。
  return skipManagedNative && topRoot && isManagedNativeRoot(topRoot) ? null : topRoot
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
    (element): element is HTMLElement => element instanceof HTMLElement
      && element !== root
      // Portal 菜单打开时是宿主弹层的临时焦点域；退场后恢复为普通背景节点。
      && !(element.classList.contains('native-context-menu') && !element.classList.contains('closing')),
  )
  const records = siblings.map((element) => ({
    ariaHidden: element.getAttribute('aria-hidden'),
    element,
    hadAriaHidden: element.hasAttribute('aria-hidden'),
    hadInert: element.hasAttribute('inert'),
  }))

  for (const { element } of records) {
    element.setAttribute('aria-hidden', 'true')
    element.setAttribute('inert', '')
  }

  return () => {
    for (const record of records) {
      if (record.hadAriaHidden) record.element.setAttribute('aria-hidden', record.ariaHidden ?? '')
      else record.element.removeAttribute('aria-hidden')
      if (!record.hadInert) record.element.removeAttribute('inert')
    }
  }
}
