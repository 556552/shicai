import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bell,
  Brain,
  CalendarDays,
  Clock3,
  Download,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
  X,
} from 'lucide-react'
import { lazy, Suspense, useMemo, useReducer, useState, type ReactNode } from 'react'
import '../styles/apple-memory-dialogs.css'
import {
  errorMessage,
  memorySourceName,
  moveArrayItem,
  splitDisplayConfigList,
  type AppSettings,
  type MaterialGroup,
  type MemoryAlgorithmMode,
  type MemoryData,
  type MemoryPauseState,
  type MemoryReview,
  type MemorySummary,
} from './appSupport'
import {
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeCheckbox, NativeTextField
} from '../ui/native'
import {
  IMPORT_REPORT_OVERSCAN,
  MEMORY_UPCOMING_ROW_HEIGHT,
  MEMORY_UPCOMING_VIRTUAL_THRESHOLD,
  MEMORY_REVIEW_PAGE_SIZE,
} from './appRuntimeConstants'
import { VirtualFixedList } from './VirtualFixedList'
import { WorkspaceIcon } from './workspaceIdentity'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import memoryEmptyBrainAsset from '../assets/memory/brain-empty.svg'
import memoryCurveAsset from '../assets/memory/curve.svg'
import { runUiAction } from '../ui/asyncAction'
import { ReorderHandle } from '../ui/ReorderHandle'
import { scrollableKeyDown } from '../ui/scrollableKeyboard'
import { useReorderableList } from '../ui/useReorderableList'

const MemoryConfigurationDialog = lazy(() => import('./memoryDialogs').then(module => ({ default: module.MemoryConfigurationDialog })))

