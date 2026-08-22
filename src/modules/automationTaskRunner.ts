import { LIBRARY_NOT_READY_NOTICE } from './readinessCopy'
import { mobileViewForWorkspace } from './appRuntime'
import type {
  AppData,
  HistoryQueryPayload,
  InvalidationMutationResult,
  MobileView,
} from './appSupport'
import type { AutomationTaskConfig } from './automationTypes'
import type { WorkspaceModule } from './workspaceRegistry'

type AutomationTaskRunnerOptions = {
  actions: {
    applyAutoTagRules: () => Promise<boolean>
    clearResultMedia: () => void
    exportBackup: () => Promise<unknown>
    generate: () => Promise<unknown>
    openDocumentImport: () => void
    runMediaConsistencyCheck: () => Promise<unknown>
  }
  data: AppData | null
  history: {
    clear: (query: HistoryQueryPayload) => Promise<InvalidationMutationResult>
    query: HistoryQueryPayload
  }
  runtime: {
    applyData: (next: AppData | null | undefined) => unknown
    busy: boolean
    runAction: (action: () => Promise<void>) => Promise<unknown>
    selectGroup: (groupId: number) => Promise<boolean>
    setMemoryNotice: (message: string) => void
    setMobileView: (view: MobileView) => void
    setNotice: (message: string) => void
    setResultSource: (source: null) => void
    statusOk: boolean
    updateWorkspaceModule: (module: WorkspaceModule) => void
  }
}

function retentionBeforeDate(retentionDays: number) {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - Math.max(1, Math.floor(retentionDays)))
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** 中文注释：自动化只编排已有领域动作，不在调度层重复实现业务逻辑。 */
export function createAutomationTaskRunner({
  actions,
  data,
  history,
  runtime,
}: AutomationTaskRunnerOptions) {
  return async function runAutomationTask(task: AutomationTaskConfig) {
    if (runtime.busy) return '当前正在执行其他操作，本轮自动化已跳过'
    if (!runtime.statusOk) throw new Error(LIBRARY_NOT_READY_NOTICE)

    if (task.kind === 'generate') {
      await actions.generate()
      return '已完成定时生成'
    }
    if (task.kind === 'backup') {
      await actions.exportBackup()
      return '已完成定时备份'
    }
    if (task.kind === 'history_cleanup') {
      const beforeDate = retentionBeforeDate(task.historyRetentionDays ?? 90)
      await runtime.runAction(async () => {
        const result = await history.clear({
          ...history.query,
          groupFilter: 'all',
          searchTerm: '',
          date: '',
          favoriteOnly: false,
          sortMode: 'oldest',
          beforeDate,
          offset: 0,
        })
        runtime.applyData(result.data)
        actions.clearResultMedia()
        runtime.setResultSource(null)
        runtime.setNotice(`已清理 ${beforeDate} 前的历史记录`)
      })
      return `已清理 ${beforeDate} 前的历史记录`
    }
    if (task.kind === 'media_check') {
      await actions.runMediaConsistencyCheck()
      return '已完成定时媒体巡检'
    }
    if (task.kind === 'memory_reminder') {
      const dueCount = data?.memory.dueReviews.length ?? 0
      const message = data?.memory.summary.notificationText || (dueCount ? `有 ${dueCount} 条复习到期` : '暂无到期复习')
      runtime.setMemoryNotice(message)
      if (dueCount > 0 || data?.memory.summary.shouldNotify) {
        runtime.updateWorkspaceModule('memory')
        runtime.setMobileView(mobileViewForWorkspace('memory'))
      }
      return message
    }
    if (task.kind === 'directory_import') {
      const targetGroupId = task.directoryTargetGroupId
      if (targetGroupId && data?.groups.some((group) => group.id === targetGroupId)) {
        await runtime.selectGroup(targetGroupId)
      }
      actions.openDocumentImport()
      runtime.updateWorkspaceModule('materials')
      runtime.setMobileView(mobileViewForWorkspace('materials'))
      const path = task.directoryPath?.trim()
      return path ? `已打开导入入口：${path}` : '已打开导入入口'
    }
    if (task.kind === 'post_import_rules') {
      const ok = await actions.applyAutoTagRules()
      if (!ok) throw new Error('自动打标签规则执行失败')
      return '已执行导入后自动规则'
    }
    return '自动化任务已完成'
  }
}

export type AutomationTaskRunner = ReturnType<typeof createAutomationTaskRunner>
