import { BarChart3, Bell, Brain, Clock3, Undo2 } from 'lucide-react'
import {
  memorySourceName,
  type AppSettings,
  type MemoryReview,
  type MemorySummary,
} from './appSupport'
import {
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeTextField
} from '../ui/native'

function scrollMemoryPageToTop() {
  document.querySelector('.memory-page')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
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

export type MemorySettingsPanelProps = {
  settings: AppSettings | null
  statusOk: boolean
  busy: boolean
  onPersistSettings: (partial: Partial<AppSettings>) => void | Promise<void>
  onRequestNotificationPermission: () => void | Promise<void>
  onBackfillMemory: () => void | Promise<void>
  onUndoLastReview: () => void | Promise<void>
}

export function MemorySettingsPanel({
  settings,
  statusOk,
  busy,
  onPersistSettings,
  onRequestNotificationPermission,
  onBackfillMemory,
  onUndoLastReview,
}: MemorySettingsPanelProps) {
  return (
    <section className="memory-settings">
      <div>
        <span className="eyebrow">个人记忆</span>
        <strong>主动回忆，自适应间隔，19 点汇总</strong>
      </div>
      <div className="memory-setting-grid">
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={settings?.memoryEnabled ?? true}
            onChange={(event) => void onPersistSettings({ memoryEnabled: event.target.checked })}
          />
          <span>启用记忆</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={settings?.memoryAutoAddHistory ?? true}
            onChange={(event) => void onPersistSettings({ memoryAutoAddHistory: event.target.checked })}
          />
          <span>生成后自动加入</span>
        </label>
        <label>
          <span>汇总时间</span>
          <NativeTextField
            type="time"
            value={settings?.memoryNotifyTime ?? '19:00'}
            onChange={(event) => void onPersistSettings({ memoryNotifyTime: event.target.value })}
          />
        </label>
        <label>
          <span>每日展示上限</span>
          <NativeTextField
            type="number"
            min={10}
            max={500}
            value={settings?.memoryMaxDailyReviews ?? 50}
            onChange={(event) => void onPersistSettings({ memoryMaxDailyReviews: Number(event.target.value) })}
          />
        </label>
        <label>
          <span>目标记忆率</span>
          <NativeMenu
            value={settings?.memoryDesiredRetention ?? 0.9}
            onChange={(event) => void onPersistSettings({ memoryDesiredRetention: Number(event.target.value) })}
          >
            <option value={0.85}>轻松 85%</option>
            <option value={0.9}>均衡 90%</option>
            <option value={0.93}>强化 93%</option>
            <option value={0.95}>高强度 95%</option>
          </NativeMenu>
        </label>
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
      </div>
    </section>
  )
}

export type MemoryLeechPanelProps = {
  className?: string
  reviews: MemoryReview[]
  onLoadTimeline: (review: MemoryReview) => void | Promise<void>
}

export function MemoryLeechPanel({ className, reviews, onLoadTimeline }: MemoryLeechPanelProps) {
  return (
    <section className={className ? `memory-section ${className}` : 'memory-section'}>
      <div className="memory-section-head">
        <div>
          <span className="eyebrow">难记项专项</span>
          <strong>{reviews.length} 条需要重点复习</strong>
        </div>
        <Brain size={18} />
      </div>
      <div className="memory-upcoming-list">
        {reviews.length ? (
          reviews.map((review) => (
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
        <span>已反馈</span>
        <strong>{summary?.reviewedCount ?? 0}</strong>
      </div>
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
        <Bell size={18} />
      </div>
      <svg className="memory-curve" viewBox="0 0 320 120" role="img">
        <path d="M18 22 C 62 46, 72 86, 96 94 C 126 74, 135 54, 154 34 C 184 58, 196 88, 220 96 C 252 76, 272 50, 302 26" />
        {[18, 96, 154, 220, 302].map((x, index) => (
          <circle cx={x} cy={[22, 94, 34, 96, 26][index]} r="4" key={x} />
        ))}
      </svg>
      <div className="memory-intervals">
        {['新学习', '10分钟', '困难 30分', '记得 1天', '熟练 3天', '动态增长'].map((label) => (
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
      <div className="memory-upcoming-list">
        {reviews.length ? (
          reviews.map((review) => (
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