function scrollMemoryPageToTop() {
  document.querySelector('.memory-page')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function MemoryCompactReviewList({
  emptyState,
  onLoadTimeline,
  renderTrailing,
  reviews,
}: {
  emptyState: ReactNode
  onLoadTimeline: (review: MemoryReview) => void | Promise<void>
  renderTrailing: (review: MemoryReview) => ReactNode
  reviews: MemoryReview[]
}) {
  return (
    <VirtualFixedList
      items={reviews}
      threshold={MEMORY_UPCOMING_VIRTUAL_THRESHOLD}
      rowHeight={MEMORY_UPCOMING_ROW_HEIGHT}
      overscan={IMPORT_REPORT_OVERSCAN}
      className="memory-upcoming-list"
      emptyState={emptyState}
      renderRow={(review) => (
        <NativeButton
          className="memory-upcoming-row"
          key={review.id}
          onClick={() => void onLoadTimeline(review)}
        >
          <span>{review.effectiveDueAt}</span>
          <strong>
            {memorySourceName(review)}
            <small>{memoryReviewPreviewText(review)}</small>
          </strong>
          {renderTrailing(review)}
        </NativeButton>
      )}
    />
  )
}

function normalizeMemoryText(value: string) {
  return value.trim()
}

// eslint-disable-next-line react-refresh/only-export-components
export function memoryReviewPreviewText(review: MemoryReview) {
  return normalizeMemoryText(review.resultPreview) || `${review.countRequested} 条 · ${review.resultLength} 字符`
}

// eslint-disable-next-line react-refresh/only-export-components
export function memoryReviewStateLabel(review: MemoryReview) {
  if (review.memoryState === 'learning') return '学习中'
  if (review.memoryState === 'relearning') return '重新学习'
  return '长期复习'
}

const MEMORY_PAUSE_OPTIONS: Array<{ value: MemoryPauseState; label: string; hint: string }> = [
  { value: 'learning', label: '学习中', hint: '新加入内容' },
  { value: 'relearning', label: '重新学习', hint: '刚忘记内容' },
  { value: 'review', label: '长期复习', hint: '稳定复习' },
  { value: 'leech', label: '难记项', hint: '忘记 5 次以上' },
]

const MEMORY_ALGORITHM_OPTIONS: Array<{ value: MemoryAlgorithmMode; label: string; hint: string }> = [
  { value: 'light', label: '轻量', hint: '较少复习，间隔增长更快' },
  { value: 'standard', label: '标准', hint: '平衡负载和记忆保持' },
  { value: 'intensive', label: '强化', hint: '更快重练，适合难点冲刺' },
]

const MEMORY_ALGORITHM_TEMPLATES: Array<{ label: string; daily: number; retention: number; mode: MemoryAlgorithmMode }> = [
  { label: '轻量模板', daily: 20, retention: 0.85, mode: 'light' },
  { label: '标准模板', daily: 50, retention: 0.9, mode: 'standard' },
  { label: '强化模板', daily: 120, retention: 0.93, mode: 'intensive' },
]

type MemoryReviewPlacement = 'before' | 'after'
type MemoryReviewOrderAction = { id: number; reviewIds: number[] } & (
  | { type: 'move'; direction: -1 | 1 }
  | { type: 'reorder'; targetId: number; position: MemoryReviewPlacement }
)

function memoryReviewOrderReducer(order: number[], action: MemoryReviewOrderAction) {
  const reviewIds = new Set(action.reviewIds)
  const orderedIds = new Set(order)
  const merged = [
    ...order.filter((id) => reviewIds.has(id)),
    ...[...reviewIds].filter((id) => !orderedIds.has(id)),
  ]
  const index = merged.indexOf(action.id)
  if (index < 0) return merged
  if (action.type === 'move') return moveArrayItem(merged, index, index + action.direction)
  const targetIndex = merged.indexOf(action.targetId)
  if (targetIndex < 0 || index === targetIndex) return merged
  const nextIndex = targetIndex + (action.position === 'after' ? 1 : 0) - (index < targetIndex ? 1 : 0)
  return moveArrayItem(merged, index, nextIndex)
}

function applyMemoryReviewOrder(reviews: MemoryReview[], order: number[]) {
  if (!order.length) return reviews
  const byId = new Map(reviews.map((review) => [review.id, review]))
  const ordered = order.map((id) => byId.get(id)).filter((review): review is MemoryReview => Boolean(review))
  const orderedIds = new Set(ordered.map((review) => review.id))
  return [...ordered, ...reviews.filter((review) => !orderedIds.has(review.id))]
}

// eslint-disable-next-line react-refresh/only-export-components
export function useMemoryReviewOrder(reviews: MemoryReview[]) {
  const [order, dispatch] = useReducer(memoryReviewOrderReducer, [])
  const reviewIds = useMemo(() => reviews.map((review) => review.id), [reviews])
  const orderedReviews = useMemo(() => applyMemoryReviewOrder(reviews, order), [order, reviews])
  return {
    orderedReviews,
    moveReview: (id: number, direction: -1 | 1) => dispatch({ type: 'move', id, direction, reviewIds }),
    reorderReview: (id: number, targetId: number, position: MemoryReviewPlacement) => dispatch({ type: 'reorder', id, targetId, position, reviewIds }),
  }
}

export type MemoryDueReviewPanelProps = {
  className?: string
  reviews: MemoryReview[]
  notice: string
  notifyTime: string
  busy: boolean
  onRefresh: () => void | Promise<void>
  onDismissNotice: () => void
  onBeginReview: (review: MemoryReview) => void | Promise<void>
  onLoadTimeline: (review: MemoryReview) => void | Promise<void>
  onMoveReview: (id: number, direction: -1 | 1) => void
  onReorderReview: (id: number, targetId: number, position: MemoryReviewPlacement) => void
  onUpdateReview: (review: MemoryReview, status: Extract<MemoryReview['status'], 'postponed' | 'skipped'>) => void | Promise<void>
}

export function MemoryDueReviewPanel({
  className = '',
  reviews,
  notice,
  notifyTime,
  busy,
  onRefresh,
  onDismissNotice,
  onBeginReview,
  onLoadTimeline,
  onMoveReview,
  onReorderReview,
  onUpdateReview,
}: MemoryDueReviewPanelProps) {
  // 复习卡片随正文与字号变高；分批挂载保留滚动锚点，避免固定行高跳动。
  const [visibleCount, setVisibleCount] = useState(MEMORY_REVIEW_PAGE_SIZE)
  const reorderable = reviews.length > 1 && reviews.length <= MEMORY_REVIEW_PAGE_SIZE
  const nodes = useMemo(() => reorderable ? reviews.map((review) => ({ key: String(review.id) })) : [], [reorderable, reviews])
  const { rootRef, rowProps, handleProps } = useReorderableList(nodes, reorderable ? (source, target, position) => {
    onReorderReview(Number(source), Number(target), position)
  } : undefined, undefined, busy)
  const panelClassName = ['memory-section memory-due-panel', !reviews.length && 'memory-due-empty', className].filter(Boolean).join(' ')

  return (
    <div className={panelClassName} ref={rootRef}>
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">今日与逾期</span>
          <strong>{reviews.length} 条待处理</strong>
        </div>
        {reviews.length ? <NativeButton className="native-icon-action" title="刷新" type="button" onClick={() => runUiAction(onRefresh)} disabled={busy}>
          <RefreshCw size={17} />
        </NativeButton> : null}
      </div>

      {notice ? (
        <div className="memory-action-notice" role="status">
          <Clock3 size={16} />
          <span>{notice}</span>
          <NativeButton
            className="native-icon-action quiet"
            title="关闭提示"
            aria-label="关闭提示"
            type="button"
            onClick={onDismissNotice}
          >
            <X size={15} />
          </NativeButton>
        </div>
      ) : null}
      <div className="memory-review-list" role="group" aria-label="当前复习顺序">
        {reviews.slice(0, visibleCount).map((review, index) => (
          <article className="memory-review-row" tabIndex={-1} key={review.id} {...(reorderable ? rowProps(nodes[index]) : {})}>
            <div className="memory-review-main">
              {reorderable ? <ReorderHandle label={memorySourceName(review)} style={{ marginInlineEnd: 'var(--apple-space-2)' }} {...handleProps(nodes[index])} /> : null}
              <strong>{memorySourceName(review)}</strong>
              <span>
                第 {review.reviewCount + 1} 次 · {review.intervalLabel} · 到期 {review.effectiveDueAt}
              </span>
              {/* 手机紧凑预览保留行高，通过公共键盘滚动支持阅读完整正文。 */}
              <p className="memory-review-preview" role="region" aria-label={`${memorySourceName(review)}复习预览`} tabIndex={0} onKeyDown={scrollableKeyDown}>{memoryReviewPreviewText(review)}</p>
              {review.note ? <p className="memory-review-note">{review.note}</p> : null}
              <div className="memory-review-metrics">
                <span>{memoryReviewStateLabel(review)}</span>
                <span>记忆概率 {Math.round(review.retrievability)}%</span>
                <span>难度 {review.difficulty.toFixed(1)}</span>
                <span>稳定性 {review.stabilityDays.toFixed(1)} 天</span>
                {review.lapseCount >= 5 ? <strong>难记项</strong> : null}
              </div>
            </div>
            <div className="button-row memory-review-actions">
              <NativeButton
                className="native-action-button primary"
                title="开始主动回忆"
                aria-label="开始主动回忆"
                type="button"
                onClick={() => void onBeginReview(review)}
                disabled={busy}
              >
                <Play size={17} />
                <span>开始复习</span>
              </NativeButton>
              <NativeButton
                className="native-icon-action"
                title="查看完整复习时间轴"
                aria-label="查看完整复习时间轴"
                type="button"
                onClick={() => void onLoadTimeline(review)}
                disabled={busy}
              >
                <CalendarDays size={17} />
              </NativeButton>
              <NativeButton
                className="native-icon-action"
                title="上移复习卡片"
                aria-label="上移复习卡片"
                type="button"
                onClick={() => onMoveReview(review.id, -1)}
                disabled={busy || index === 0}
              >
                <ArrowUp size={17} />
              </NativeButton>
              <NativeButton
                className="native-icon-action"
                title="下移复习卡片"
                aria-label="下移复习卡片"
                type="button"
                onClick={(event) => {
                  // 批次末行下移时一并展开目标批次，卡片和操作焦点不能消失。
                  if (index + 1 === visibleCount) {
                    const button = event.currentTarget
                    setVisibleCount(count => count + MEMORY_REVIEW_PAGE_SIZE)
                    requestAnimationFrame(() => button.focus({ preventScroll: true }))
                  }
                  onMoveReview(review.id, 1)
                }}
                disabled={busy || index === reviews.length - 1}
              >
                <ArrowDown size={17} />
              </NativeButton>
              <NativeButton
                className="native-action-button memory-postpone-button"
                title={`推迟到明天 ${notifyTime} 复习`}
                aria-label={`推迟到明天 ${notifyTime} 复习`}
                type="button"
                onClick={() => void onUpdateReview(review, 'postponed')}
                disabled={busy}
              >
                <Clock3 size={17} />
                <span>明日 {notifyTime}</span>
              </NativeButton>
              <NativeButton
                className="native-action-button"
                title="标记为已掌握并移出计划"
                aria-label="标记为已掌握并移出计划"
                type="button"
                onClick={() => void onUpdateReview(review, 'skipped')}
                disabled={busy}
              >
                <X size={17} />
                <span>已掌握</span>
              </NativeButton>
            </div>
          </article>
        ))}
        {visibleCount < reviews.length ? (
          <NativeButton type="button" disabled={busy} onClick={() => {
            setVisibleCount(count => count + MEMORY_REVIEW_PAGE_SIZE)
            // 追加后将键盘焦点留在新一批的开头，避免追随页尾按钮跳过内容。
            requestAnimationFrame(() => rootRef.current?.querySelectorAll<HTMLElement>('.memory-review-row')[visibleCount]?.focus({ preventScroll: true }))
          }}>
            显示更多复习（{visibleCount}/{reviews.length}）
          </NativeButton>
        ) : null}
        {!reviews.length ? (
          <NativeEmptyState
            className="native-empty-state"
            icon={<NativeAssetIcon asset={memoryEmptyBrainAsset} size={36} />}
            title="当前没有到期复习"
            description="可以刷新数据，或在结果页选择条目加入复习后等待系统安排。"
            action={(
              <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onRefresh)} disabled={busy}>
                <span>刷新复习</span>
              </NativeButton>
            )}
          />
        ) : null}
      </div>
    </div>
  )
}

