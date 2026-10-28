import { Lightbulb } from 'lucide-react'
import './feedbackPanelStyleLoader'
import '../styles/apple-memory-dialogs.css'
import memoryBrainAsset from '../assets/memory/brain.svg'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import { useId, useState, type ComponentProps, type ReactNode, type ChangeEvent } from 'react'
import type {
  MemoryCardCandidate,
  MemoryCardDetail,
  MemoryCardDraft,
  MemoryRating,
  MemoryReview,
} from './appSupport'
import { materialAssetImageSrc, memoryRatingLabel } from './appSupport'
import { LEARNING_CONFIDENCE_DEFINITION, type LearningConfidence } from './feedbackSystem'
import { MediaResultGrid } from '../resultView'
import { DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeTextArea, NativeTextField, useDismissTransition } from '../ui/native'
import { runUiAction } from '../ui/asyncAction'
import { useMobileTabBarLayout } from './useAppEnvironment'

type MediaResultGridProps = ComponentProps<typeof MediaResultGrid>
const memoryTimelineStatusLabels: Record<MemoryReview['status'], string> = { pending: '待复习', reviewed: '已完成', skipped: '已跳过', postponed: '已推迟' }

/** 设置与规则共用弹窗容器，字段和持久化仍由设置面板持有。 */
export function MemoryConfigurationDialog({ kind, busy, onClose, children }: {
  kind: 'settings' | 'rules'
  busy: boolean
  onClose: () => void
  children: ReactNode
}) {
  const title = kind === 'settings' ? '复习设置' : '复习规则'
  return (
    <DialogPortal>
      <NativeDialog
        className={`memory-dialog-panel memory-configuration-dialog memory-configuration-${kind}`}
        overlayClassName="memory-configuration-overlay"
        label={title}
        title={title}
        onClose={busy ? undefined : onClose}
        aria-busy={busy}
        data-dialog-busy={busy ? 'true' : undefined}
      >
        {children}
      </NativeDialog>
    </DialogPortal>
  )
}

export type MemoryStudyDialogProps = {
  review: MemoryReview
  detail: MemoryCardDetail | null
  busy: boolean
  confidence: LearningConfidence | ''
  answerVisible: boolean
  studyError: string
  noteDraft: string
  density: MediaResultGridProps['density']
  displayMode: MediaResultGridProps['displayMode']
  displayConfig: MediaResultGridProps['displayConfig']
  displayConfigs: MediaResultGridProps['displayConfigs']
  expandedKeys: MediaResultGridProps['expandedKeys']
  showDiagnostics: boolean
  onClose: () => void
  onConfidenceChange: (confidence: LearningConfidence) => void
  onShowAnswer: () => void
  onNoteDraftChange: (value: string) => void
  onSaveNote: () => void | Promise<void>
  onRate: (rating: MemoryRating) => void | Promise<void>
  onMaster: () => void | Promise<void>
  onResolveSnapshot: (strategy: 'keep' | 'update') => void | Promise<void>
  onFeedback: MediaResultGridProps['onFeedback']
  onCopyDisplay: MediaResultGridProps['onCopyDisplay']
  onToggleExpanded: MediaResultGridProps['onToggleExpanded']
  onOpenImage: MediaResultGridProps['onOpenImage']
}

