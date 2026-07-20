import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AUTOMATION_TASK_ORDER,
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

const AUTOMATION_STORAGE_KEY = 'random-token-studio-automation-center'
const AUTOMATION_TICK_MS = 30_000

export type AutomationTaskRunner = (task: AutomationTaskConfig) => Promise<string | void>

function readAutomationState(): AutomationState {
  if (typeof window === 'undefined') return createDefaultAutomationState()
  try {
    return normalizeAutomationState(JSON.parse(window.localStorage.getItem(AUTOMATION_STORAGE_KEY) || 'null'))
  } catch {
    return createDefaultAutomationState()
  }
}

function writeAutomationState(state: AutomationState) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(AUTOMATION_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 自动化设置只影响本机调度，持久化失败不阻断当前任务执行。
  }
}

function nextRunAt(task: AutomationTaskConfig, from = new Date()) {
  if (isEventAutomationTask(task.kind)) return null
  return new Date(from.getTime() + Math.max(1, task.intervalMinutes) * 60_000).toISOString()
}

function isDue(task: AutomationTaskConfig, now: number) {
  if (!task.enabled || isEventAutomationTask(task.kind)) return false
  if (!task.nextRunAt) return true
  const time = Date.parse(task.nextRunAt)
  return Number.isFinite(time) && time <= now
}

export function useAutomationCenter(
  statusOk: boolean,
  runner: AutomationTaskRunner,
  onNotify: (message: string) => void,
) {
  const [state, setState] = useState<AutomationState>(readAutomationState)
  const stateRef = useRef(state)
  const statusOkRef = useRef(statusOk)
  const runnerRef = useRef(runner)
  const notifyRef = useRef(onNotify)
  const runningRef = useRef<Set<AutomationTaskKind>>(new Set())

  useEffect(() => {
    stateRef.current = state
    writeAutomationState(state)
  }, [state])

  useEffect(() => {
    statusOkRef.current = statusOk
    runnerRef.current = runner
    notifyRef.current = onNotify
  }, [onNotify, runner, statusOk])

  const updateTask = useCallback((kind: AutomationTaskKind, patch: AutomationTaskPatch) => {
    setState((current) => {
      const currentTask = current.tasks[kind]
      const next = normalizeAutomationTask(kind, { ...currentTask, ...patch })
      const intervalChanged = currentTask.intervalMinutes !== next.intervalMinutes
      if (next.enabled && (!next.nextRunAt || intervalChanged) && !isEventAutomationTask(kind)) {
        next.nextRunAt = nextRunAt(next)
      }
      return {
        version: 1,
        tasks: { ...current.tasks, [kind]: next },
      }
    })
  }, [])

  const patchTask = useCallback((kind: AutomationTaskKind, patch: AutomationTaskPatch) => {
    setState((current) => ({
      version: 1,
      tasks: {
        ...current.tasks,
        [kind]: normalizeAutomationTask(kind, { ...current.tasks[kind], ...patch }),
      },
    }))
  }, [])

  const runNow = useCallback(async (kind: AutomationTaskKind) => {
    const task = stateRef.current.tasks[kind]
    if (!task || runningRef.current.has(kind)) return false
    if (!statusOkRef.current) {
      const message = `${LIBRARY_NOT_READY}，自动化任务未执行`
      patchTask(kind, {
        lastRunAt: new Date().toISOString(),
        lastStatus: 'error',
        lastMessage: message,
        nextRunAt: nextRunAt(task),
      })
      notifyRef.current(message)
      return false
    }

    runningRef.current.add(kind)
    patchTask(kind, { lastStatus: 'running', lastMessage: '正在执行' })
    try {
      const message = await runnerRef.current(task)
      const successMessage = message || '自动化任务已完成'
      patchTask(kind, {
        lastRunAt: new Date().toISOString(),
        lastStatus: 'success',
        lastMessage: successMessage,
        nextRunAt: nextRunAt(task),
      })
      notifyRef.current(successMessage)
      return true
    } catch (error) {
      const message = errorMessage(error)
      patchTask(kind, {
        lastRunAt: new Date().toISOString(),
        lastStatus: 'error',
        lastMessage: message,
        nextRunAt: nextRunAt(task),
      })
      notifyRef.current(message)
      return false
    } finally {
      runningRef.current.delete(kind)
    }
  }, [patchTask])

  const isEnabled = useCallback((kind: AutomationTaskKind) => {
    return Boolean(stateRef.current.tasks[kind]?.enabled)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const tick = () => {
      if (!statusOkRef.current) return
      const now = Date.now()
      const dueKind = AUTOMATION_TASK_ORDER.find((kind) => isDue(stateRef.current.tasks[kind], now))
      if (dueKind) void runNow(dueKind)
    }
    const warmup = window.setTimeout(tick, 2000)
    const timer = window.setInterval(tick, AUTOMATION_TICK_MS)
    return () => {
      window.clearTimeout(warmup)
      window.clearInterval(timer)
    }
  }, [runNow])

  return useMemo(() => ({
    tasks: state.tasks,
    updateTask,
    runNow,
    isEnabled,
  }), [isEnabled, runNow, state.tasks, updateTask])
}