export type MemorySettingsPanelProps = {
  /** 将行内配置收起为独立设置入口；旧调用默认仍渲染完整面板。 */
  defaultCollapsed?: boolean
  settings: AppSettings | null
  groups: MaterialGroup[]
  tagOptions: string[]
  statusOk: boolean
  busy: boolean
  onPersistSettings: (partial: Partial<AppSettings>) => void | Promise<void>
  notificationChannel: 'web' | 'desktop'
  onRequestNotificationPermission: () => void | Promise<void>
  onSetNotificationEnabled: (enabled: boolean) => void | Promise<void>
  onSnoozeReminder: (minutes: number) => void | Promise<void>
  onBackfillMemory: () => void | Promise<void>
  onUndoLastReview: () => void | Promise<void>
  onExportReviews: () => void | Promise<void>
  onAdjustWeights: () => void | Promise<void>
}

export function MemorySettingsPanel({
  defaultCollapsed = false,
  settings,
  groups,
  tagOptions,
  statusOk,
  busy,
  onPersistSettings: persistSettings,
  notificationChannel,
  onRequestNotificationPermission,
  onSetNotificationEnabled,
  onSnoozeReminder,
  onBackfillMemory,
  onUndoLastReview,
  onExportReviews,
  onAdjustWeights,
}: MemorySettingsPanelProps) {
  const [dialogMode, setDialogMode] = useState<'settings' | 'rules' | null>(null)
  const [pendingSettings, setPendingSettings] = useState(0)
  const [settingsError, setSettingsError] = useState('')
  const [dailyLimitDraft, setDailyLimitDraft] = useState<string | null>(null)
  const saving = busy || pendingSettings > 0
  // 沿用调用方的顺序保存；本地只管理等待与错误，避免保存过程中关闭弹窗。
  const runSettingsAction = async (action: () => void | Promise<void>) => {
    setPendingSettings(count => count + 1)
    setSettingsError('')
    try {
      await action()
    } catch (error) {
      setSettingsError(errorMessage(error))
    } finally {
      setPendingSettings(count => count - 1)
    }
  }
  const onPersistSettings = (partial: Partial<AppSettings>) => runSettingsAction(() => persistSettings(partial))
  const planGroupIds = settings?.memoryPlanGroupIds ?? []
  const planGroupSet = new Set(planGroupIds)
  const pausedGroupIds = settings?.memoryPausedGroupIds ?? []
  const pausedGroupSet = new Set(pausedGroupIds)
  const planTags = settings?.memoryPlanTags ?? []
  const planTagSet = new Set(planTags)
  const pausedStateSet = new Set(settings?.memoryPausedStates ?? [])
  const updatePlanGroup = (groupId: number, checked: boolean) => {
    const nextIds = checked
      ? [...planGroupIds, groupId]
      : planGroupIds.filter((id) => id !== groupId)
    void onPersistSettings({ memoryPlanGroupIds: [...new Set(nextIds)] })
  }
  const updatePausedGroup = (groupId: number, checked: boolean) => {
    const nextIds = checked
      ? [...pausedGroupIds, groupId]
      : pausedGroupIds.filter((id) => id !== groupId)
    void onPersistSettings({ memoryPausedGroupIds: [...new Set(nextIds)] })
  }
  const updatePausedState = (state: MemoryPauseState, checked: boolean) => {
    const current = settings?.memoryPausedStates ?? []
    const nextStates = checked
      ? [...current, state]
      : current.filter((item) => item !== state)
    void onPersistSettings({ memoryPausedStates: [...new Set(nextStates)] })
  }
  const toggleQuickTag = (tag: string) => {
    const normalized = tag.trim().replace(/^#/, '').toLowerCase()
    if (!normalized) return
    const nextTags = planTagSet.has(normalized)
      ? planTags.filter((item) => item !== normalized)
      : [...planTags, normalized]
    void onPersistSettings({ memoryPlanTags: [...new Set(nextTags)] })
  }

  // 默认以 24 小时值显示，编辑时仍保留浏览器原生时间输入和校验。
  const renderTimeField = (key: 'memoryNotifyTime' | 'memoryQuietStart' | 'memoryQuietEnd', fallback: string, disabled = false) => {
    const value = settings?.[key] ?? fallback
    const field = <NativeTextField type="time" value={value} disabled={disabled} onChange={event => void onPersistSettings({ [key]: event.target.value })} />
    return dialogMode ? <span className="memory-time-field" aria-disabled={disabled}>{field}<span className="memory-time-value" aria-hidden="true">{value}</span></span> : field
  }

  const enabledControl = (
    <NativeCheckbox
      rootClassName={dialogMode ? "memory-config-checkbox" : "native-toggle"}
      label="启用记忆"
        checked={settings?.memoryEnabled ?? true}
        onChange={
          (event) => void onPersistSettings({ memoryEnabled: event.target.checked })}
    />
  )
  const autoAddControl = (
    <NativeCheckbox
      rootClassName={dialogMode ? "memory-config-checkbox" : "native-toggle"}
      label="生成后自动加入"
        checked={settings?.memoryAutoAddHistory ?? false}
        onChange={
          (event) => void onPersistSettings({ memoryAutoAddHistory: event.target.checked })}
    />
  )
  const notifyControl = (
    <label>
      <span>汇总时间</span>
      {renderTimeField('memoryNotifyTime', '19:00')}
    </label>
  )
  const notificationControl = (
    <NativeCheckbox
      rootClassName={dialogMode ? "memory-config-checkbox" : "native-toggle"}
      checked={notificationChannel === 'web'
        ? settings?.memoryWebPushEnabled ?? false
        : settings?.memoryDesktopNotificationsEnabled ?? false}
      onChange={(event) => void runSettingsAction(() => onSetNotificationEnabled(event.target.checked))}
      label={notificationChannel === 'web' ? '浏览器 Web Push' : '桌面本地通知'}
    />
  )
  const quietControl = (
    <NativeCheckbox
      rootClassName={dialogMode ? "memory-config-checkbox" : "native-toggle"}
      label="启用安静时段"
        checked={settings?.memoryQuietHoursEnabled ?? false}
        onChange={(event) => void onPersistSettings({ memoryQuietHoursEnabled: event.target.checked })}
    />
  )
  const quietStartControl = (
    <label>
      <span>安静开始</span>
      {renderTimeField('memoryQuietStart', '22:00', !settings?.memoryQuietHoursEnabled)}
    </label>
  )
  const quietEndControl = (
    <label>
      <span>安静结束</span>
      {renderTimeField('memoryQuietEnd', '08:00', !settings?.memoryQuietHoursEnabled)}
    </label>
  )
  const snoozeControl = (
    <label>
      <span>稍后提醒</span>
      <NativeMenu
        value={settings?.memorySnoozeMinutes ?? 120}
        onChange={(event) => void onPersistSettings({ memorySnoozeMinutes: Number(event.target.value) })}
      >
        <option value={30}>30 分钟</option>
        <option value={60}>1 小时</option>
        <option value={120}>2 小时</option>
        <option value={240}>4 小时</option>
        <option value={480}>8 小时</option>
        <option value={1440}>1 天</option>
      </NativeMenu>
    </label>
  )
  const dailyLimitControl = (
    <label>
      <span>每日展示上限</span>
      <NativeTextField
        type="number"
        min={10}
        max={500}
        value={dailyLimitDraft ?? String(settings?.memoryMaxDailyReviews ?? 50)}
        onChange={(event) => {
          const raw = event.target.value
          setDailyLimitDraft(raw)
          if (!raw.trim()) return
          const next = Number(raw)
          if (Number.isFinite(next) && next >= 1) void onPersistSettings({ memoryMaxDailyReviews: next })
        }}
        onBlur={() => setDailyLimitDraft(null)}
      />
    </label>
  )
  const algorithmControl = (
    <label>
      <span>复习算法</span>
      <NativeMenu
        value={settings?.memoryAlgorithmMode ?? 'standard'}
        onChange={(event) => void onPersistSettings({ memoryAlgorithmMode: event.target.value as MemoryAlgorithmMode })}
      >
        {MEMORY_ALGORITHM_OPTIONS.map((option) => (
          <option value={option.value} key={option.value}>{option.label} · {option.hint}</option>
        ))}
      </NativeMenu>
    </label>
  )
  const retentionControl = (
    <label>
      <span>目标记忆率</span>
      <NativeMenu
        value={settings?.memoryDesiredRetention ?? 0.9}
        onChange={
          (event) => void onPersistSettings({ memoryDesiredRetention: Number(event.target.value) })}
      >
        <option value={0.85}>轻松 85%</option>
        <option value={0.9}>均衡 90%</option>
        <option value={0.93}>强化 93%</option>
        <option value={0.95}>高强度 95%</option>
      </NativeMenu>
    </label>
  )
  const ruleFields = (
    <div className="memory-rule-panel" aria-label="复习规则">
      <div>
        <span>计划素材库</span>
        <small>{dialogMode || !planGroupIds.length ? '未选择时覆盖全部素材库' : `已选择 ${planGroupIds.length} 个素材库`}</small>
        <div className="memory-chip-grid">
          {groups.map((group) => (
            <NativeCheckbox
              key={group.id}
              rootClassName="memory-chip"
              checked={planGroupSet.has(group.id)}
              onChange={(event) => updatePlanGroup(group.id, event.target.checked)}
              label={group.name}
            />
          ))}
        </div>
      </div>
      <div className="memory-rule-tags">
        <span>计划标签</span>
        <NativeTextField
          value={planTags.join('，')}
          placeholder="例如：高频，错题，面试"
          onChange={(event) => void onPersistSettings({ memoryPlanTags: splitDisplayConfigList(event.target.value) })}
        />
        <small>{dialogMode ? '留空表示不限标签' : '只为命中随机规则标签的历史生成复习计划，留空表示不限标签'}</small>
        {!dialogMode && tagOptions.length ? (
          <div className="memory-chip-grid">
            {tagOptions.slice(0, 12).map((tag) => {
              const normalized = tag.trim().replace(/^#/, '').toLowerCase()
              return (
                <NativeButton
                  className={planTagSet.has(normalized) ? 'memory-chip active' : 'memory-chip'}
                  key={tag}
                  type="button"
                  onClick={() => toggleQuickTag(tag)}
                >
                  <span>#{tag}</span>
                </NativeButton>
              )
            })}
          </div>
        ) : null}
      </div>
      <div>
        <span>暂停素材库</span>
        <small>{dialogMode || !pausedGroupIds.length ? '暂停后保留计划和复习记录' : `已暂停 ${pausedGroupIds.length} 个素材库`}</small>
        <div className="memory-chip-grid">
          {groups.map((group) => (
            <NativeCheckbox
              key={group.id}
              rootClassName="memory-chip"
              checked={pausedGroupSet.has(group.id)}
              onChange={(event) => updatePausedGroup(group.id, event.target.checked)}
              label={group.name}
            />
          ))}
        </div>
      </div>
      <div>
        <span>暂停类别</span>
        <small>暂停后不进入今日和未来待复习，不删除历史计划</small>
        <div className="memory-chip-grid">
          {MEMORY_PAUSE_OPTIONS.filter(option => !dialogMode || option.value !== 'leech').map((option) => (
            <NativeCheckbox
              key={option.value}
              rootClassName="memory-chip"
              checked={pausedStateSet.has(option.value)}
              onChange={(event) => updatePausedState(option.value, event.target.checked)}
              label={dialogMode ? option.label : <><span>{option.label}</span><em>{option.hint}</em></>}
            />
          ))}
        </div>
      </div>
    </div>
  )
  const templateActions = (
    <div className="button-row">
      {MEMORY_ALGORITHM_TEMPLATES.map((template) => (
        <NativeButton
          className="native-action-button"
          key={template.label}
          type="button"
          onClick={() => void onPersistSettings({
            memoryMaxDailyReviews: template.daily,
            memoryAlgorithmMode: template.mode,
            memoryDesiredRetention: template.retention,
          })}
          disabled={saving}
        >
          <SlidersHorizontal size={16} />
          <span>{template.label}</span>
        </NativeButton>
      ))}
    </div>
  )
  const maintenanceActions = (
    <div className="button-row">
      <NativeButton
        className="native-action-button"
        onClick={() => void runSettingsAction(onRequestNotificationPermission)}
        disabled={!statusOk || saving}
      >
        <Bell size={17} />
        <span>
          {(notificationChannel === 'web'
            ? settings?.memoryWebPushEnabled
            : settings?.memoryDesktopNotificationsEnabled)
            ? '重新登记通知'
            : '开启系统通知'}
        </span>
      </NativeButton>
      <NativeButton
        className="native-action-button"
        onClick={() => void runSettingsAction(() => onSnoozeReminder(settings?.memorySnoozeMinutes ?? 120))}
        disabled={!statusOk || saving}
      >
        <Clock3 size={17} />
        <span>稍后提醒</span>
      </NativeButton>
      <NativeButton className="native-action-button" onClick={() => void runSettingsAction(onBackfillMemory)} disabled={!statusOk || saving}>
        <Clock3 size={17} />
        <span>旧历史加入学习</span>
      </NativeButton>
      <NativeButton className="native-action-button" onClick={() => void runSettingsAction(onUndoLastReview)} disabled={!statusOk || saving}>
        <Undo2 size={17} />
        <span>撤销最近反馈</span>
      </NativeButton>
      <NativeButton className="native-action-button" onClick={() => void runSettingsAction(onAdjustWeights)} disabled={!statusOk || saving}>
        <RotateCcw size={17} />
        <span>重算记忆权重</span>
      </NativeButton>
      <NativeButton className="native-action-button" onClick={() => void runSettingsAction(onExportReviews)} disabled={!statusOk || saving}>
        <Download size={17} />
        <span>导出复习结果</span>
      </NativeButton>
    </div>
  )
  const identity = (
    <div className="memory-config-identity">
      <strong>个人记忆</strong>
      <p>主动回忆，自适应间隔，每日上限 {settings?.memoryMaxDailyReviews ?? 50}</p>
    </div>
  )
  const panel = (
    <section className="memory-settings">
      {identity}
      {settingsError ? <p className="helper-text error" role="alert">{settingsError}</p> : null}
      <div className="memory-setting-grid">
        {enabledControl}{autoAddControl}{notifyControl}{notificationControl}{quietControl}
        {quietStartControl}{quietEndControl}{snoozeControl}{dailyLimitControl}
        {algorithmControl}{retentionControl}
      </div>
      {templateActions}
      {ruleFields}
      {maintenanceActions}
    </section>
  )

  // 独立调用保留完整行内配置；进展页入口按设计打开设置与规则弹窗，共用同一组字段。
  if (!defaultCollapsed) return panel
  return (
    <>
      <NativeButton className="memory-settings-disclosure" onClick={() => setDialogMode('settings')}>
        <strong>复习设置</strong>
        <span>计划、提醒时间、通知和复习规则</span>
      </NativeButton>
      {dialogMode ? (
        <Suspense fallback={null}>
          <MemoryConfigurationDialog kind={dialogMode} busy={saving} onClose={() => setDialogMode(null)}>
            {settingsError ? <p className="helper-text error" role="alert">{settingsError}</p> : null}
            {dialogMode === 'settings' ? (
              <>
                {identity}
                <div className="memory-config-fields">
                  {enabledControl}
                  {autoAddControl}
                  <div className="memory-config-pair">{notifyControl}{snoozeControl}</div>
                  <div className="memory-config-pair">{quietStartControl}{quietEndControl}</div>
                  <div className="memory-config-pair">{dailyLimitControl}</div>
                  {notificationControl}
                  {quietControl}
                </div>
                <div className="button-row memory-config-actions">
                  <NativeButton className="native-action-button" onClick={() => setDialogMode('rules')} disabled={saving}>复习规则</NativeButton>
                </div>
                {maintenanceActions}
              </>
            ) : (
              <>
                {/* 独立弹窗复用原有算法配置和操作，避免收起行内面板后丢失入口。 */}
                <div className="memory-config-fields">
                  <div className="memory-config-pair">{algorithmControl}{retentionControl}</div>
                </div>
                {templateActions}
                {ruleFields}
              </>
            )}
          </MemoryConfigurationDialog>
        </Suspense>
      ) : null}
    </>
  )
}

export type MemoryLeechPanelProps = {
  className?: string
  reviews: MemoryReview[]
  busy: boolean
  onLoadTimeline: (review: MemoryReview) => void | Promise<void>
  onBatchPostpone: () => void | Promise<void>
  onBatchReset: () => void | Promise<void>
}

export function MemoryLeechPanel({
  className,
  reviews,
  busy,
  onLoadTimeline,
  onBatchPostpone,
  onBatchReset,
}: MemoryLeechPanelProps) {
  return (
    <section className={className ? `memory-section ${className}` : 'memory-section'}>
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">难记项专项</span>
          <strong>{reviews.length} 条需要重点复习</strong>
        </div>
        <Brain size={18} />
      </div>
      {reviews.length ? (
        <div className="button-row">
          <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onBatchPostpone)} disabled={busy}>
            <Clock3 size={16} />
            <span>批量明日再练</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onBatchReset)} disabled={busy}>
            <RotateCcw size={16} />
            <span>批量重置难记</span>
          </NativeButton>
        </div>
      ) : null}
      <MemoryCompactReviewList
        reviews={reviews}
        onLoadTimeline={onLoadTimeline}
        renderTrailing={(review) => <span>忘记 {review.lapseCount} 次</span>}
        emptyState={(
          <NativeEmptyState
            className="native-empty-state"
            icon={<WorkspaceIcon module="memory" size="empty" />}
            title="暂时没有难记项"
            description="出现多次忘记的内容后，会自动进入这里集中复习。"
            action={(
              <NativeButton className="native-action-button" type="button" onClick={scrollMemoryPageToTop}>
                <Clock3 size={16} />
                <span>回到今日复习</span>
              </NativeButton>
            )}
          />
        )}
      />
    </section>
  )
}

