import { Brain } from 'lucide-react'
import { useMemo } from 'react'
import { NativeEmptyState } from '../ui/native'
import type {
  AppSettings,
  MaterialGroup,
  MemoryData,
  MemoryReview,
  MemorySummary,
} from './appSupport'
import {
  MemoryCurveCard,
  MemoryDueReviewPanel,
  MemoryFuturePanel,
  MemoryLeechPanel,
  MemoryProgressPanel,
  MemoryReviewStatsPanel,
  MemorySettingsPanel,
  MemorySummaryGrid,
  MemoryUpcomingPanel,
  useMemoryReviewOrder,
} from './memoryPanels'
import { WorkspaceIcon, WorkspaceModuleLoading, WorkspacePageOverview } from './workspaceIdentity'
import { LearningWorkspace } from './learningWorkspace'
import type { LearningStartSource } from './learningTypes'

export type MemoryWorkspaceProps = {
  data?: MemoryData
  settings: AppSettings | null
  groups: MaterialGroup[]
  tagOptions: string[]
  summary?: MemorySummary
  hasPlans: boolean
  leechReviews: MemoryReview[]
  actionNotice: string
  statusOk: boolean
  busy: boolean
  onRefresh: () => void | Promise<void>
  onPersistSettings: (partial: Partial<AppSettings>) => void | Promise<void>
  notificationChannel: 'web' | 'desktop'
  onRequestNotificationPermission: () => void | Promise<void>
  onSetNotificationEnabled: (enabled: boolean) => void | Promise<void>
  onSnoozeReminder: (minutes: number) => void | Promise<void>
  onBackfillMemory: () => void | Promise<void>
  onUndoLastReview: () => void | Promise<void>
  onExportReviews: () => void | Promise<void>
  onAdjustWeights: () => void | Promise<void>
  onBatchHandleLeeches: (action: 'postpone' | 'reset') => void | Promise<void>
  onLoadTimeline: (review: MemoryReview) => void | Promise<void>
  onDismissNotice: () => void
  onBeginReview: (review: MemoryReview) => void | Promise<void>
  onUpdateReview: (
    review: MemoryReview,
    status: Extract<MemoryReview['status'], 'postponed' | 'skipped'>,
  ) => void | Promise<void>
  pendingLearningSource?: LearningStartSource | null
  onConsumePendingLearningSource?: () => void
  resourcePending?: boolean
}

/** Owns memory-only presentation state so the application shell can load it on demand. */
export function MemoryWorkspace({
  data,
  settings,
  groups,
  tagOptions,
  summary,
  hasPlans,
  leechReviews,
  actionNotice,
  statusOk,
  busy,
  onRefresh,
  onPersistSettings,
  notificationChannel,
  onRequestNotificationPermission,
  onSetNotificationEnabled,
  onSnoozeReminder,
  onBackfillMemory,
  onUndoLastReview,
  onExportReviews,
  onAdjustWeights,
  onBatchHandleLeeches,
  onLoadTimeline,
  onDismissNotice,
  onBeginReview,
  onUpdateReview,
  pendingLearningSource = null,
  onConsumePendingLearningSource = () => undefined,
  resourcePending = false,
}: MemoryWorkspaceProps) {
  const maxDayCount = useMemo(
    () => Math.max(1, ...(data?.dayCounts?.map((day) => day.count) ?? [0])),
    [data?.dayCounts],
  )
  const maxReviewDayCount = useMemo(
    () => Math.max(1, ...(data?.reviewDayCounts?.map((day) => day.count) ?? [0])),
    [data?.reviewDayCounts],
  )
  const { orderedReviews, moveReview, reorderReview } = useMemoryReviewOrder(data?.dueReviews ?? [])

  return (
    <div className="tab-page memory-page workspace-module-page workspace-module-memory memory-workspace-page">
      <WorkspacePageOverview
        module="memory"
        className="memory-module-header"
        eyebrow="学习中心"
        title="学习"
        description="从内容出发，用合适的方法练习、反馈并持续复习"
      />
      {resourcePending && !hasPlans ? <WorkspaceModuleLoading module="memory" /> : <LearningWorkspace
        dueCount={summary?.dueCount ?? data?.dueReviews?.length ?? 0}
        upcomingCount={data?.upcomingReviews?.length ?? 0}
        pendingSource={pendingLearningSource}
        onConsumePendingSource={onConsumePendingLearningSource}
        onBeginDueReview={() => {
          const review = orderedReviews[0]
          if (review) void onBeginReview(review)
        }}
        reviewContent={hasPlans ? (
          <MemoryDueReviewPanel
            reviews={orderedReviews}
            notice={actionNotice}
            notifyTime={settings?.memoryNotifyTime ?? '19:00'}
            busy={busy}
            onRefresh={onRefresh}
            onDismissNotice={onDismissNotice}
            onBeginReview={onBeginReview}
            onLoadTimeline={onLoadTimeline}
            onMoveReview={moveReview}
            onReorderReview={reorderReview}
            onUpdateReview={onUpdateReview}
          />
        ) : (
          <NativeEmptyState
            icon={<WorkspaceIcon module="memory" size="empty" />}
            title="还没有到期复习"
            description="可以从“练习”开始一次学习，或从素材详情直接选择“开始学习”。"
          />
        )}
        progressContent={hasPlans ? (
          <>
            <MemorySummaryGrid summary={summary} />
            <MemoryProgressPanel progress={data?.progress} />
            <MemoryCurveCard />
            <MemoryReviewStatsPanel
              className="memory-review-stats-panel"
              dayCounts={data?.reviewDayCounts ?? []}
              maxCount={maxReviewDayCount}
              summary={summary}
            />
            <MemoryLeechPanel
              className="memory-leech-panel"
              reviews={leechReviews}
              busy={busy}
              onLoadTimeline={onLoadTimeline}
              onBatchPostpone={() => onBatchHandleLeeches('postpone')}
              onBatchReset={() => onBatchHandleLeeches('reset')}
            />
            <MemoryFuturePanel
              className="memory-future-panel"
              dayCounts={data?.dayCounts ?? []}
              maxCount={maxDayCount}
            />
            <MemoryUpcomingPanel
              className="memory-upcoming-panel"
              reviews={data?.upcomingReviews ?? []}
              onLoadTimeline={onLoadTimeline}
            />
            <MemorySettingsPanel
              defaultCollapsed
              settings={settings}
              groups={groups}
              tagOptions={tagOptions}
              statusOk={statusOk}
              busy={busy}
              onPersistSettings={onPersistSettings}
              notificationChannel={notificationChannel}
              onRequestNotificationPermission={onRequestNotificationPermission}
              onSetNotificationEnabled={onSetNotificationEnabled}
              onSnoozeReminder={onSnoozeReminder}
              onBackfillMemory={onBackfillMemory}
              onUndoLastReview={onUndoLastReview}
              onExportReviews={onExportReviews}
              onAdjustWeights={onAdjustWeights}
            />
          </>
        ) : (
          <NativeEmptyState
            icon={<Brain size={24} />}
            title="完成学习后，这里会出现进展"
            description="系统将根据无提示回忆、信心评分和错误类型生成可行动的反馈。"
          />
        )}
      />}
    </div>
  )
}
