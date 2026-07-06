import { BarChart3, Bell, Brain, Clock3, Download, RotateCcw, SlidersHorizontal, Undo2 } from 'lucide-react'
import {
  memorySourceName,
  splitDisplayConfigList,
  type AppSettings,
  type MaterialGroup,
  type MemoryData,
  type MemoryPauseState,
  type MemoryReview,
  type MemorySummary,
} from './appSupport'
import {
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeTextField
} from '../ui/native'

// 中文注释：是什么：scrollMemoryPageToTop 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scrollMemoryPageToTop 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scrollMemoryPageToTop() {
  document.querySelector('.memory-page')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// 中文注释：是什么：normalizeMemoryText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryText(value: string) {
  return value.trim()
}

// 中文注释：是什么：memoryReviewPreviewText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryReviewPreviewText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
// eslint-disable-next-line react-refresh/only-export-components
export function memoryReviewPreviewText(review: MemoryReview) {
  return normalizeMemoryText(review.resultPreview) || `${review.countRequested} 条 · ${review.resultLength} 字符`
}

// 中文注释：是什么：memoryReviewStateLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryReviewStateLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
// eslint-disable-next-line react-refresh/only-export-components
export function memoryReviewStateLabel(review: MemoryReview) {
  if (review.memoryState === 'learning') return '学习中'
  if (review.memoryState === 'relearning') return '重新学习'
  return '长期复习'
}

const MEMORY_PAUSE_OPTIONS: Array<{ value: MemoryPauseState; label: string; hint: string }> = [
  { value: 'learning', label: '学习中', hint: '新加入内容' },
  { value: 'review', label: '长期复习', hint: '稳定复习' },
  { value: 'relearning', label: '重新学习', hint: '刚忘记内容' },
  { value: 'leech', label: '难记项', hint: '忘记 5 次以上' },
]

export type MemorySettingsPanelProps = {
  settings: AppSettings | null
  groups: MaterialGroup[]
  tagOptions: string[]
  statusOk: boolean
  busy: boolean
  onPersistSettings: (partial: Partial<AppSettings>) => void | Promise<void>
  onRequestNotificationPermission: () => void | Promise<void>
  onBackfillMemory: () => void | Promise<void>
  onUndoLastReview: () => void | Promise<void>
  onExportReviews: () => void | Promise<void>
  onAdjustWeights: () => void | Promise<void>
}