// 中文注释：没有实际复习反馈时不展示 0% 记得率，避免与学习步骤得分混淆。
export function MemorySummaryGrid({ summary }: { summary: MemorySummary | undefined }) {
  return (
    <section className="memory-summary-grid">
      <div className="memory-stat">
        <span>已到期</span>
        <strong>{summary?.dueCount ?? 0}</strong>
      </div>
      <div className="memory-stat">
        <span>逾期</span>
        <strong>{summary?.overdueCount ?? 0}</strong>
      </div>
      <div className="memory-stat">
        <span>复习计划</span>
        <strong>{summary?.totalPlans ?? 0}</strong>
      </div>
      <div className="memory-stat">
        <span>复习记得率</span>
        <strong>{summary?.reviewedCount ? `${summary.recallRate}%` : '—'}</strong>
      </div>
      <div className="memory-stat">
        <span>遗忘率</span>
        <strong>{summary?.reviewedCount ? `${summary.forgetRate}%` : '—'}</strong>
      </div>
      <div className="memory-stat">
        <span>难记项</span>
        <strong>{summary?.leechCount ?? 0}</strong>
      </div>
      <div className="memory-stat">
        <span>已暂停</span>
        <strong>{summary?.pausedCount ?? 0}</strong>
      </div>
      <div className="memory-stat">
        <span>连续复习</span>
        <strong>{summary?.currentStreak ?? 0}<em> 天</em></strong>
      </div>
      <div className="memory-stat">
        <span>最长连续复习</span>
        <strong>{summary?.longestStreak ?? 0}<em> 天</em></strong>
      </div>
    </section>
  )
}

