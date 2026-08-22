import { ArrowRight, Brain, ListPlus, RefreshCw, Sparkles } from 'lucide-react'
import './feedbackPanelStyleLoader'
import type { FeedbackEvent } from './feedbackSystem'
import {
  GENERATION_ASSESSMENT_DEFINITION,
  GENERATION_INTENT_DEFINITION,
  GENERATION_REASON_DEFINITION,
  feedbackOptionLabel,
} from './feedbackSystem'
import { NativeButton, NativeTextField } from '../ui/native'

export type GenerationIntentPanelProps = {
  goal: string
  intent: string
  onGoalChange: (value: string) => void
  onIntentChange: (value: string) => void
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
      <span className="feedback-panel-copy">
        <Sparkles size={17} />
        <span>
          <strong>{GENERATION_INTENT_DEFINITION.label}</strong>
          <small>{GENERATION_INTENT_DEFINITION.description}</small>
        </span>
      </span>
      <div className="feedback-option-row" role="group" aria-label={GENERATION_INTENT_DEFINITION.label}>
        {GENERATION_INTENT_DEFINITION.options.map((option) => (
          <NativeButton
            className={intent === option.value ? 'feedback-option active' : 'feedback-option'}
            type="button"
            aria-pressed={intent === option.value}
            key={option.value}
            onClick={() => onIntentChange(option.value)}
          >
            {option.label}
          </NativeButton>
        ))}
      </div>
      <NativeTextField
        aria-label="本次目标，可选"
        className="generation-intent-goal"
        maxLength={160}
        placeholder="可选：写下希望解决的问题"
        value={goal}
        onChange={(event) => onGoalChange(event.target.value)}
      />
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
        <span>
          <strong>{GENERATION_ASSESSMENT_DEFINITION.label}</strong>
          <small>{assessment
            ? `已记录：${feedbackOptionLabel(GENERATION_ASSESSMENT_DEFINITION, value)}`
            : GENERATION_ASSESSMENT_DEFINITION.description}</small>
        </span>
        <div className="feedback-option-row" role="group" aria-label={GENERATION_ASSESSMENT_DEFINITION.label}>
          {GENERATION_ASSESSMENT_DEFINITION.options.map((option) => (
            <NativeButton
              className={value === option.value ? 'feedback-option active' : 'feedback-option'}
              data-tone={option.tone ?? 'neutral'}
              type="button"
              aria-pressed={value === option.value}
              key={option.value}
              onClick={() => onAssess(option.value)}
            >
              {option.label}
            </NativeButton>
          ))}
        </div>
      </div>

      {value === 'irrelevant' ? (
        <div className="generation-feedback-followup">
          <span>{GENERATION_REASON_DEFINITION.label}</span>
          <div className="feedback-option-row" role="group" aria-label={GENERATION_REASON_DEFINITION.label}>
            {GENERATION_REASON_DEFINITION.options.map((option) => (
              <NativeButton
                className={reason === option.value ? 'feedback-reason active' : 'feedback-reason'}
                type="button"
                aria-pressed={reason === option.value}
                key={option.value}
                onClick={() => onAssess('irrelevant', option.value)}
              >
                {option.label}
              </NativeButton>
            ))}
          </div>
          <NativeButton className="native-action-button" type="button" onClick={() => void onRegenerate()}>
            <RefreshCw size={15} />
            <span>重新生成</span>
          </NativeButton>
        </div>
      ) : null}

      {value === 'inspired' ? (
        <div className="generation-feedback-actions">
          <NativeButton className="native-action-button" type="button" onClick={() => void onCreateLibrary()}>
            <ListPlus size={15} />
            <span>转为素材库</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={() => void onManageMemory()}>
            <Brain size={15} />
            <span>加入复习</span>
          </NativeButton>
        </div>
      ) : null}

      {value === 'adopted' || value === 'later' ? (
        <NativeButton className="feedback-next-action" type="button" onClick={onOpenCenter}>
          <span>{value === 'adopted' ? '稍后记录真实结果' : '已加入待闭环事项'}</span>
          <ArrowRight size={15} />
        </NativeButton>
      ) : null}
    </section>
  )
}