export function MemoryStudyDialog({
  review,
  detail,
  busy,
  confidence,
  answerVisible,
  studyError,
  noteDraft,
  density,
  displayMode,
  displayConfig,
  displayConfigs,
  expandedKeys,
  showDiagnostics,
  onClose,
  onConfidenceChange,
  onShowAnswer,
  onNoteDraftChange,
  onSaveNote,
  onRate,
  onMaster,
  onResolveSnapshot,
  onFeedback,
  onCopyDisplay,
  onToggleExpanded,
  onOpenImage,
}: MemoryStudyDialogProps) {
  const [hintVisible, setHintVisible] = useState(false)
  const noteId = useId()
  // 弹窗标识素材来源，题目保留在回忆区，避免多卡复习时标题随题面重复。
  const sourceName = review.sourceLabel?.trim() || review.groupName?.trim()
  const assets = Array.isArray(detail?.assets) ? detail.assets : []
  const payload = detail?.payload
    ? {
      ...detail.payload,
      sequence: Array.isArray(detail.payload.sequence) ? detail.payload.sequence : [],
      items: detail.payload.items && typeof detail.payload.items === 'object' ? detail.payload.items : {},
    }
    : null
  const itemId = payload?.sequence[0]
  const item = itemId === undefined ? null : payload?.items[String(itemId)]
  const hasMedia = Boolean(assets.length || (item && item.itemType !== 'text'))
  const { closing, requestClose } = useDismissTransition(onClose)
  const leaveWorkspaceChrome = useMobileTabBarLayout()

  return (
    <DialogPortal>
    <section
      className={`memory-study-overlay${closing ? ' closing' : ''}`}
      role="dialog"
      aria-modal={!leaveWorkspaceChrome}
      {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
      aria-label="主动回忆"
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
    >
      <div className={`memory-study-panel memory-dialog-panel${review.snapshotOutdated ? ' memory-snapshot-panel' : ''}${closing ? ' closing' : ''}`}>
        <header className="memory-study-header memory-dialog-header">
          <div>
            {!review.snapshotOutdated ? <span className="eyebrow">主动回忆</span> : null}
            <strong>{!review.snapshotOutdated && sourceName ? `${sourceName} · 主动回忆` : '主动回忆'}</strong>
            {!review.snapshotOutdated ? <p>
              记忆概率 {Math.round(review.retrievability)}% · 难度{' '}
              {review.difficulty.toFixed(1)} · 已复习{' '}
              {review.reviewCount} 次
            </p> : null}
          </div>
          <NativeButton
            className="native-icon-action"
            title="关闭复习"
            aria-label="关闭复习"
            onClick={requestClose}
            disabled={busy}
          >
            <NativeCloseIcon />
          </NativeButton>
        </header>

        <div className="memory-dialog-body memory-study-body">
        {review.snapshotOutdated ? (
          <aside className="memory-snapshot-warning" role="status">
            <div>
              <span>原素材已更新。请选择继续使用这张卡保存的旧快照，或用最新素材更新答案。</span>
            </div>
            <div className="button-row">
              <NativeButton className="native-action-button" onClick={() => void onResolveSnapshot('keep')} disabled={busy}>
                继续旧快照
              </NativeButton>
              <NativeButton className="native-action-button primary" onClick={() => void onResolveSnapshot('update')} disabled={busy}>
                更新卡片
              </NativeButton>
            </div>
          </aside>
        ) : null}

        {!answerVisible ? (
          <div className="memory-recall-prompt">
            <NativeAssetIcon asset={memoryBrainAsset} size={40} />
            <strong>{detail?.front || review.front || '请回忆这张卡片'}</strong>
            <p>先在心中作答，完成主动回忆后再显示答案。</p>
            {detail?.hint ? (
              hintVisible ? (
                <p className="memory-card-hint"><Lightbulb size={16} />{detail.hint}</p>
              ) : (
                <NativeButton onClick={() => setHintVisible(true)} disabled={busy}>
                  显示提示
                </NativeButton>
              )
            ) : null}
            {!review.snapshotOutdated ? <div className="memory-confidence-panel">
              <span>
                <strong>{LEARNING_CONFIDENCE_DEFINITION.label}</strong>
                <small>{LEARNING_CONFIDENCE_DEFINITION.description}</small>
              </span>
              <div className="feedback-option-row" role="group" aria-label={LEARNING_CONFIDENCE_DEFINITION.label}>
                {LEARNING_CONFIDENCE_DEFINITION.options.map((option) => (
                  <NativeButton
                    className={confidence === option.value ? 'feedback-option active' : 'feedback-option'}
                    type="button"
                    aria-pressed={confidence === option.value}
                    key={option.value}
                    onClick={() => onConfidenceChange(option.value as LearningConfidence)}
                  >
                    {option.label}
                  </NativeButton>
                ))}
              </div>
            </div> : null}
            <NativeButton
              className="native-action-button primary"
              onClick={onShowAnswer}
              disabled={busy || review.snapshotOutdated}
            >
              <span>{review.snapshotOutdated ? '显示答案' : '显示内容'}</span>
            </NativeButton>
          </div>
        ) : (
          <>
            {hasMedia && payload ? (
              <div className="memory-answer-media">
                <MediaResultGrid
                  payload={payload}
                  assets={assets}
                  visibleLimit={1}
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
              </div>
            ) : (
              <article className="memory-answer-media memory-card-answer">
                <span>答案</span>
                <p>{detail?.answer || review.answer}</p>
              </article>
            )}
            {detail?.explanation ? (
              <article className="memory-card-explanation">
                <span>解析</span>
                <p>{detail.explanation}</p>
              </article>
            ) : null}
            <footer className="memory-rating-bar">
              <div>
                <span>选择一项反馈，保存并安排下次复习</span>
                <strong>反馈将决定下一次复习时间</strong>
                <div className="memory-note-field">
                  <label htmlFor={noteId}>复习卡片备注</label>
                  <NativeTextArea
                    id={noteId}
                    value={noteDraft}
                    rows={1}
                    maxLength={2000}
                    onChange={(event) => onNoteDraftChange(event.target.value)}
                    disabled={busy}
                  />
                </div>
                <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onSaveNote)} disabled={busy}>
                  <span>保存备注</span>
                </NativeButton>
                {studyError ? <em role="alert">{studyError}</em> : null}
              </div>
              {/* 评级按钮显式复用动作底座与主按钮状态，避免自定义类退回浏览器默认外观。 */}
              <div className="memory-rating-buttons">
                <NativeButton className="native-action-button memory-rating again" onClick={
                  () => void onRate('again')} disabled={busy}>
                  <span>忘记</span>
                  <em>10分钟</em>
                </NativeButton>
                <NativeButton className="native-action-button memory-rating hard" onClick={
                  () => void onRate('hard')} disabled={busy}>
                  <span>困难</span>
                  <em>较快再练</em>
                </NativeButton>
                <NativeButton className="native-action-button memory-rating good" onClick={
                  () => void onRate('good')} disabled={busy}>
                  <span>记得</span>
                  <em>正常间隔</em>
                </NativeButton>
                <NativeButton className="native-action-button memory-rating easy" onClick={
                  () => void onRate('easy')} disabled={busy}>
                  <span>熟练</span>
                  <em>延长间隔</em>
                </NativeButton>
                <NativeButton className="native-action-button memory-rating mastered" onClick={() => void onMaster()} disabled={busy}>
                  <span>已掌握</span>
                  <em>移出计划</em>
                </NativeButton>
              </div>
            </footer>
          </>
        )}
        </div>
        {review.snapshotOutdated ? <footer className="memory-dialog-footer"><NativeButton onClick={requestClose} disabled={busy}>关闭</NativeButton></footer> : null}
      </div>
    </section>
    </DialogPortal>
  )
}