export function MemoryProgressPanel({ progress }: { progress: MemoryData['progress'] | undefined }) {
  const groupStats = progress?.groupStats ?? []
  const stateStats = progress?.stateStats ?? []
  return (
    <section className="memory-section memory-progress-panel">
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">学习进度</span>
          <strong>按素材库与复习阶段统计</strong>
        </div>
      </div>
      {groupStats.length || stateStats.length ? (
        <div className={`memory-progress-grid${!groupStats.length || !stateStats.length ? ' single' : ''}`}>
          {groupStats.length ?
          <div>
            {stateStats.length ? <span className="memory-progress-title">素材库</span> : null}
            {groupStats.map((row) => (
              <div className="memory-progress-row" key={`${row.groupId ?? 'mixed'}-${row.groupName}`}>
                <strong>{row.groupName || '未分组'}</strong>
                <small>{row.totalPlans} 项复习计划 · {row.dueCount} 项到期 · {row.reviewedCount ? `${row.reviewedCount} 次复习反馈` : '暂无复习反馈'}</small>
                {row.reviewedCount ? <em>{row.recallRate}%</em> : null}
              </div>
            ))}
          </div> : null}
          {stateStats.length ?
          <div>
            <span className="memory-progress-title">阶段</span>
            {stateStats.map((row) => (
              <div className="memory-progress-row" key={row.state}>
                <strong>{row.state === 'learning' ? '学习中' : row.state === 'relearning' ? '重新学习' : '长期复习'}</strong>
                <small>{row.totalPlans} 个计划 · {row.dueCount} 个到期 · {row.reviewedCount} 次反馈</small>
                <em>{row.reviewedCount ? `${row.recallRate}%` : '—'}</em>
              </div>
            ))}
          </div> : null}
        </div>
      ) : (
        <NativeEmptyState
          className="native-empty-state"
          icon={<BarChart3 size={22} />}
          title="暂无学习进度"
          description="生成复习计划并完成反馈后，会显示各素材库和阶段的掌握情况。"
        />
      )}
    </section>
  )
}

