import { CalendarDays, Play, RefreshCw, Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import { NativeButton, NativeEmptyState } from '../ui/native'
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
import { WorkspaceIcon, WorkspacePageOverview } from './workspaceIdentity'

export type MemoryWorkspaceProps = {
  data?: MemoryData
  settings: AppSettings | null
  groups: MaterialGroup[]
  tagOptions: string[]
  summary?: MemorySummary
  hasPlans: boolean
  leechReviews: MemoryReview[]
  actionNotice: string
  historyCount: number
  statusOk: boolean
  busy: boolean
  onRefresh: () => void | Promise<void>
  onPersistSettings: (partial: Partial<AppSettings>) => void | Promise<void>
  onRequestNotificationPermission: () => void | Promise<void>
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
  onOpenGenerator: () => void
  onEnableAutoAdd: () => void | Promise<void>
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
  historyCount,
  statusOk,
  busy,
  onRefresh,
  onPersistSettings,
  onRequestNotificationPermission,
  onBackfillMemory,
  onUndoLastReview,
  onExportReviews,
  onAdjustWeights,
  onBatchHandleLeeches,
  onLoadTimeline,
  onDismissNotice,
  onBeginReview,
  onUpdateReview,
  onOpenGenerator,
  onEnableAutoAdd,
}: MemoryWorkspaceProps) {
  const maxDayCount = useMemo(
    () => Math.max(1, ...(data?.dayCounts?.map((day) => day.count) ?? [0])),
    [data?.dayCounts],
  )
  const maxReviewDayCount = useMemo(
    () => Math.max(1, ...(data?.reviewDayCounts?.map((day) => day.count) ?? [0])),
    [data?.reviewDayCounts],
  )
  const { orderedReviews, moveReview } = useMemoryReviewOrder(data?.dueReviews ?? [])

  return (
    <div className="tab-page memory-page workspace-module-page memory-workspace-page">
      <WorkspacePageOverview
        module="memory"
        className="memory-module-header"
        eyebrow="记忆训练"
        title="主动回忆"
        description={`${data?.dueReviews?.length ?? 0} 条到期 · ${data?.upcomingReviews?.length ?? 0} 条即将复习`}
        actions={(
          <NativeButton className="native-action-button" type="button" onClick={onRefresh} disabled={busy}>
            <RefreshCw size={16} />
            <span>刷新</span>
          </NativeButton>
        )}
        summary={{
          ariaLabel: '记忆摘要',
          className: 'memory-module-summary',
          items: [
            { label: '记忆计划', value: summary?.totalPlans ?? 0 },
            { label: '今日到期', value: summary?.dueCount ?? 0, tone: summary?.dueCount ? 'warning' : 'success' },
            { label: '已经逾期', value: summary?.overdueCount ?? 0, tone: summary?.overdueCount ? 'danger' : 'success' },
            { label: '记忆率', value: `${summary?.recallRate ?? 0}%`, tone: 'success' },
          ],
        }}
      />
      {hasPlans ? (
        <>
          <MemorySettingsPanel
            settings={settings}
            groups={groups}
            tagOptions={tagOptions}
            statusOk={statusOk}
            busy={busy}
            onPersistSettings={onPersistSettings}
            onRequestNotificationPermission={onRequestNotificationPermission}
            onBackfillMemory={onBackfillMemory}
            onUndoLastReview={onUndoLastReview}
            onExportReviews={onExportReviews}
            onAdjustWeights={onAdjustWeights}
          />

          <MemoryLeechPanel
            className="memory-leech-panel"
            reviews={leechReviews}
            busy={busy}
            onLoadTimeline={onLoadTimeline}
            onBatchPostpone={() => onBatchHandleLeeches('postpone')}
            onBatchReset={() => onBatchHandleLeeches('reset')}
          />
          <MemorySummaryGrid summary={summary} />
          <MemoryProgressPanel progress={data?.progress} />
          <MemoryCurveCard />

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
            onUpdateReview={onUpdateReview}
          />

          <MemoryFuturePanel
            className="memory-future-panel"
            dayCounts={data?.dayCounts ?? []}
            maxCount={maxDayCount}
          />

          <MemoryReviewStatsPanel
            className="memory-review-stats-panel"
            dayCounts={data?.reviewDayCounts ?? []}
            maxCount={maxReviewDayCount}
            summary={summary}
          />

          <MemoryUpcomingPanel
            className="memory-upcoming-panel"
            reviews={data?.upcomingReviews ?? []}
            onLoadTimeline={onLoadTimeline}
          />
        </>
      ) : (
        <section className="memory-onboarding" aria-label="开始使用记忆训练">
          <NativeEmptyState
            icon={<WorkspaceIcon module="memory" size="empty" />}
            title="建立第一条记忆计划"
            description={settings?.memoryAutoAddHistory
              ? '自动加入已经开启。完成一次生成后，结果会进入主动回忆队列，并根据你的反馈安排下次复习。'
              : '先开启“生成后自动加入”，新的生成结果会进入主动回忆队列；已有历史也可以批量加入。'}
            action={(
              <div className="memory-onboarding-actions">
                <ol className="memory-onboarding-path" aria-label="记忆训练流程">
                  <li><span>1</span>生成内容</li>
                  <li><span>2</span>主动回忆</li>
                  <li><span>3</span>反馈调整</li>
                </ol>
                <div className="empty-guide-actions">
                  <NativeButton
                    className="native-action-button primary"
                    type="button"
                    onClick={() => {
                      if (settings?.memoryAutoAddHistory) onOpenGenerator()
                      else void onEnableAutoAdd()
                    }}
                    disabled={!statusOk || busy}
                  >
                    {settings?.memoryAutoAddHistory ? <Play size={16} fill="currentColor" /> : <Sparkles size={16} />}
                    <span>{settings?.memoryAutoAddHistory ? '去生成内容' : '开启自动加入'}</span>
                  </NativeButton>
                  {historyCount > 0 ? (
                    <NativeButton className="native-action-button" type="button" onClick={onBackfillMemory} disabled={!statusOk || busy}>
                      <CalendarDays size={16} />
                      <span>加入已有历史</span>
                    </NativeButton>
                  ) : null}
                </div>
              </div>
            )}
          />
        </section>
      )}
    </div>
  )
}
