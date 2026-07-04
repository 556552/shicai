import { useEffect } from 'react'
import { focusableElements } from './appSupport'

export const DEFAULT_DIALOG_ROOT_SELECTORS = [
  '.confirm-overlay',
  '.document-import-overlay',
  '.import-report-overlay',
  '.material-detail-overlay',
  '.material-library-dialog-overlay',
  '.material-editor-overlay',
  '.quote-manager-overlay',
  '.memory-study-overlay',
  '.image-viewer-overlay',
  '.result-fullscreen',
  '.background-library-backdrop',
  '.system-settings-overlay',
  '.native-dialog-overlay',
  '.native-sheet-overlay',
]

export type DialogA11yOptions = {
  active: boolean
  activeKey: string
  onEscape?: (root: HTMLElement) => void
  rootSelectors?: string[]
}

// 中文注释：是什么：useDialogA11y 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useDialogA11y 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useDialogA11y({
  active,
  activeKey,
  onEscape,
  rootSelectors = DEFAULT_DIALOG_ROOT_SELECTORS,
}: DialogA11yOptions) {
  const selectorsKey = rootSelectors.join(',')

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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

    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    window.setTimeout(() => {
      if (!document.contains(root)) return
      const target = focusableElements(root)[0] ?? root
      target.focus({ preventScroll: true })
    }, 0)

    // 中文注释：是什么：handleDialogKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleDialogKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (!document.contains(root)) return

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

    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown, true)
      document.body.style.overflow = previousOverflow
      if (hadTabIndex) root.setAttribute('tabindex', previousTabIndex ?? '')
      else root.removeAttribute('tabindex')
      restoreSiblings()
      if (previousActive && document.contains(previousActive) && !previousActive.closest('[inert]')) {
        previousActive.focus({ preventScroll: true })
      }
    }
  }, [active, activeKey, onEscape, rootSelectors, selectorsKey])
}

// 中文注释：是什么：findTopDialogRoot 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 findTopDialogRoot 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function findTopDialogRoot(rootSelectors: string[]) {
  // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const roots = rootSelectors.flatMap((selector) =>
    Array.from(document.querySelectorAll<HTMLElement>(selector)),
  )
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return roots.sort((left, right) => {
    const leftIndex = Number(window.getComputedStyle(left).zIndex) || 0
    const rightIndex = Number(window.getComputedStyle(right).zIndex) || 0
    if (leftIndex !== rightIndex) return leftIndex - rightIndex
    return left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
  }).at(-1) ?? null
}

// 中文注释：是什么：isolateDialogBackground 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isolateDialogBackground 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isolateDialogBackground(root: HTMLElement) {
  const parent = root.parentElement
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (!parent) return () => undefined

  const siblings = Array.from(parent.children).filter(
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    (element): element is HTMLElement => element instanceof HTMLElement && element !== root,
  )
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return () => {
    for (const record of records) {
      if (record.hadAriaHidden) record.element.setAttribute('aria-hidden', record.ariaHidden ?? '')
      else record.element.removeAttribute('aria-hidden')
      if (!record.hadInert) record.element.removeAttribute('inert')
    }
  }
}