export type MemoryCardManagerDialogProps = {
  candidates: MemoryCardCandidate[]
  busy: boolean
  onClose: () => void
  onSave: (cards: MemoryCardDraft[]) => void | Promise<void>
}

export function MemoryCardManagerDialog({
  candidates,
  busy,
  onClose,
  onSave,
}: MemoryCardManagerDialogProps) {
  const [drafts, setDrafts] = useState(() => candidates.map((candidate) => ({ ...candidate })))
  // 编辑对象独立于复习范围；取消勾选或切换卡片都保留已经输入的草稿。
  const [editingPosition, setEditingPosition] = useState(() => (candidates.find((card) => card.selected) ?? candidates[0])?.position ?? null)
  const editingCard = drafts.find((card) => card.position === editingPosition) ?? null
  const selectedCount = drafts.filter((card) => card.selected).length
  const hasExistingCards = candidates.some((card) => card.cardId !== null)
  const [removeConfirmed, setRemoveConfirmed] = useState(false)
  const validationId = useId()
  const invalidSelection = drafts.some((card) => card.selected && (!card.front.trim() || !card.answer.trim()))
  const updateDraft = (position: number, patch: Partial<MemoryCardCandidate>) => {
    setRemoveConfirmed(false)
    setDrafts((current) => current.map((card) => card.position === position ? { ...card, ...patch } : card))
  }
  const { closing, requestClose } = useDismissTransition(onClose)

  const cardActions = (
    <div className="button-row memory-card-manager-actions">
      <NativeButton className="native-action-button" onClick={() => { setRemoveConfirmed(false); setDrafts((current) => current.map((card) => ({ ...card, selected: true }))) }} disabled={busy}>
        全选
      </NativeButton>
      <NativeButton className="native-action-button" onClick={() => { setRemoveConfirmed(false); setDrafts((current) => current.map((card) => ({ ...card, selected: false }))) }} disabled={busy}>
        清空
      </NativeButton>
    </div>
  )
  const cardList = (
    <div className="memory-card-manager-list">
      {drafts.map((card) => (
        <article className={`memory-card-editor${card.selected ? ' selected' : ''}${card.position === editingPosition ? ' editing' : ''}`} key={card.itemKey}>
          {card.assets[0] ? (
            <img
              className="memory-card-thumbnail"
              src={materialAssetImageSrc(card.assets[0], 'thumbnail')}
              alt={card.assets[0].fileName || `第 ${card.position + 1} 项`}
            />
          ) : null}
          <NativeCheckbox
            rootClassName="memory-card-select"
            aria-label={`选择第 ${card.position + 1} 项`}
            checked={card.selected}
            disabled={busy}
            onChange={(event) => updateDraft(card.position, { selected: event.target.checked })}
          />
          <div className="memory-card-edit-target">
            <strong>第 {card.position + 1} 项</strong>
            <small>{card.hasMedia ? '图片' : '文本'}</small>
          </div>
          <NativeButton className="native-action-button memory-card-edit-button" aria-label={`编辑第 ${card.position + 1} 项`} aria-pressed={card.position === editingPosition} disabled={busy} onClick={() => { setRemoveConfirmed(false); setEditingPosition(card.position) }}>
            编辑
          </NativeButton>
        </article>
      ))}
    </div>
  )
  const renderCardField = (key: 'front' | 'answer' | 'hint' | 'explanation', label: string) => {
    if (!editingCard) return null
    const required = key === 'front' || key === 'answer'
    const invalid = editingCard.selected && required && !editingCard[key].trim()
    const props = {
      disabled: busy,
      value: editingCard[key],
      'aria-invalid': invalid || undefined,
      'aria-describedby': invalid ? validationId : undefined,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => updateDraft(editingCard.position, { [key]: event.target.value }),
    }
    return (
      <label key={key}>
        <span>{label}</span>
        {key === 'front' ? <NativeTextField {...props} /> : <NativeTextArea {...props} rows={1} placeholder={required ? undefined : '可选'} />}
      </label>
    )
  }
  // 校验态收拢为修复视图，完整草稿与其他卡片仍保留在可展开区域。
  return (
    <DialogPortal>
      <section className={`confirm-overlay${closing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label="管理原子记忆卡片">
        <div className={`confirm-dialog memory-card-manager-dialog memory-dialog-panel${invalidSelection ? ' memory-card-manager-invalid' : ''}${closing ? ' closing' : ''}`}>
          <header className="memory-dialog-header">
            <h2>管理原子记忆卡片</h2>
            <NativeButton className="native-icon-action" title="关闭" aria-label="关闭" onClick={requestClose} disabled={busy}>
              <NativeCloseIcon />
            </NativeButton>
          </header>
          <div className="memory-dialog-body">
            <div className="memory-card-manager-summary">
              <strong>已选择 {selectedCount} / {drafts.length} 个结果项</strong>
              {!invalidSelection ? <span>原子记忆卡片</span> : null}
            </div>
          {!invalidSelection ? cardActions : null}
          {!invalidSelection ? cardList : null}
          {editingCard ? (
            <div className="memory-card-fields" role="group" aria-label={`第 ${editingCard.position + 1} 项卡片内容`}>
              {renderCardField('front', '正面')}
              {renderCardField('answer', '答案')}
              {!invalidSelection ? <>{renderCardField('hint', '提示')}{renderCardField('explanation', '解析')}</> : null}
            </div>
          ) : <p className="helper-text">暂无可编辑的结果项。</p>}
          {invalidSelection || selectedCount === 0 ? <p id={validationId} className="helper-text memory-card-validation" role="status">{selectedCount === 0 ? '请至少选择一张卡片。' : '选中的卡片需要填写正面和答案。'}</p> : null}
          {invalidSelection ? (
            <details className="memory-card-advanced">
              <summary>其他卡片与更多字段</summary>
              {cardActions}
              {cardList}
              <div className="memory-card-fields">{renderCardField('hint', '提示')}{renderCardField('explanation', '解析')}</div>
            </details>
          ) : null}
          </div>
          <footer className="memory-dialog-footer">
            {hasExistingCards && selectedCount === 0 ? <NativeButton className="native-action-button danger-text" disabled={busy} onClick={() => {
              if (!removeConfirmed) { setRemoveConfirmed(true); return }
              return onSave([])
            }}>{removeConfirmed ? '确认移除本次全部复习卡片' : '移除本次复习卡片'}</NativeButton> : null}
            <NativeButton className="native-action-button" onClick={requestClose} disabled={busy}>取消</NativeButton>
            <NativeButton
              className="native-action-button primary"
              onClick={() => void onSave(drafts.filter((card) => card.selected).map((card) => ({
                position: card.position,
                front: card.front,
                answer: card.answer,
                hint: card.hint,
                explanation: card.explanation,
              })))}
              disabled={busy || selectedCount === 0 || invalidSelection} aria-describedby={invalidSelection || selectedCount === 0 ? validationId : undefined}
            >
              保存复习范围
            </NativeButton>
          </footer>
        </div>
      </section>
    </DialogPortal>
  )
}

export type MemoryTimelineDialogProps = {
  title: string
  reviews: MemoryReview[]
  onClose: () => void
}

export function MemoryTimelineDialog({
  title,
  reviews,
  onClose,
}: MemoryTimelineDialogProps) {
  const { closing, requestClose } = useDismissTransition(onClose)
  const sourceName = reviews[0]?.sourceLabel?.trim() || reviews[0]?.groupName?.trim() || title
  return (
    <DialogPortal>
    <section className={`confirm-overlay${closing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label="完整复习时间轴">
      <div className={`confirm-dialog memory-timeline-dialog memory-dialog-panel${closing ? ' closing' : ''}`}>
        <header className="memory-dialog-header">
          <div>
            <span className="eyebrow">完整时间轴</span>
            <strong>{sourceName}</strong>
          </div>
          <NativeButton
            className="native-icon-action"
            title="关闭时间轴"
            aria-label="关闭时间轴"
            onClick={requestClose}
          >
            <NativeCloseIcon />
          </NativeButton>
        </header>
        <div className="memory-dialog-body">
        <strong className="memory-timeline-heading">完整时间轴</strong>
        <div className="memory-timeline">
          {reviews.map(
            (review) => (
            <div className={`memory-timeline-node ${review.status}`} key={review.id}>
              <span>{review.stage}</span>
              <div>
                <strong>
                  {review.rating ? memoryRatingLabel(review.rating) : memoryTimelineStatusLabels[review.status]} ·{' '}
                  {review.intervalLabel}
                </strong>
                <em>{review.effectiveDueAt}</em>
              </div>
            </div>
          ))}
        </div>
        </div>
        <footer className="memory-dialog-footer"><NativeButton onClick={requestClose}>关闭</NativeButton></footer>
      </div>
    </section>
    </DialogPortal>
  )
}