export function MemoryCurveCard() {
  return (
    <section className="memory-curve-card">
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">自适应记忆曲线</span>
          <strong>反馈越准确，下一次间隔越适合个人</strong>
        </div>
      </div>
      {/* 设计图明确为机制示意，保留原始矢量，避免误呈现为个人统计曲线。 */}
      <div className="memory-curve-diagram">
        <strong>间隔机制示意</strong>
        <img src={memoryCurveAsset} alt="间隔机制示意，非个人实际记忆曲线" />
        <span>机制示意，非学习记录</span>
      </div>
      <p className="memory-intervals">新学习 · 10分钟 · 困难30分 · 记得1天 · 熟练3天 · 动态增长</p>
    </section>
  )
}

export type MemoryFuturePanelProps = {
  className?: string
  dayCounts: Array<{ date: string; count: number }>
  maxCount: number
}

export function MemoryFuturePanel({ className, dayCounts, maxCount }: MemoryFuturePanelProps) {
  return (
    <section className={className ? `memory-section ${className}` : 'memory-section'}>
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">未来 30 天</span>
          <strong>复习数量</strong>
        </div>
        <BarChart3 size={18} />
      </div>
      <div className="memory-bars">
        {dayCounts.length ? (
          dayCounts.map(
            (day) => (
            <div className="memory-bar-row" key={day.date}>
              <span>{day.date.slice(5)}</span>
              <div>
                <i style={{ width: `${Math.max(6, (day.count / maxCount) * 100)}%` }} />
              </div>
              <strong>{day.count}</strong>
            </div>
          ))
        ) : (
          <NativeEmptyState
            className="native-empty-state"
            icon={<BarChart3 size={22} />}
            title="未来 30 天暂无计划"
            description="完成生成或复习反馈后，系统会自动安排后续间隔。"
            action={(
              <NativeButton className="native-action-button" type="button" onClick={scrollMemoryPageToTop}>
                <Clock3 size={16} />
                <span>回到今日复习</span>
              </NativeButton>
            )}
          />
        )}
      </div>
    </section>
  )
}

