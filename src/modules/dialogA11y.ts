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
  '.apple-widget-preview-dialog',
  '.spider-verse-showcase-overlay',
]

export type DialogA11yOptions = {
  active: boolean
  activeKey: string
  onEscape?: (root: HTMLElement) => void
  resolveRestoreFocusTarget?: (root: HTMLElement, previousActive: HTMLElement | null) => HTMLElement | null | undefined
  rootSelectors?: string[]
}

export function useDialogA11y({
  active,
  activeKey,
  onEscape,
  resolveRestoreFocusTarget,
  rootSelectors = DEFAULT_DIALOG_ROOT_SELECTORS,
}: DialogA11yOptions) {
  const selectorsKey = rootSelectors.join(',')

  useEffect(() => {
    if (!active) return

    const root = findTopDialogRoot(rootSelectors)
    if (!root) return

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
      if (document.querySelector('.native-context-menu')) return
      // 中文注释：焦点已在弹层内（嵌套弹层关闭回落、内容重挂载）时不抢占，避免把用户拽回首个控件。
      if (root.contains(document.activeElement)) return
      const focusables = focusableElements(root)
      const target = focusables.find((element) => element.hasAttribute('data-dialog-autofocus')) ?? focusables[0] ?? root
      target.focus({ preventScroll: true })
    }, 0)

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (!document.contains(root)) return
      // 中文注释：局部全屏等嵌套弹层出现后，宿主弹层不再处理 Escape 与 Tab。
      if (findTopDialogRoot(rootSelectors) !== root) return
      // A nested menu is a temporary focus scope and handles Escape/Tab itself.
      if (document.querySelector('.native-context-menu')) return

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
        const topRoot = findTopDialogRoot(rootSelectors)
        if ((topRoot && !topRoot.contains(restoreFocusTarget)) || !canRestoreFocus(restoreFocusTarget)) return
        restoreFocusTarget.focus({ preventScroll: true })
      })
    }
  }, [active, activeKey, onEscape, resolveRestoreFocusTarget, rootSelectors, selectorsKey])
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

function findTopDialogRoot(rootSelectors: string[]) {
  const roots = rootSelectors.flatMap((selector) =>
    Array.from(document.querySelectorAll<HTMLElement>(selector)),
  )
  return roots.sort((left, right) => {
    const leftIndex = Number(window.getComputedStyle(left).zIndex) || 0
    const rightIndex = Number(window.getComputedStyle(right).zIndex) || 0
    if (leftIndex !== rightIndex) return leftIndex - rightIndex
    return left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
  }).at(-1) ?? null
}

function isolateDialogBackground(root: HTMLElement) {
  const parent = root.parentElement
  if (!parent) return () => undefined

  const siblings = Array.from(parent.children).filter(
    (element): element is HTMLElement => element instanceof HTMLElement && element !== root,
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
