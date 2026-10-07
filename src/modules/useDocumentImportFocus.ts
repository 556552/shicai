import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { useFocusAfterStateUpdate } from './appRuntime'

type DocumentImportTriggerRegion = 'inspector' | 'main' | null

export type DocumentImportFocusOptions = {
  open: boolean
  setOpen: (open: boolean) => void
}

const DOCUMENT_IMPORT_FALLBACK_FOCUS_SELECTOR = [
  '.import-tasks-sheet [data-document-import-trigger]:not(:disabled)',
  '.workspace-module-page .native-action-button.primary:not(:disabled)',
  '.workspace-module-page .generate-button:not(:disabled)',
  '[data-workspace-page-title]',
  '[data-workspace-module]',
  '[data-app-focus-root]',
].join(', ')

/**
 * 中文注释：保存文档导入弹层的触发点与所在区域，关闭后恢复到仍可用的最近入口。
 * 触发按钮可能随工作区切换被卸载，因此恢复时会按原区域重新查找后备元素。
 */
export function useDocumentImportFocus({ open, setOpen }: DocumentImportFocusOptions) {
  const [initialFile, setInitialFile] = useState<File | undefined>()
  const triggerRef = useRef<HTMLElement | null>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  const triggerRegionRef = useRef<DocumentImportTriggerRegion>(null)
  const focusAfterStateUpdate = useFocusAfterStateUpdate()

  const openDialog = useCallback((event?: ReactMouseEvent<HTMLElement>) => {
    triggerRef.current = event?.currentTarget ?? (document.activeElement as HTMLElement | null)
    triggerRegionRef.current = triggerRef.current?.closest('.module-inspector')
      ? 'inspector'
      : triggerRef.current?.closest('.workspace-module-page') ? 'main' : null
    setOpen(true)
  }, [setOpen])

  const openFile = useCallback((file: File) => { setInitialFile(file); openDialog() }, [openDialog])

  const resolveRestoreTarget = useCallback(() => {
    const trigger = triggerRef.current
    if (trigger?.isConnected && !trigger.matches(':disabled') && trigger.getClientRects().length) return trigger

    const triggerRegion = triggerRegionRef.current === 'inspector'
      ? '.module-inspector [data-document-import-trigger]'
      : triggerRegionRef.current === 'main'
        ? '.workspace-module-page [data-document-import-trigger]'
        : '.import-tasks-sheet [data-document-import-trigger]'
    const replacementTrigger = document.querySelector<HTMLElement>(`${triggerRegion}:not(:disabled)`)
    if (replacementTrigger?.getClientRects().length) return replacementTrigger
    return document.querySelector<HTMLElement>(DOCUMENT_IMPORT_FALLBACK_FOCUS_SELECTOR)
  }, [])

  const closeDialog = useCallback(() => {
    restoreRef.current = triggerRef.current
    setOpen(false)
    setInitialFile(undefined)
  }, [setOpen])

  useEffect(() => {
    if (open) return
    if (!restoreRef.current && !triggerRegionRef.current) return
    restoreRef.current = null
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => focusAfterStateUpdate(resolveRestoreTarget()))
    })
  }, [focusAfterStateUpdate, open, resolveRestoreTarget])

  return {
    initialFile,
    actions: {
      open: openDialog,
      openFile,
      close: closeDialog,
    },
    focus: {
      resolveRestoreTarget,
    },
  }
}

export type DocumentImportFocus = ReturnType<typeof useDocumentImportFocus>


/** 文件保存的显式解析复用已有导入流程；取消挂载时不启动迟到的读取。 */
export function useInitialDocumentFile(file: File | undefined, onLoad: (file: File) => Promise<void>) {
  const load = useEffectEvent(onLoad)
  useEffect(() => {
    if (!file) return
    let cancelled = false
    void Promise.resolve().then(() => { if (!cancelled) void load(file) })
    return () => { cancelled = true }
  }, [file])
}