export type MemoryReviewStatsPanelProps = {
  className?: string
  dayCounts: MemoryData['reviewDayCounts']
  maxCount: number
  summary?: MemorySummary
}

export function MemoryReviewStatsPanel({ className, dayCounts, maxCount, summary }: MemoryReviewStatsPanelProps) {
  return (
    <section className={className ? `memory-section ${className}` : 'memory-section'}>
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">最近 30 天</span>
          <strong>复习记得率 {summary?.reviewedCount ? `${summary.recallRate}%` : '—'} · 遗忘率 {summary?.reviewedCount ? `${summary.forgetRate}%` : '—'} · 连续 {summary?.currentStreak ?? 0} 天</strong>
        </div>
        <BarChart3 size={18} />
      </div>
      <div className="memory-bars">
        {dayCounts.length ? (
          dayCounts.map((day) => {
            const recallRate = day.recallRate ?? 0
            const forgetRate = day.forgetRate ?? Math.max(0, 100 - recallRate)
            return (
              <div className="memory-bar-row memory-rate-row" key={day.date}>
                <span>{day.date.slice(5)}</span>
                <div className="memory-rate-stack" title={`记得 ${day.rememberedCount ?? 0} · 忘记 ${day.forgottenCount ?? 0}`}>
                  <i className="remembered" style={{ width: `${Math.max(4, (day.count / maxCount) * recallRate)}%` }} />
                  <i className="forgotten" style={{ width: `${Math.max(0, (day.count / maxCount) * forgetRate)}%` }} />
                </div>
                <strong>{day.count}</strong>
                <em>{recallRate}% / {forgetRate}%</em>
              </div>
            )
          })
        ) : (
          <NativeEmptyState
            className="native-empty-state"
            icon={<BarChart3 size={22} />}
            title="最近 30 天暂无复习"
            description="完成复习反馈后，会在这里显示实际复习次数。"
            action={(
              <NativeButton className="native-action-button" type="button" onClick={scrollMemoryPageToTop}>
                <Brain size={16} />
                <span>查看今日复习</span>
              </NativeButton>
            )}
          />
        )}
      </div>
    </section>
  )
}

export type MemoryUpcomingPanelProps = {
  className?: string
  reviews: MemoryReview[]
  onLoadTimeline: (review: MemoryReview) => void | Promise<void>
}

export function MemoryUpcomingPanel({ className, reviews, onLoadTimeline }: MemoryUpcomingPanelProps) {
  return (
    <section className={className ? `memory-section ${className}` : 'memory-section'}>
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">即将到期</span>
          <strong>{reviews.length} 条</strong>
        </div>
        <Clock3 size={18} />
      </div>
      <MemoryCompactReviewList
        reviews={reviews}
        onLoadTimeline={onLoadTimeline}
        renderTrailing={(review) => <span>预计记忆 {Math.round(review.retrievability)}%</span>}
        emptyState={(
          <NativeEmptyState
            className="native-empty-state"
            icon={<Clock3 size={22} />}
            title="暂无即将到期任务"
            description="新的复习任务会按记忆率和反馈结果自动进入这里。"
            action={(
              <NativeButton className="native-action-button" type="button" onClick={scrollMemoryPageToTop}>
                <Brain size={16} />
                <span>查看今日复习</span>
              </NativeButton>
            )}
          />
        )}
      />
    </section>
  )
}
