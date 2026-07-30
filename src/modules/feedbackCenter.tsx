import {
  Activity,
  ArrowRight,
  Brain,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  Download,
  HeartPulse,
  History,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import {
  CHECK_IN_DEFINITIONS,
  GENERATION_ASSESSMENT_DEFINITION,
  REFLECTION_DEFINITION,
  feedbackLoops,
  feedbackOptionLabel,
  isFeedbackLoopDue,
  latestFeedbackCheckIns,
  type FeedbackActionRequest,
  type FeedbackContext,
  type FeedbackEvent,
  type FeedbackInsight,
  type FeedbackLoop,
  type FeedbackSettings,
  type FeedbackSummary,
} from './feedbackSystem'
import {
  DialogPortal,
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeSheet,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'

export type FeedbackCenterProps = {
  events: readonly FeedbackEvent[]
  insights: readonly FeedbackInsight[]
  onAction: (request: FeedbackActionRequest) => void
  onAssess: (loopId: string, value: string) => void
  onCheckIn: (context: 'learning' | 'life' | 'work', value: string) => void
  onClear: () => void
  onClose: () => void
  onExport: () => void
  onOpenHistory: (loop: FeedbackLoop) => void | Promise<void>
  onReflect: (loopId: string, value: string, note?: string) => void
  onSettingsChange: (patch: Partial<FeedbackSettings>) => void
  pending: readonly FeedbackLoop[]
  settings: FeedbackSettings
  summary: FeedbackSummary
}

function contextForDefinition(id: string): 'learning' | 'life' | 'work' {
  if (id.startsWith('learning')) return 'learning'
  if (id.startsWith('work')) return 'work'
  return 'life'
}

function contextIcon(context: FeedbackContext) {
  if (context === 'learning') return <Brain size={18} />
  if (context === 'work') return <BriefcaseBusiness size={18} />
  if (context === 'life') return <HeartPulse size={18} />
  return <Activity size={18} />
}

function formatFeedbackTime(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return value
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function loopTitle(loop: FeedbackLoop) {
  const goal = loop.intent?.meta?.goal
  if (typeof goal === 'string' && goal.trim()) return goal
  const source = loop.intent?.meta?.sourceLabel
  return typeof source === 'string' && source.trim() ? source : '一次生成结果'
}

function followUpLabel(loop: FeedbackLoop, now: Date) {
  if (isFeedbackLoopDue(loop, now)) return loop.assessment ? '现在可以确认真实结果' : '等待评价结果价值'
  return `计划 ${formatFeedbackTime(loop.followUpAt as string)} 确认`
}

export function FeedbackCenter({
  events,
  insights,
  onAction,
  onAssess,
  onCheckIn,
  onClear,
  onClose,
  onExport,
  onOpenHistory,
  onReflect,
  onSettingsChange,
  pending,
  settings,
  summary,
}: FeedbackCenterProps) {
  const [reflectionNotes, setReflectionNotes] = useState<Record<string, string>>({})
  const recentEvents = [...events]
    .reverse()
    .filter((event) => event.value !== 'history-linked')
    .slice(0, 16)
  const latestCheckIns = latestFeedbackCheckIns(events)
  const recentClosed = feedbackLoops(events)
    .filter((loop) => loop.context === 'generation' && loop.reflection)
    .sort((left, right) => Date.parse(right.closedAt ?? '') - Date.parse(left.closedAt ?? ''))
    .slice(0, 8)
  const now = new Date()
  const sortedPending = [...pending].sort((left, right) => {
    const dueDelta = Number(isFeedbackLoopDue(right, now)) - Number(isFeedbackLoopDue(left, now))
    if (dueDelta) return dueDelta
    return Date.parse(left.followUpAt ?? left.createdAt) - Date.parse(right.followUpAt ?? right.createdAt)
  })

  return (
    <DialogPortal>
      <NativeSheet
        className="feedback-center-sheet"
        description="把意图、行动、结果和调整连成可回看的主线；结构化信号同步到当前私有数据库，不保存正文。"
        label="反馈中心"
        onClose={onClose}
        title="反馈中心"
        footer={(
          <div className="feedback-center-footer">
            <NativeButton className="native-action-button" type="button" onClick={onExport} disabled={!events.length}>
              <Download size={16} />
              <span>导出反馈</span>
            </NativeButton>
            <NativeButton className="native-action-button danger-text" type="button" onClick={onClear} disabled={!events.length}>
              <Trash2 size={16} />
              <span>清空反馈</span>
            </NativeButton>
          </div>
        )}
      >
        <section className="feedback-summary-grid" aria-label="反馈摘要">
          <span><small>今日闭环</small><strong>{summary.closedToday}</strong></span>
          <span><small>现在待确认</small><strong>{summary.dueCount}</strong></span>
          <span><small>已安排</small><strong>{summary.scheduledCount}</strong></span>
          <span><small>7 日闭环率</small><strong>{Math.round(summary.closureRate * 100)}%</strong></span>
        </section>

        <section className="feedback-center-section">
          <header>
            <span><Sparkles size={18} /><strong>现在的状态</strong></span>
            <small>每次只需记录一个最贴近的状态</small>
          </header>
          <div className="feedback-check-in-grid">
            {CHECK_IN_DEFINITIONS.map((definition) => {
              const context = contextForDefinition(definition.id)
              const latest = latestCheckIns[context]
              const latestOption = definition.options.find((option) => option.value === latest?.value)
              const latestAction = latestOption?.action
              return (
                <article className="feedback-check-in-card" key={definition.id}>
                  <span className="feedback-check-in-title">
                    {contextIcon(context)}
                    <span><strong>{definition.label}</strong><small>{definition.description}</small></span>
                  </span>
                  <div className="feedback-option-row" role="group" aria-label={`${definition.label}状态`}>
                    {definition.options.map((option) => (
                      <NativeButton
                        className={latest?.value === option.value ? 'feedback-option active' : 'feedback-option'}
                        data-tone={option.tone ?? 'neutral'}
                        type="button"
                        aria-pressed={latest?.value === option.value}
                        key={option.value}
                        onClick={() => onCheckIn(context, option.value)}
                      >
                        {option.label}
                      </NativeButton>
                    ))}
                  </div>
                  {latest && latestOption ? (
                    <div className="feedback-check-in-response" data-tone={latestOption.tone ?? 'neutral'}>
                      <CheckCircle2 size={16} />
                      <span>
                        <strong>已记录 · {latestOption.label}</strong>
                        <small>{latestOption.description}</small>
                      </span>
                      {latestAction ? (
                        <NativeButton
                          className="feedback-inline-action"
                          type="button"
                          onClick={() => onAction({
                            action: latestAction,
                            context,
                            loopId: latest.loopId,
                            sourceId: `${definition.id}:${latestOption.value}`,
                          })}
                        >
                          <span>{latestAction.label}</span>
                          <ArrowRight size={14} />
                        </NativeButton>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              )
            })}
          </div>
        </section>

        <section className="feedback-center-section">
          <header>
            <span><CheckCircle2 size={18} /><strong>待闭环</strong></span>
            <small>{pending.length ? '确认真实结果，系统才知道什么真正有用' : '当前没有待确认事项'}</small>
          </header>
          {pending.length ? (
            <div className="feedback-pending-list">
              {sortedPending.slice(0, 12).map((loop) => (
                <article className="feedback-pending-card" key={loop.id}>
                  <span>
                    <strong>{loopTitle(loop)}</strong>
                    <small>{formatFeedbackTime(loop.createdAt)} · {loop.assessment
                      ? feedbackOptionLabel(GENERATION_ASSESSMENT_DEFINITION, loop.assessment.value)
                      : '尚未评价结果'}</small>
                    <small className="feedback-follow-up-time">
                      <CalendarClock size={13} />
                      {followUpLabel(loop, now)}
                    </small>
                  </span>
                  <div className="feedback-pending-actions">
                    {loop.assessment ? (
                      <NativeTextArea
                        aria-label={`${loopTitle(loop)}的复盘备注`}
                        className="feedback-reflection-note"
                        maxLength={500}
                        placeholder="可选：后来发生了什么，或下一次怎样调整"
                        rows={2}
                        value={reflectionNotes[loop.id] ?? ''}
                        onChange={(event) => setReflectionNotes((current) => ({
                          ...current,
                          [loop.id]: event.target.value,
                        }))}
                      />
                    ) : null}
                    <div className="feedback-pending-toolbar">
                      {loop.historyId ? (
                        <NativeButton
                          className="native-action-button"
                          type="button"
                          onClick={() => void onOpenHistory(loop)}
                        >
                          <History size={15} />
                          <span>查看原结果</span>
                        </NativeButton>
                      ) : null}
                      <div className="feedback-option-row" role="group" aria-label={`${loopTitle(loop)}的后续结果`}>
                        {(loop.assessment ? REFLECTION_DEFINITION : GENERATION_ASSESSMENT_DEFINITION).options.map((option) => (
                          <NativeButton
                            className="feedback-option"
                            data-tone={option.tone ?? 'neutral'}
                            type="button"
                            key={option.value}
                            onClick={() => loop.assessment
                              ? onReflect(loop.id, option.value, reflectionNotes[loop.id])
                              : onAssess(loop.id, option.value)}
                          >
                            {option.label}
                          </NativeButton>
                        ))}
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <NativeEmptyState
              description="采用、启发或稍后处理的结果会出现在这里。"
              icon={<CheckCircle2 size={22} />}
              title="所有事项都已闭环"
            />
          )}
        </section>

        {recentClosed.length ? (
          <section className="feedback-center-section">
            <header>
              <span><CheckCircle2 size={18} /><strong>最近闭环</strong></span>
              <small>回看真实结果与当时留下的调整</small>
            </header>
            <div className="feedback-closed-list">
              {recentClosed.map((loop) => {
                const reflection = loop.reflection
                if (!reflection) return null
                return (
                  <article className="feedback-closed-card" key={loop.id}>
                    <span>
                      <strong>{loopTitle(loop)}</strong>
                      <small>{formatFeedbackTime(loop.closedAt ?? reflection.createdAt)} · {
                        feedbackOptionLabel(REFLECTION_DEFINITION, reflection.value)
                      }</small>
                      {reflection.note ? <p>{reflection.note}</p> : null}
                    </span>
                    {loop.historyId ? (
                      <NativeButton
                        className="native-action-button"
                        type="button"
                        onClick={() => void onOpenHistory(loop)}
                      >
                        <History size={15} />
                        <span>查看原结果</span>
                      </NativeButton>
                    ) : null}
                  </article>
                )
              })}
            </div>
          </section>
        ) : null}

        <section className="feedback-center-section">
          <header>
            <span><Activity size={18} /><strong>洞察</strong></span>
            <small>只描述观察到的模式，不替您做决定</small>
          </header>
          <div className="feedback-insight-list">
            {insights.map((insight) => {
              const action = insight.action
              return (
                <article data-tone={insight.tone} key={insight.id}>
                  <strong>{insight.title}</strong>
                  <small>{insight.detail}</small>
                  {action ? (
                    <NativeButton
                      className="feedback-inline-action"
                      type="button"
                      onClick={() => onAction({
                        action,
                        context: insight.context,
                        sourceId: `insight:${insight.id}`,
                      })}
                    >
                      <span>{action.label}</span>
                      <ArrowRight size={14} />
                    </NativeButton>
                  ) : null}
                </article>
              )
            })}
          </div>
        </section>

        <section className="feedback-center-section">
          <header>
            <span><Activity size={18} /><strong>最近反馈</strong></span>
            <small>短暂提示消失后仍可在这里回看</small>
          </header>
          {recentEvents.length ? (
            <div className="feedback-timeline">
              {recentEvents.map((event) => (
                <span key={event.id}>
                  <i data-context={event.context}>{contextIcon(event.context)}</i>
                  <span>
                    <strong>{event.label}</strong>
                    <small>{formatFeedbackTime(event.createdAt)} · {event.source === 'system' ? '系统回应' : '主动记录'}</small>
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <NativeEmptyState
              description="完成一次生成评价或状态记录后，反馈会出现在这里。"
              icon={<Activity size={22} />}
              title="还没有反馈记录"
            />
          )}
        </section>

        <section className="feedback-center-section feedback-privacy-section">
          <header>
            <span><ShieldCheck size={18} /><strong>隐私与节奏</strong></span>
            <small>本机即时保存并同步结构化信号，不保存素材正文、生成正文、文件名、网址或访问凭据</small>
          </header>
          <div className="feedback-settings">
            <label className="native-toggle">
              <NativeTextField
                type="checkbox"
                checked={settings.enabled}
                onChange={(event) => onSettingsChange({ enabled: event.target.checked })}
              />
              <span>启用反馈层</span>
            </label>
            <label className="native-toggle">
              <NativeTextField
                type="checkbox"
                checked={settings.promptAfterGeneration}
                disabled={!settings.enabled}
                onChange={(event) => onSettingsChange({ promptAfterGeneration: event.target.checked })}
              />
              <span>生成后显示轻反馈</span>
            </label>
            <label className="native-toggle">
              <NativeTextField
                type="checkbox"
                checked={settings.captureSystemNotices}
                disabled={!settings.enabled}
                onChange={(event) => onSettingsChange({ captureSystemNotices: event.target.checked })}
              />
              <span>保留最近系统回应</span>
            </label>
            <label>
              <span>本地保留时间</span>
              <NativeMenu
                value={settings.retentionDays}
                disabled={!settings.enabled}
                onChange={(event) => onSettingsChange({ retentionDays: Number(event.target.value) })}
              >
                <option value={30}>30 天</option>
                <option value={90}>90 天</option>
                <option value={180}>180 天</option>
                <option value={365}>365 天</option>
              </NativeMenu>
            </label>
          </div>
        </section>
      </NativeSheet>
    </DialogPortal>
  )
}