// 中文注释：是什么：MemorySettingsPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MemorySettingsPanel({
  settings,
  groups,
  tagOptions,
  statusOk,
  busy,
  onPersistSettings,
  onRequestNotificationPermission,
  onBackfillMemory,
  onUndoLastReview,
  onExportReviews,
  onAdjustWeights,
}: MemorySettingsPanelProps) {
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

  return (
    <section className="memory-settings">
      <div>
        <span className="eyebrow">个人记忆</span>
        <strong>主动回忆，自适应间隔，每日上限 {settings?.memoryMaxDailyReviews ?? 50}</strong>
      </div>
      <div className="memory-setting-grid">
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={settings?.memoryEnabled ?? true}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => void onPersistSettings({ memoryEnabled: event.target.checked })}
          />
          <span>启用记忆</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={settings?.memoryAutoAddHistory ?? true}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => void onPersistSettings({ memoryAutoAddHistory: event.target.checked })}
          />
          <span>生成后自动加入</span>
        </label>
        <label>
          <span>汇总时间</span>
          <NativeTextField
            type="time"
            value={settings?.memoryNotifyTime ?? '19:00'}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => void onPersistSettings({ memoryNotifyTime: event.target.value })}
          />
        </label>
        <label>
          <span>每日展示上限</span>
          <NativeTextField
            type="number"
            min={10}
            max={500}
            value={settings?.memoryMaxDailyReviews ?? 50}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => void onPersistSettings({ memoryMaxDailyReviews: Number(event.target.value) })}
          />
        </label>
        <label>
          <span>目标记忆率</span>
          <NativeMenu
            value={settings?.memoryDesiredRetention ?? 0.9}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => void onPersistSettings({ memoryDesiredRetention: Number(event.target.value) })}
          >
            <option value={0.85}>轻松 85%</option>
            <option value={0.9}>均衡 90%</option>
            <option value={0.93}>强化 93%</option>
            <option value={0.95}>高强度 95%</option>
          </NativeMenu>
        </label>
      </div>
      <div className="button-row">
        {[
          { label: '轻量模板', daily: 20, retention: 0.85 },
          { label: '均衡模板', daily: 50, retention: 0.9 },
          { label: '强化模板', daily: 120, retention: 0.93 },
        ].map((template) => (
          <NativeButton
            className="native-action-button"
            key={template.label}
            type="button"
            onClick={() => void onPersistSettings({
              memoryMaxDailyReviews: template.daily,
              memoryDesiredRetention: template.retention,
            })}
            disabled={busy}
          >
            <SlidersHorizontal size={16} />
            <span>{template.label}</span>
          </NativeButton>
        ))}
      </div>
      <div className="memory-rule-panel" aria-label="复习规则">
        <div>
          <span>计划素材库</span>
          <small>{planGroupIds.length ? `已选择 ${planGroupIds.length} 个素材库` : '未选择时覆盖全部素材库'}</small>
          <div className="memory-chip-grid">
            {groups.map((group) => (
              <label className="memory-chip" key={group.id}>
                <NativeTextField
                  type="checkbox"
                  checked={planGroupSet.has(group.id)}
                  onChange={(event) => updatePlanGroup(group.id, event.target.checked)}
                />
                <span>{group.name}</span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <span>计划标签</span>
          <small>只为命中随机规则标签的历史生成复习计划，留空表示不限标签</small>
          <NativeTextField
            value={planTags.join('，')}
            placeholder="例如：高频，错题，面试"
            onChange={(event) => void onPersistSettings({ memoryPlanTags: splitDisplayConfigList(event.target.value) })}
          />
          {tagOptions.length ? (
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
          <small>{pausedGroupIds.length ? `已暂停 ${pausedGroupIds.length} 个素材库` : '暂停后保留计划和复习记录'}</small>
          <div className="memory-chip-grid">
            {groups.map((group) => (
              <label className="memory-chip" key={group.id}>
                <NativeTextField
                  type="checkbox"
                  checked={pausedGroupSet.has(group.id)}
                  onChange={(event) => updatePausedGroup(group.id, event.target.checked)}
                />
                <span>{group.name}</span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <span>暂停类别</span>
          <small>暂停后不进入今日和未来待复习，不删除历史计划</small>
          <div className="memory-chip-grid">
            {MEMORY_PAUSE_OPTIONS.map((option) => (
              <label className="memory-chip" key={option.value}>
                <NativeTextField
                  type="checkbox"
                  checked={pausedStateSet.has(option.value)}
                  onChange={(event) => updatePausedState(option.value, event.target.checked)}
                />
                <span>{option.label}</span>
                <em>{option.hint}</em>
              </label>
            ))}
          </div>
        </div>
      </div>
      <div className="button-row">
        <NativeButton className="native-action-button" onClick={onRequestNotificationPermission}>
          <Bell size={17} />
          <span>开启浏览器通知</span>
        </NativeButton>
        <NativeButton className="native-action-button" onClick={onBackfillMemory} disabled={!statusOk || busy}>
          <Clock3 size={17} />
          <span>旧历史加入记忆</span>
        </NativeButton>
        <NativeButton className="native-action-button" onClick={onUndoLastReview} disabled={!statusOk || busy}>
          <Undo2 size={17} />
          <span>撤销最近反馈</span>
        </NativeButton>
        <NativeButton className="native-action-button" onClick={onAdjustWeights} disabled={!statusOk || busy}>
          <RotateCcw size={17} />
          <span>重算记忆权重</span>
        </NativeButton>
        <NativeButton className="native-action-button" onClick={onExportReviews} disabled={!statusOk || busy}>
          <Download size={17} />
          <span>导出复习结果</span>
        </NativeButton>
      </div>
    </section>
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

// 中文注释：是什么：MemoryLeechPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
          <NativeButton className="native-action-button" type="button" onClick={onBatchPostpone} disabled={busy}>
            <Clock3 size={16} />
            <span>批量明日再练</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onBatchReset} disabled={busy}>
            <RotateCcw size={16} />
            <span>批量重置难记</span>
          </NativeButton>
        </div>
      ) : null}
      <div className="memory-upcoming-list">
        {reviews.length ? (
          reviews.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (review) => (
            <NativeButton
              className="memory-upcoming-row"
              key={review.id}
              onClick={
                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => void onLoadTimeline(review)}
            >
              <span>{review.effectiveDueAt}</span>
              <strong>
                {memorySourceName(review)}
                <small>{memoryReviewPreviewText(review)}</small>
              </strong>
              <em>忘记 {review.lapseCount} 次</em>
            </NativeButton>
          ))
        ) : (
          <NativeEmptyState
            className="native-empty-state"
            icon={<Brain size={22} />}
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
      </div>
    </section>
  )
}

// 中文注释：是什么：MemorySummaryGrid 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MemorySummaryGrid({ summary }: { summary: MemorySummary | undefined }) {
  return (
    <section className="memory-summary-grid">
      <div className="memory-stat">
        <span>待复习</span>
        <strong>{summary?.dueCount ?? 0}</strong>
      </div>
      <div className="memory-stat">
        <span>逾期</span>
        <strong>{summary?.overdueCount ?? 0}</strong>
      </div>
      <div className="memory-stat">
        <span>计划</span>
        <strong>{summary?.totalPlans ?? 0}</strong>
      </div>
      <div className="memory-stat">
        <span>实际记得</span>
        <strong>{summary?.recallRate ?? 0}%</strong>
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
        <span>连续</span>
        <strong>{summary?.currentStreak ?? 0} 天</strong>
      </div>
      <div className="memory-stat">
        <span>最长连续</span>
        <strong>{summary?.longestStreak ?? 0} 天</strong>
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
        <BarChart3 size={18} />
      </div>
      {groupStats.length || stateStats.length ? (
        <div className="memory-progress-grid">
          <div>
            <span className="memory-progress-title">素材库</span>
            {groupStats.map((row) => (
              <div className="memory-progress-row" key={`${row.groupId ?? 'mixed'}-${row.groupName}`}>
                <strong>{row.groupName || '未分组'}</strong>
                <small>{row.totalPlans} 个计划 · {row.dueCount} 个到期 · {row.reviewedCount} 次反馈</small>
                <em>{row.recallRate}%</em>
              </div>
            ))}
          </div>
          <div>
            <span className="memory-progress-title">阶段</span>
            {stateStats.map((row) => (
              <div className="memory-progress-row" key={row.state}>
                <strong>{row.state === 'learning' ? '学习中' : row.state === 'relearning' ? '重新学习' : '长期复习'}</strong>
                <small>{row.totalPlans} 个计划 · {row.dueCount} 个到期 · {row.reviewedCount} 次反馈</small>
                <em>{row.recallRate}%</em>
              </div>
            ))}
          </div>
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

// 中文注释：是什么：MemoryCurveCard 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MemoryCurveCard() {
  return (
    <section className="memory-curve-card">
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">自适应记忆曲线</span>
          <strong>反馈越准确，下一次间隔越适合个人</strong>
        </div>
        <Bell size={18} />
      </div>
      <svg className="memory-curve" viewBox="0 0 320 120" role="img">
        <path d="M18 22 C 62 46, 72 86, 96 94 C 126 74, 135 54, 154 34 C 184 58, 196 88, 220 96 C 252 76, 272 50, 302 26" />
        {[18, 96, 154, 220, 302].map(
          /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          (x, index) => (
          <circle cx={x} cy={[22, 94, 34, 96, 26][index]} r="4" key={x} />
        ))}
      </svg>
      <div className="memory-intervals">
        {['新学习', '10分钟', '困难 30分', '记得 1天', '熟练 3天', '动态增长'].map(
          /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          (label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </section>
  )
}

export type MemoryFuturePanelProps = {
  className?: string
  dayCounts: Array<{ date: string; count: number }>
  maxCount: number
}

// 中文注释：是什么：MemoryFuturePanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
  dayCounts: Array<{ date: string; count: number }>
  maxCount: number
}

export function MemoryReviewStatsPanel({ className, dayCounts, maxCount }: MemoryReviewStatsPanelProps) {
  return (
    <section className={className ? `memory-section ${className}` : 'memory-section'}>
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">最近 30 天</span>
          <strong>实际复习次数</strong>
        </div>
        <BarChart3 size={18} />
      </div>
      <div className="memory-bars">
        {dayCounts.length ? (
          dayCounts.map((day) => (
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

// 中文注释：是什么：MemoryUpcomingPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
      <div className="memory-upcoming-list">
        {reviews.length ? (
          reviews.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (review) => (
            <NativeButton
              className="memory-upcoming-row"
              key={review.id}
              onClick={
                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => void onLoadTimeline(review)}
            >
              <span>{review.effectiveDueAt}</span>
              <strong>
                {memorySourceName(review)}
                <small>{memoryReviewPreviewText(review)}</small>
              </strong>
              <em>预计记忆 {Math.round(review.retrievability)}%</em>
            </NativeButton>
          ))
        ) : (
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
      </div>
    </section>
  )
}
