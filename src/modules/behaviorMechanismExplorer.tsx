import { ArrowRight, BrainCircuit, FlaskConical, ShieldCheck, Target } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  BEHAVIOR_MECHANISM_DOMAIN_LABELS,
  BEHAVIOR_MECHANISM_EVIDENCE_LABELS,
  BEHAVIOR_MECHANISM_GOAL_LABELS,
  BEHAVIOR_MECHANISM_STAGE_LABELS,
  buildBehaviorMechanismTrainingDraft,
  recommendBehaviorMechanisms,
  type BehaviorMechanismDomain,
  type BehaviorMechanismGoal,
  type BehaviorMechanismStage,
  type BehaviorMechanismTrainingDraft,
} from './behaviorMechanisms'
import { FEEDBACK_TRAINING_CONTEXT_LABELS, type FeedbackTrainingContext } from './feedbackTraining'
import { NativeButton, NativeEmptyState, NativeMenu, NativeSearchField, NativeTextArea, NativeTextField } from '../ui/native'

export type BehaviorMechanismExplorerProps = {
  onUseDraft: (draft: BehaviorMechanismTrainingDraft) => void
}

export function BehaviorMechanismExplorer({ onUseDraft }: BehaviorMechanismExplorerProps) {
  const [context, setContext] = useState<FeedbackTrainingContext>('work')
  const [domain, setDomain] = useState<BehaviorMechanismDomain | 'all'>('all')
  const [goal, setGoal] = useState<BehaviorMechanismGoal>('initiate')
  const [stage, setStage] = useState<BehaviorMechanismStage>('expectation')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [target, setTarget] = useState('')
  const [obstacle, setObstacle] = useState('')
  const [successCriterion, setSuccessCriterion] = useState('')
  const matches = useMemo(() => recommendBehaviorMechanisms({ context, domain, goal, query, stage }), [context, domain, goal, query, stage])
  const selected = matches.find((match) => match.mechanism.id === selectedId) ?? matches[0]
  const draftReady = Boolean(selected && target.trim() && successCriterion.trim())

  return (
    <div className="behavior-mechanism-view">
      <section className="behavior-mechanism-intro">
        <span><BrainCircuit size={22} /><span><small>认知与行为影响机制</small><strong>先匹配机制，再验证真实效果</strong></span></span>
        <p>这里提供透明、自主、可退出的行为设计，不提供隐蔽操控。推荐只说明适配程度，不把研究结论当成对个人必然有效。</p>
      </section>

      <section className="behavior-mechanism-planner" aria-label="机制匹配条件">
        <header><span><Target size={18} /><strong>匹配当前情境</strong></span><small>{matches.length} 个可用机制</small></header>
        <div className="behavior-mechanism-filters">
          <label><span>场景</span><NativeMenu value={context} onChange={(event) => setContext(event.target.value as FeedbackTrainingContext)}>{Object.entries(FEEDBACK_TRAINING_CONTEXT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
          <label><span>希望改变</span><NativeMenu value={goal} onChange={(event) => setGoal(event.target.value as BehaviorMechanismGoal)}>{Object.entries(BEHAVIOR_MECHANISM_GOAL_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
          <label><span>介入阶段</span><NativeMenu value={stage} onChange={(event) => setStage(event.target.value as BehaviorMechanismStage)}>{Object.entries(BEHAVIOR_MECHANISM_STAGE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
          <label><span>机制范畴</span><NativeMenu value={domain} onChange={(event) => setDomain(event.target.value as BehaviorMechanismDomain | 'all')}><option value="all">全部范畴</option>{Object.entries(BEHAVIOR_MECHANISM_DOMAIN_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
        </div>
        <NativeSearchField aria-label="搜索影响机制" placeholder="搜索心理暗示、反馈、习惯、目标……" value={query} onValueChange={setQuery} />
      </section>

      {matches.length ? (
        <section className="behavior-mechanism-layout">
          <div className="behavior-mechanism-list" role="list" aria-label="匹配机制">
            {matches.map((match) => (
              <NativeButton
                aria-pressed={selected?.mechanism.id === match.mechanism.id}
                className="behavior-mechanism-card"
                key={match.mechanism.id}
                type="button"
                onClick={() => setSelectedId(match.mechanism.id)}
              >
                <span><strong>{match.mechanism.label}</strong><small>{BEHAVIOR_MECHANISM_DOMAIN_LABELS[match.mechanism.domain]} · {BEHAVIOR_MECHANISM_EVIDENCE_LABELS[match.mechanism.evidence]}</small></span>
                <p>{match.mechanism.summary}</p>
                <small>{match.reasons.length ? match.reasons.join(' · ') : '可作为备选机制'}</small>
              </NativeButton>
            ))}
          </div>

          {selected ? (
            <article className="behavior-mechanism-detail">
              <header>
                <span><small>{BEHAVIOR_MECHANISM_DOMAIN_LABELS[selected.mechanism.domain]}</small><strong>{selected.mechanism.label}</strong></span>
                <span className="behavior-mechanism-evidence" data-risk={selected.mechanism.risk}>{BEHAVIOR_MECHANISM_EVIDENCE_LABELS[selected.mechanism.evidence]}</span>
              </header>
              <section><strong>作用路径</strong><p>{selected.mechanism.mechanism}</p></section>
              <section><strong>建议的最小动作</strong><p>{selected.mechanism.actionTemplate}</p></section>
              <section className="behavior-mechanism-safety"><ShieldCheck size={17} /><span><strong>使用边界</strong><p>{selected.mechanism.ethicalBoundary} {selected.mechanism.cautions.join(' ')}</p></span></section>
              <div className="behavior-mechanism-draft-fields">
                <label><span>想改善的具体行为</span><NativeTextField maxLength={160} placeholder="例如：下午两点开始写报告" value={target} onChange={(event) => setTarget(event.target.value)} /></label>
                <label><span>当前阻碍或触发信号（可选）</span><NativeTextArea maxLength={300} placeholder="只写可观察事实，不评价人格" value={obstacle} onChange={(event) => setObstacle(event.target.value)} /></label>
                <label><span>怎样算有效</span><NativeTextArea maxLength={300} placeholder="例如：连续三天在两点前开始十分钟" value={successCriterion} onChange={(event) => setSuccessCriterion(event.target.value)} /></label>
              </div>
              <footer>
                <small>带入后仍可修改预测、置信度和停止条件；系统不会自动执行干预。</small>
                <NativeButton className="native-action-button primary" disabled={!draftReady} type="button" onClick={() => {
                  if (!selected || !draftReady) return
                  onUseDraft(buildBehaviorMechanismTrainingDraft(selected.mechanism, { context, obstacle, successCriterion, target }))
                }}><FlaskConical size={16} /><span>带入一次反馈训练</span><ArrowRight size={15} /></NativeButton>
              </footer>
            </article>
          ) : null}
        </section>
      ) : <NativeEmptyState description="调整搜索词、场景或机制范畴后再试。" icon={<BrainCircuit size={22} />} title="没有匹配的机制" />}
    </div>
  )
}
