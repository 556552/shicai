import './feedbackPanelStyleLoader'
import type { FeedbackDefinition, FeedbackEvent, FeedbackOption } from './feedbackSystem'
import {
  GENERATION_ASSESSMENT_DEFINITION,
  GENERATION_INTENT_DEFINITION,
  GENERATION_REASON_DEFINITION,
  feedbackOptionLabel,
} from './feedbackSystem'
import { NativeButton, NativeTextField } from '../ui/native'

// 展示短文案与持久化枚举分离，既有反馈事件继续使用原始值。
const GENERATION_ASSESSMENT_LABELS: Readonly<Record<string, string>> = {
  adopted: '采用',
  later: '稍后',
}

/** 旧枚举继续可选，展示位置由定义控制，不把不同原因合并成同一事件。 */
function GenerationOptionRow({ definition, value, onChange }: { definition: FeedbackDefinition; value: string; onChange: (value: string) => void }) {
  const additional = definition.options.filter((option) => option.placement === 'more')
  const renderOption = (option: FeedbackOption) => <NativeButton className="native-action-button" type="button" aria-pressed={value === option.value} key={option.value} onClick={() => onChange(option.value)}>{option.displayLabel ?? option.label}</NativeButton>
  return <div className="feedback-option-row" role="group" aria-label={definition.label}>
    {definition.options.filter((option) => option.placement !== 'more').map(renderOption)}
    {additional.length ? <details className="generation-feedback-more"><summary>更多{additional.some((option) => option.value === value) ? ` · ${feedbackOptionLabel(definition, value)}` : ''}</summary><div className="feedback-option-row">{additional.map(renderOption)}</div></details> : null}
  </div>
}

export type GenerationIntentPanelProps = {
  goal: string
  intent: string
  onGoalChange: (value: string) => void
  onIntentChange: (value: string) => void
  onClose?: () => void
}

/** 中文注释：意图输入保持可选且不参与随机计算，避免反馈功能改变既有生成语义。 */
export function GenerationIntentPanel({
  goal,
  intent,
  onGoalChange,
  onIntentChange,
}: GenerationIntentPanelProps) {
  return (
    <section className="generation-intent-panel" aria-label="本次生成意图">
      <div className="generation-feedback-heading">
        <strong>本次生成意图</strong>
        <small>可选，不参与随机计算</small>
      </div>
      <GenerationOptionRow definition={GENERATION_INTENT_DEFINITION} value={intent} onChange={onIntentChange} />
      <label className="generation-intent-field">
        <span>本次目标，可选</span>
        <NativeTextField
          aria-label="本次目标，可选"
          className="generation-intent-goal"
          maxLength={160}
          placeholder="可选：写下希望解决的问题"
          value={goal}
          onChange={(event) => onGoalChange(event.target.value)}
        />
      </label>
    </section>
  )
}

export type GenerationFeedbackPanelProps = {
  assessment?: FeedbackEvent
  enabled: boolean
  onAssess: (value: string, reason?: string) => void
  onCreateLibrary: () => void | Promise<void>
  onManageMemory: () => void | Promise<void>
  onOpenCenter: () => void
  onRegenerate: () => void | Promise<void>
}

export function GenerationFeedbackPanel({
  assessment,
  enabled,
  onAssess,
  onCreateLibrary,
  onManageMemory,
  onOpenCenter,
  onRegenerate,
}: GenerationFeedbackPanelProps) {
  if (!enabled) return null
  const value = assessment?.value ?? ''
  const reason = assessment?.reason ?? ''

  return (
    <section className="generation-feedback-panel" aria-label="结果反馈">
      <div className="generation-feedback-heading">
        <strong>结果反馈</strong>
        <small>{assessment
          ? `已记录：${GENERATION_ASSESSMENT_LABELS[value] ?? feedbackOptionLabel(GENERATION_ASSESSMENT_DEFINITION, value)}`
          : GENERATION_ASSESSMENT_DEFINITION.description}</small>
      </div>
      <div className="feedback-option-row" role="group" aria-label={GENERATION_ASSESSMENT_DEFINITION.label}>
        {GENERATION_ASSESSMENT_DEFINITION.options.map((option) => (
          <NativeButton
            className="native-action-button"
            data-feedback-value={option.value}
            data-tone={option.tone ?? 'neutral'}
            type="button"
            aria-pressed={value === option.value}
            key={option.value}
            onClick={() => onAssess(option.value)}
          >
            {GENERATION_ASSESSMENT_LABELS[option.value] ?? option.label}
          </NativeButton>
        ))}
      </div>

      {value === 'irrelevant' ? (
        <div className="generation-feedback-followup">
          <strong>为什么不相关？</strong>
          <GenerationOptionRow definition={GENERATION_REASON_DEFINITION} value={reason} onChange={(nextReason) => onAssess('irrelevant', nextReason)} />
          <NativeButton className="native-action-button primary" type="button" onClick={() => void onRegenerate()}>
            重新生成
          </NativeButton>
        </div>
      ) : null}

      {value === 'inspired' ? (
        <div className="generation-feedback-actions">
          <NativeButton className="native-action-button primary" type="button" onClick={() => void onCreateLibrary()}>
            转为素材库
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={() => void onManageMemory()}>
            加入复习
          </NativeButton>
        </div>
      ) : null}

      {value === 'adopted' || value === 'later' ? (
        <NativeButton className="feedback-next-action" type="button" onClick={onOpenCenter}>
          <span>{value === 'adopted' ? '稍后记录真实结果' : '已加入待闭环事项'}</span>
        </NativeButton>
      ) : null}
    </section>
  )
}
