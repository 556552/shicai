import { useEffect, useState } from 'react'
import { loadDeferredModule } from '../ui/deferredModule'
import { preloadWorkspaceModule } from './workspaceRegistry'

export type GeneratorWorkspaceModule = Pick<typeof import('./generatorInspector'), 'GeneratorInspector' | 'GeneratorSourcePicker' | 'GeneratorWorkspaceOverview'>

let resolvedWorkspace: GeneratorWorkspaceModule | null = null

/** 设置、检查器和范围弹窗共享加载结果，重试后一起恢复。 */
export function useGeneratorWorkspaceModule(active: boolean) {
  const [workspace, setWorkspace] = useState(() => resolvedWorkspace)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(false)

  useEffect(() => {
    if (!active || workspace) return
    let current = true
    const pending = resolvedWorkspace ? Promise.resolve(resolvedWorkspace) : retry
      ? loadDeferredModule(() => import('./generatorInspector?retry'))
      : preloadWorkspaceModule('generator') as Promise<GeneratorWorkspaceModule>
    void pending.then((loaded) => {
      resolvedWorkspace = loaded
      if (current) setWorkspace(loaded)
    }, () => { if (current) setFailed(true) })
    return () => { current = false }
  }, [active, retry, workspace])

  return {
    workspace,
    failed: !workspace && failed,
    onRetry: failed && !retry ? () => { setFailed(false); setRetry(true) } : undefined,
  }
}

export type GeneratorWorkspaceLoad = ReturnType<typeof useGeneratorWorkspaceModule>