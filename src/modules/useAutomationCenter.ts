import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createDefaultAutomationState,
  isEventAutomationTask,
  normalizeAutomationState,
  normalizeAutomationTask,
  type AutomationState,
  type AutomationTaskConfig,
  type AutomationTaskKind,
  type AutomationTaskPatch,
} from './automationTypes'
import { LIBRARY_NOT_READY } from './readinessCopy'
import { errorMessage } from './appSupport'
import { automationBackend } from './backendHooks'
import { createVisibleFallbackCoordinator } from './useAppResourceRefresh'
import { CHANGE_EVENTS_FALLBACK_POLL_MS, subscribeServerChanges } from '../serverEvents'

const AUTOMATION_STORAGE_KEY = 'random-token-studio-automation-center'

export type AutomationTaskRunner = (task: AutomationTaskConfig) => Promise<string | void>

function readLegacyAutomationState(): AutomationState {
  if (typeof window === 'undefined') return createDefaultAutomationState()
  try {
    return normalizeAutomationState(JSON.parse(window.localStorage.getItem(AUTOMATION_STORAGE_KEY) || 'null'))
  } catch {
    return createDefaultAutomationState()
  }
}

function removeLegacyAutomationState() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(AUTOMATION_STORAGE_KEY)
  } catch {
    // 浏览器禁用本地存储时，服务端调度不受影响。
  }
}

function readLegacyBackupPolicy(): AutomationTaskPatch | null {
  if (typeof window === 'undefined') return null
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem('random-token-studio-backup-policy') || 'null')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null
    const source = saved as Record<string, unknown>
    if (!['enabled', 'frequencyHours', 'retentionCopies', 'includeMedia', 'verifyBeforeRestore']
      .some((key) => Object.prototype.hasOwnProperty.call(source, key))) return null
    return {
      enabled: source.enabled !== false,
      intervalMinutes: Math.max(60, Math.min(43200, Math.floor(Number(source.frequencyHours) || 24) * 60)),
      backupRetentionCount: Math.max(1, Math.min(100, Math.floor(Number(source.retentionCopies) || 7))),
      backupIncludeMedia: source.includeMedia !== false,
      backupPreviewBeforeRestore: source.verifyBeforeRestore !== false,
    }
  } catch {
    return null
  }
}

function removeLegacyBackupPolicy() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem('random-token-studio-backup-policy')
  } catch {
    // 迁移清理失败只会导致下次再次提交同一份幂等配置。
  }
}

export function useAutomationCenter(
  statusOk: boolean,
  _runner: AutomationTaskRunner,
  onNotify: (message: string) => void,
) {
  const [state, setState] = useState<AutomationState>(createDefaultAutomationState)
  const stateRef = useRef(state)
  const statusOkRef = useRef(statusOk)
  const notifyRef = useRef(onNotify)
  const runningRef = useRef<Set<AutomationTaskKind>>(new Set())
  const mutationVersionRef = useRef<Record<string, number>>({})

  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    statusOkRef.current = statusOk
    notifyRef.current = onNotify
  }, [onNotify, statusOk])

  const refreshState = useCallback(async () => {
    const loaded = await automationBackend.loadState()
    setState(normalizeAutomationState(loaded))
    return loaded
  }, [])

  useEffect(() => {
    if (!statusOk) return
    let cancelled = false
    const initialize = async () => {
      try {
        let loaded = await automationBackend.loadState()
        if (!loaded.initialized) {
          // 中文注释：首次升级只在服务端尚无配置时迁移旧 localStorage；多端同时打开时由 INSERT IGNORE 保证先到者生效。
          loaded = await automationBackend.initializeState(readLegacyAutomationState())
        }
        const legacyBackupPolicy = readLegacyBackupPolicy()
        if (legacyBackupPolicy) {
          loaded = await automationBackend.updateTask('backup', legacyBackupPolicy)
          removeLegacyBackupPolicy()
        }
        if (cancelled) return
        removeLegacyAutomationState()
        setState(normalizeAutomationState(loaded))
      } catch (error) {
        if (!cancelled) notifyRef.current(`自动化配置加载失败：${errorMessage(error)}`)
      }
    }
    void initialize()
    const unsubscribe = subscribeServerChanges(['automation'], () => {
      void refreshState().catch(() => undefined)
    })
    // 中文注释：兜底轮询只在页面可见时发请求，后台标签页跳过并在切回前台时补一次，避免长期挂着的窗口空转拉状态。
    const fallbackCoordinator = createVisibleFallbackCoordinator(
      () => document.visibilityState === 'visible',
      () => { void refreshState().catch(() => undefined) },
    )
    const timer = window.setInterval(fallbackCoordinator.onTick, CHANGE_EVENTS_FALLBACK_POLL_MS)
    document.addEventListener('visibilitychange', fallbackCoordinator.onVisibilityChange)
    return () => {
      cancelled = true
      unsubscribe()
      document.removeEventListener('visibilitychange', fallbackCoordinator.onVisibilityChange)
      window.clearInterval(timer)
    }
  }, [refreshState, statusOk])

  const updateTask = useCallback((kind: AutomationTaskKind, patch: AutomationTaskPatch) => {
    const mutationVersion = (mutationVersionRef.current[kind] ?? 0) + 1
    mutationVersionRef.current[kind] = mutationVersion
    setState((current) => {
      const currentTask = current.tasks[kind]
      const next = normalizeAutomationTask(kind, { ...currentTask, ...patch })
      return {
        version: 1,
        tasks: { ...current.tasks, [kind]: next },
      }
    })
    void automationBackend.updateTask(kind, patch)
      .then((loaded) => {
        if (mutationVersionRef.current[kind] === mutationVersion) {
          setState(normalizeAutomationState(loaded))
        }
      })
      .catch((error) => {
        notifyRef.current(`自动化配置保存失败：${errorMessage(error)}`)
        if (mutationVersionRef.current[kind] === mutationVersion) {
          void refreshState().catch(() => undefined)
        }
      })
  }, [refreshState])

  const patchTask = useCallback((kind: AutomationTaskKind, patch: Partial<AutomationTaskConfig>) => {
    setState((current) => ({
      version: 1,
      tasks: { ...current.tasks, [kind]: normalizeAutomationTask(kind, { ...current.tasks[kind], ...patch }) },
    }))
  }, [])

  const runNow = useCallback(async (kind: AutomationTaskKind) => {
    const task = stateRef.current.tasks[kind]
    if (!task || runningRef.current.has(kind)) return false
    if (!statusOkRef.current) {
      const message = `${LIBRARY_NOT_READY}，自动化任务未执行`
      notifyRef.current(message)
      return false
    }

    runningRef.current.add(kind)
    patchTask(kind, { lastStatus: 'queued', lastMessage: '正在提交服务端执行队列' })
    try {
      const result = await automationBackend.runTask(kind)
      setState(normalizeAutomationState(result.state))
      notifyRef.current(result.message)
      return true
    } catch (error) {
      const message = errorMessage(error)
      void refreshState().catch(() => undefined)
      notifyRef.current(message)
      return false
    } finally {
      runningRef.current.delete(kind)
    }
  }, [patchTask, refreshState])

  const isEnabled = useCallback((kind: AutomationTaskKind) => {
    // 导入完成事件由服务端游标检测，禁止旧页面监听器重复入队。
    if (isEventAutomationTask(kind)) return false
    return Boolean(stateRef.current.tasks[kind]?.enabled)
  }, [])

  return useMemo(() => ({
    tasks: state.tasks,
    updateTask,
    runNow,
    isEnabled,
  }), [isEnabled, runNow, state.tasks, updateTask])
}
