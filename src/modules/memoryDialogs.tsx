import { BookOpen, Brain, Check, Clock3, X } from 'lucide-react'
import type { ComponentProps } from 'react'
import type { HistoryResultDetail, MemoryRating, MemoryReview } from './appSupport'
import { memoryRatingLabel, memorySourceName } from './appSupport'
import { MediaResultGrid, TextResultPreview } from '../resultView'
import { DialogPortal, NativeButton, NativeTextArea } from '../ui/native'

type MediaResultGridProps = ComponentProps<typeof MediaResultGrid>
type TextResultPreviewProps = ComponentProps<typeof TextResultPreview>

export type MemoryStudyDialogProps = {
  review: MemoryReview
  detail: HistoryResultDetail | null
  busy: boolean
  answerVisible: boolean
  studyError: string
  noteDraft: string
  visibleLimit: number
  mediaPageSize: number
  textPageSize: number
  fallbackItems: string[]
  density: MediaResultGridProps['density']
  displayMode: MediaResultGridProps['displayMode']
  displayConfig: MediaResultGridProps['displayConfig']
  displayConfigs: MediaResultGridProps['displayConfigs']
  expandedKeys: MediaResultGridProps['expandedKeys']
  showDiagnostics: boolean
  onClose: () => void
  onShowAnswer: () => void
  onNoteDraftChange: (value: string) => void
  onSaveNote: () => void | Promise<void>
  onLoadMorePayload: () => void
  onLoadMoreText: () => void
  onRate: (rating: MemoryRating) => void | Promise<void>
  onFeedback: MediaResultGridProps['onFeedback']
  onCopyDisplay: MediaResultGridProps['onCopyDisplay']
  onToggleExpanded: MediaResultGridProps['onToggleExpanded']
  onOpenImage: MediaResultGridProps['onOpenImage']
}

