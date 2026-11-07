import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { attachPreviewExtensionBridge, createPreviewExtensionBridge } from './previewExtensionBridge'
import type { ResultMarkStore } from './resultFullscreenMarking'

/** 控制区独立订阅，标记一项只刷新对应卡片和此处的进度。 */
export function usePreviewExtensionControl({ store, count }: { store: ResultMarkStore; count: number }) {
  const bridge = useMemo(() => createPreviewExtensionBridge({ store, count }), [store, count])
  const state = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot, bridge.getSnapshot)
  useEffect(() => attachPreviewExtensionBridge(bridge), [bridge])
  return { state, pause: bridge.pause, resume: bridge.resume, disconnect: bridge.disconnect }
}