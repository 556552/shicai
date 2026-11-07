import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { createPreviewControlController } from './previewControlClient'
import type { ResultMarkStore } from './resultFullscreenMarking'

/** 放在独立的小控制面板中订阅，按键不触发整个结果列表重新渲染。 */
export function usePreviewKeyboardControl({ store, count, previewId }: { store: ResultMarkStore; count: number; previewId: string }) {
  const controller = useMemo(() => createPreviewControlController({ store, count, previewId }), [store, count, previewId])
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  useEffect(() => () => controller.stop(), [controller])
  return { state, pairing: state.pairing, start: controller.start, stop: controller.stop, pause: controller.pause, resume: controller.resume }
}