// 中文注释：是什么：MemoryStudyDialog 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MemoryStudyDialog({
  review,
  detail,
  busy,
  answerVisible,
  studyError,
  noteDraft,
  visibleLimit,
  mediaPageSize,
  textPageSize,
  fallbackItems,
  density,
  displayMode,
  displayConfig,
  displayConfigs,
  expandedKeys,
  showDiagnostics,
  onClose,
  onShowAnswer,
  onNoteDraftChange,
  onSaveNote,
  onLoadMorePayload,
  onLoadMoreText,
  onRate,
  onFeedback,
  onCopyDisplay,
  onToggleExpanded,
  onOpenImage,
}: MemoryStudyDialogProps) {
  const hasPayload = Boolean(detail?.payload)
  const payloadTotal = detail?.payload?.sequence.length ?? 0
  const visiblePayloadCount = Math.min(visibleLimit, payloadTotal)
  const visibleTextCount = Math.min(visibleLimit, fallbackItems.length)
  const hiddenTextCount = Math.max(0, fallbackItems.length - visibleTextCount)

  return (
    <section
      className="memory-study-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="主动回忆"
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
    >
      <div className="memory-study-panel">
        <header className="memory-study-header">
          <div>
            <span className="eyebrow">主动回忆</span>
            <strong>{memorySourceName(review)}</strong>
            <p>
              记忆概率 {Math.round(review.retrievability)}% · 难度{' '}
              {review.difficulty.toFixed(1)} · 已复习{' '}
              {review.reviewCount} 次
            </p>
          </div>
          <NativeButton
            className="native-icon-action"
            title="关闭复习"
            aria-label="关闭复习"
            onClick={onClose}
            disabled={busy}
          >
            <X size={20} />
          </NativeButton>
        </header>

        {!answerVisible ? (
          <div className="memory-recall-prompt">
            <Brain size={40} />
            <strong>先不要看内容</strong>
            <p>请回忆这次历史中包含的知识点。完成回忆后再显示答案。</p>
            <NativeButton
              className="native-action-button primary"
              onClick={onShowAnswer}
            >
              <BookOpen size={18} />
              <span>显示内容</span>
            </NativeButton>
          </div>
        ) : (
          <>
            {hasPayload && detail?.payload ? (
              <div className="memory-answer-media">
                <MediaResultGrid
                  payload={detail.payload}
                  assets={detail.assets}
                  visibleLimit={visibleLimit}
                  density={density}
                  displayMode={displayMode}
                  displayConfig={displayConfig}
                  displayConfigs={displayConfigs}
                  expandedKeys={expandedKeys}
                  showDiagnostics={showDiagnostics}
                  onFeedback={onFeedback}
                  onCopyDisplay={onCopyDisplay}
                  onToggleExpanded={onToggleExpanded}
                  fullscreen
                  onOpenImage={onOpenImage}
                />
                {visiblePayloadCount < payloadTotal ? (
                  <NativeButton
                    className="memory-show-more"
                    onClick={onLoadMorePayload}
                  >
                    继续显示 {Math.min(mediaPageSize, payloadTotal - visiblePayloadCount)} 条，剩余 {payloadTotal - visiblePayloadCount} 条
                  </NativeButton>
                ) : null}
              </div>
            ) : (
              <div className="memory-answer-grid">
                <TextResultPreview
                  items={fallbackItems}
                  visibleLimit={visibleLimit}
                  density={density as TextResultPreviewProps['density']}
                  displayMode={displayMode as TextResultPreviewProps['displayMode']}
                  displayConfig={displayConfig}
                  expandedKeys={expandedKeys}
                  showDiagnostics={showDiagnostics}
                  onFeedback={onFeedback}
                  onCopyDisplay={onCopyDisplay}
                  onToggleExpanded={onToggleExpanded}
                  fullscreen
                />
                {hiddenTextCount ? (
                  <NativeButton
                    className="memory-show-more"
                    onClick={onLoadMoreText}
                  >
                    继续显示 {Math.min(textPageSize, hiddenTextCount)} 条，剩余 {hiddenTextCount} 条
                  </NativeButton>
                ) : null}
              </div>
            )}
            <footer className="memory-rating-bar">
              <div>
                <span>根据刚才的真实回忆情况选择</span>
                <strong>反馈将决定下一次复习时间</strong>
                <label className="memory-note-field">
                  <NativeTextArea
                    value={noteDraft}
                    placeholder="复习卡片备注"
                    rows={3}
                    maxLength={2000}
                    onChange={(event) => onNoteDraftChange(event.target.value)}
                    disabled={busy}
                  />
                  <NativeButton className="native-action-button" type="button" onClick={onSaveNote} disabled={busy}>
                    <Check size={16} />
                    <span>保存备注</span>
                  </NativeButton>
                </label>
                {hasPayload && payloadTotal > visiblePayloadCount ? (
                  <small>已先显示 {visiblePayloadCount} / {payloadTotal} 条</small>
                ) : fallbackItems.length > visibleTextCount ? (
                  <small>已先显示 {visibleTextCount} / {fallbackItems.length} 条</small>
                ) : null}
                {studyError ? <em role="alert">{studyError}</em> : null}
              </div>
              <div className="memory-rating-buttons">
                <NativeButton className="memory-rating again" onClick={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onRate('again')} disabled={busy}>
                  <X size={17} />
                  <span>忘记</span>
                  <em>10 分钟</em>
                </NativeButton>
                <NativeButton className="memory-rating hard" onClick={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onRate('hard')} disabled={busy}>
                  <Clock3 size={17} />
                  <span>困难</span>
                  <em>较快再练</em>
                </NativeButton>
                <NativeButton className="memory-rating good" onClick={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onRate('good')} disabled={busy}>
                  <Check size={17} />
                  <span>记得</span>
                  <em>正常间隔</em>
                </NativeButton>
                <NativeButton className="memory-rating easy" onClick={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onRate('easy')} disabled={busy}>
                  <Brain size={17} />
                  <span>熟练</span>
                  <em>延长间隔</em>
                </NativeButton>
              </div>
            </footer>
          </>
        )}
      </div>
    </section>
  )
}

export type MemoryTimelineDialogProps = {
  title: string
  reviews: MemoryReview[]
  onClose: () => void
}

// 中文注释：是什么：MemoryTimelineDialog 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MemoryTimelineDialog({
  title,
  reviews,
  onClose,
}: MemoryTimelineDialogProps) {
  return (
    <DialogPortal>
    <section className="confirm-overlay" role="dialog" aria-modal="true" aria-label="完整复习时间轴">
      <div className="confirm-dialog memory-timeline-dialog">
        <div className="memory-section-head">
          <div>
            <span className="eyebrow">完整时间轴</span>
            <strong>{title}</strong>
          </div>
          <NativeButton
            className="native-icon-action"
            title="关闭时间轴"
            aria-label="关闭时间轴"
            onClick={onClose}
          >
            <X size={17} />
          </NativeButton>
        </div>
        <div className="memory-timeline">
          {reviews.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (review) => (
            <div className={`memory-timeline-node ${review.status}`} key={review.id}>
              <span>{review.stage}</span>
              <div>
                <strong>
                  {review.rating ? `${memoryRatingLabel(review.rating)} · ` : ''}
                  {review.intervalLabel}
                </strong>
                <em>{review.effectiveDueAt}</em>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
    </DialogPortal>
  )
}
