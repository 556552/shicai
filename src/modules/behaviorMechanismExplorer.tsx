import {
  AlertTriangle,
  ArrowRight,
  BookOpenText,
  BrainCircuit,
  Database,
  FlaskConical,
  GitCompareArrows,
  LibraryBig,
  Network,
  ShieldCheck,
  Target,
} from 'lucide-react'
import { lazy, Suspense, useMemo, useState } from 'react'
import '../styles/apple-behavior-mechanisms.css'
import {
  BEHAVIOR_DISCIPLINE_GROUP_LABELS,
  BEHAVIOR_MECHANISM_DISCIPLINES,
  BEHAVIOR_MECHANISM_COVERAGE,
  BEHAVIOR_MECHANISM_DISTINCTIONS,
  BEHAVIOR_MECHANISM_DOMAIN_LABELS,
  BEHAVIOR_MECHANISM_EVIDENCE_LABELS,
  BEHAVIOR_MECHANISM_GOAL_LABELS,
  BEHAVIOR_MECHANISM_LIBRARY_VERSION,
  BEHAVIOR_MECHANISM_STAGE_LABELS,
  BEHAVIOR_MECHANISMS,
  behaviorMechanismById,
  behaviorMechanismDistinctionsFor,
  behaviorMechanismsByDiscipline,
  buildBehaviorMechanismTrainingDraft,
  recommendBehaviorMechanisms,
  resolveBehaviorMechanismContext,
  type BehaviorMechanism,
  type BehaviorMechanismDiscipline,
  type BehaviorMechanismDomain,
  type BehaviorMechanismGoal,
  type BehaviorMechanismStage,
  type BehaviorMechanismTrainingDraft,
} from './behaviorMechanisms'
import { FEEDBACK_TRAINING_CONTEXT_LABELS, type FeedbackTrainingContext } from './feedbackTraining'
import {
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeSearchField,
  NativeSegmentedControl,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'

export type BehaviorMechanismExplorerProps = {
  onUseDraft: (draft: BehaviorMechanismTrainingDraft) => void
}

type MechanismLibraryView = 'alignment' | 'browse' | 'disciplines' | 'distinctions'

const BehaviorMechanismAlignmentExplorer = lazy(async () => {
  const module = await import('./behaviorMechanismAlignmentExplorer')
  return { default: module.BehaviorMechanismAlignmentExplorer }
})

function disciplineLabel(id: string) {
  return BEHAVIOR_MECHANISM_DISCIPLINES.find((discipline) => discipline.id === id)?.label ?? id
}

function MechanismDetail({ entry, onOpenRelated, onUseDraft }: {
  entry: BehaviorMechanism
  onOpenRelated: (id: string) => void
  onUseDraft: (draft: BehaviorMechanismTrainingDraft) => void
}) {
  const [context, setContext] = useState<FeedbackTrainingContext>('work')
  const [target, setTarget] = useState('')
  const [obstacle, setObstacle] = useState('')
  const [successCriterion, setSuccessCriterion] = useState('')
  const distinctions = behaviorMechanismDistinctionsFor(entry.id)
  const related = entry.relatedMechanismIds.map((id) => behaviorMechanismById(id)).filter((item): item is BehaviorMechanism => Boolean(item))
  const draftReady = Boolean(target.trim() && successCriterion.trim())

  return (
    <article className="behavior-mechanism-detail" key={entry.id}>
      <header>
        <span><small>{BEHAVIOR_MECHANISM_DOMAIN_LABELS[entry.domain]}</small><strong>{entry.label}</strong><p>{entry.summary}</p></span>
        <span className="behavior-mechanism-evidence" data-risk={entry.risk}>{BEHAVIOR_MECHANISM_EVIDENCE_LABELS[entry.evidence]}</span>
      </header>

      <div className="behavior-mechanism-discipline-tags" aria-label="所属学科">
        {entry.disciplines.map((id) => <span key={id}>{disciplineLabel(id)}</span>)}
      </div>

      <section className="behavior-mechanism-definition"><BookOpenText size={18} /><span><strong>定义</strong><p>{entry.definition}</p></span></section>
      <section><strong>核心作用机制</strong><p>{entry.mechanism}</p></section>

      {entry.whyItWorks.length ? <section><strong>为什么可能有效</strong><div className="behavior-mechanism-point-grid">{entry.whyItWorks.map((item) => <article key={item.id}><strong>{item.label}</strong><p>{item.detail}</p>{item.example ? <small>例如：{item.example}</small> : null}</article>)}</div></section> : null}

      {entry.classificationAxes.length ? <section><strong>类型与分类</strong><div className="behavior-mechanism-axis-list">{entry.classificationAxes.map((axis) => <details key={axis.id} open={entry.id === 'psychological-suggestion' || entry.id === 'feedback'}><summary><strong>{axis.label}</strong><small>{axis.options.length} 种</small></summary><div>{axis.options.map((option) => <article key={option.id}><strong>{option.label}</strong><p>{option.detail}</p>{option.example ? <small>例如：{option.example}</small> : null}</article>)}</div></details>)}</div></section> : null}

      {entry.factors.length ? <section><strong>关键影响因素</strong><div className="behavior-mechanism-point-grid">{entry.factors.map((item) => <article key={item.id}><strong>{item.label}</strong><p>{item.detail}</p></article>)}</div></section> : null}

      {entry.examples.length ? <section><strong>案例</strong><div className="behavior-mechanism-example-list">{entry.examples.map((example) => <article data-tone={example.tone ?? 'neutral'} key={example.id}><strong>{example.title}</strong><p>{example.description}</p></article>)}</div></section> : null}

      <section className="behavior-mechanism-evidence-note"><Network size={17} /><span><strong>证据说明</strong><p>{entry.evidenceNote}</p></span></section>
      {entry.references.length ? <section><strong>来源与延伸阅读</strong><div className="behavior-mechanism-reference-list">{entry.references.map((reference) => reference.url ? <a href={reference.url} key={reference.id} rel="noreferrer" target="_blank"><strong>{reference.label}</strong>{reference.publisher ? <small>{reference.publisher}</small> : null}{reference.note ? <p>{reference.note}</p> : null}</a> : <article key={reference.id}><strong>{reference.label}</strong>{reference.publisher ? <small>{reference.publisher}</small> : null}{reference.note ? <p>{reference.note}</p> : null}</article>)}</div></section> : null}
      <section className="behavior-mechanism-safety"><ShieldCheck size={17} /><span><strong>使用边界</strong><p>{entry.ethicalBoundary}</p>{entry.cautions.map((caution) => <small key={caution}>{caution}</small>)}{entry.limitations.map((limitation) => <small key={limitation}>{limitation}</small>)}</span></section>

      {distinctions.length ? <section><strong>最容易混淆</strong><div className="behavior-mechanism-distinction-list compact">{distinctions.map((distinction) => <article key={distinction.id}><span><strong>{distinction.left}</strong><i>≠</i><strong>{distinction.right}</strong></span><p>{distinction.summary}</p><small>判断标准：{distinction.criterion}</small></article>)}</div></section> : null}

      {related.length ? <section><strong>关联机制</strong><div className="behavior-mechanism-related">{related.map((item) => <NativeButton key={item.id} type="button" onClick={() => onOpenRelated(item.id)}><span><strong>{item.label}</strong><small>{item.summary}</small></span><ArrowRight size={14} /></NativeButton>)}</div></section> : null}

      <section className="behavior-mechanism-application">
        <header><span><FlaskConical size={18} /><span><strong>用于一次可验证训练</strong><small>系统只生成可编辑草稿，不会自动实施机制。</small></span></span></header>
        <div className="behavior-mechanism-draft-fields">
          <label><span>场景</span><NativeMenu value={context} onChange={(event) => setContext(event.target.value as FeedbackTrainingContext)}>{Object.entries(FEEDBACK_TRAINING_CONTEXT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
          <label><span>想改善的具体行为</span><NativeTextField maxLength={160} placeholder="例如：下午两点开始写报告" value={target} onChange={(event) => setTarget(event.target.value)} /></label>
          <label><span>当前阻碍或触发信号（可选）</span><NativeTextArea maxLength={300} placeholder="只写可观察事实，不评价人格" value={obstacle} onChange={(event) => setObstacle(event.target.value)} /></label>
          <label><span>怎样算有效</span><NativeTextArea maxLength={300} placeholder="例如：连续三天在两点前开始十分钟" value={successCriterion} onChange={(event) => setSuccessCriterion(event.target.value)} /></label>
        </div>
        <footer><small>草稿会保存机制 ID 和核心包版本，后续内容升级不会改变历史含义。</small><NativeButton className="native-action-button primary" disabled={!draftReady} type="button" onClick={() => {
          if (!draftReady) return
          onUseDraft(buildBehaviorMechanismTrainingDraft(entry, { context, obstacle, successCriterion, target }))
        }}><FlaskConical size={16} /><span>带入反馈训练</span><ArrowRight size={15} /></NativeButton></footer>
      </section>
    </article>
  )
}

function DisciplineDirectory({ onOpenMechanism }: { onOpenMechanism: (id: string) => void }) {
  const groups = Object.entries(BEHAVIOR_DISCIPLINE_GROUP_LABELS) as Array<[BehaviorMechanismDiscipline['group'], string]>
  return <div className="behavior-discipline-directory">{groups.map(([group, label]) => {
    const disciplines = BEHAVIOR_MECHANISM_DISCIPLINES.filter((discipline) => discipline.group === group)
    return <section key={group}><header><span><LibraryBig size={18} /><strong>{label}</strong></span><small>{disciplines.length} 个领域</small></header><div>{disciplines.map((discipline) => {
      const entries = behaviorMechanismsByDiscipline(discipline.id)
      return <article key={discipline.id}><span><strong>{discipline.label}</strong><p>{discipline.description}</p><small>{entries.length} 个相关机制</small></span><div>{entries.map((entry) => <NativeButton key={entry.id} type="button" onClick={() => onOpenMechanism(entry.id)}>{entry.label}</NativeButton>)}</div></article>
    })}</div></section>
  })}</div>
}

function DistinctionDirectory({ onOpenMechanism }: { onOpenMechanism: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const normalized = query.trim().toLocaleLowerCase('zh-CN')
  const visible = BEHAVIOR_MECHANISM_DISTINCTIONS.filter((item) => !normalized || [item.left, item.right, item.summary, item.criterion, item.example, ...item.keywords].join(' ').toLocaleLowerCase('zh-CN').includes(normalized))
  return <div className="behavior-distinction-directory"><NativeSearchField aria-label="搜索易混概念" placeholder="搜索负强化、表扬、权威、因果……" value={query} onValueChange={setQuery} />{visible.length ? <div className="behavior-mechanism-distinction-list">{visible.map((item) => <article key={item.id}><header><span><strong>{item.left}</strong><i>≠</i><strong>{item.right}</strong></span></header><p>{item.summary}</p><dl><div><dt>判断标准</dt><dd>{item.criterion}</dd></div><div><dt>示例</dt><dd>{item.example}</dd></div></dl><footer>{item.mechanismIds.map((id) => { const entry = behaviorMechanismById(id); return entry ? <NativeButton key={id} type="button" onClick={() => onOpenMechanism(id)}>{entry.label}<ArrowRight size={13} /></NativeButton> : null })}</footer></article>)}</div> : <NativeEmptyState description="调整搜索词后再试。" icon={<GitCompareArrows size={22} />} title="没有匹配的辨析" />}</div>
}

export function BehaviorMechanismExplorer({ onUseDraft }: BehaviorMechanismExplorerProps) {
  const [view, setView] = useState<MechanismLibraryView>('browse')
  const [context, setContext] = useState<FeedbackTrainingContext>('work')
  const [disciplineId, setDisciplineId] = useState('all')
  const [domain, setDomain] = useState<BehaviorMechanismDomain | 'all'>('all')
  const [goal, setGoal] = useState<BehaviorMechanismGoal>('initiate')
  const [stage, setStage] = useState<BehaviorMechanismStage>('expectation')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('psychological-suggestion')
  const matches = useMemo(() => recommendBehaviorMechanisms({ context, disciplineId, domain, goal, query, stage }), [context, disciplineId, domain, goal, query, stage])
  const selected = matches.find((match) => match.mechanism.id === selectedId) ?? matches[0]

  function openMechanism(id: string) {
    const entry = behaviorMechanismById(id)
    setQuery('')
    setDisciplineId('all')
    setDomain('all')
    if (entry) setContext(resolveBehaviorMechanismContext(entry, context))
    setSelectedId(id)
    setView('browse')
  }

  return (
    <div className="behavior-mechanism-view">
      <section className="behavior-mechanism-intro">
        <span><BrainCircuit size={22} /><span><small>通用机制库 · v{BEHAVIOR_MECHANISM_LIBRARY_VERSION}</small><strong>理解机制、分清概念，再验证真实效果</strong></span></span>
        <p>以 COM-B、TDF 和 BCTTv1 为可审计骨架，保留可操作的中文核心导航，并完整对齐 HBCP 的 {BEHAVIOR_MECHANISM_COVERAGE.alignedTheories} 个理论、{BEHAVIOR_MECHANISM_COVERAGE.alignedMechanisms} 个作用机制和 {BEHAVIOR_MECHANISM_COVERAGE.alignedTechniques} 个行为改变技术；不提供隐蔽操控，也不把研究结论当成对个人必然有效。</p>
        <div className="behavior-mechanism-library-stats"><span><strong>{BEHAVIOR_MECHANISMS.length}</strong><small>核心机制</small></span><span><strong>{BEHAVIOR_MECHANISM_COVERAGE.alignedRecords}</strong><small>权威对齐</small></span><span><strong>{BEHAVIOR_MECHANISM_DISCIPLINES.length}</strong><small>学科与领域</small></span><span><strong>{BEHAVIOR_MECHANISM_DISTINCTIONS.length}</strong><small>易混概念</small></span><span><strong>{BEHAVIOR_MECHANISM_COVERAGE.tdfDomains}</strong><small>TDF 领域</small></span><span><strong>{BEHAVIOR_MECHANISM_COVERAGE.bctTechniques}</strong><small>BCTTv1 技术</small></span></div>
      </section>

      <NativeSegmentedControl className="behavior-mechanism-navigation" label="机制库区域" onChange={setView} options={[{ label: '核心机制', value: 'browse' }, { label: '权威对齐', value: 'alignment' }, { label: '学科', value: 'disciplines' }, { label: '辨析', value: 'distinctions' }]} value={view} />

      {view === 'browse' ? <>
        <section className="behavior-mechanism-planner" aria-label="机制匹配条件">
          <header><span><Target size={18} /><strong>检索与匹配</strong></span><small>{matches.length} 个可用机制</small></header>
          <div className="behavior-mechanism-filters">
            <label><span>场景</span><NativeMenu value={context} onChange={(event) => setContext(event.target.value as FeedbackTrainingContext)}>{Object.entries(FEEDBACK_TRAINING_CONTEXT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
            <label><span>希望改变</span><NativeMenu value={goal} onChange={(event) => setGoal(event.target.value as BehaviorMechanismGoal)}>{Object.entries(BEHAVIOR_MECHANISM_GOAL_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
            <label><span>介入阶段</span><NativeMenu value={stage} onChange={(event) => setStage(event.target.value as BehaviorMechanismStage)}>{Object.entries(BEHAVIOR_MECHANISM_STAGE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
            <label><span>机制范畴</span><NativeMenu value={domain} onChange={(event) => setDomain(event.target.value as BehaviorMechanismDomain | 'all')}><option value="all">全部范畴</option>{Object.entries(BEHAVIOR_MECHANISM_DOMAIN_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
            <label><span>学科领域</span><NativeMenu value={disciplineId} onChange={(event) => setDisciplineId(event.target.value)}><option value="all">全部学科</option>{BEHAVIOR_MECHANISM_DISCIPLINES.map((discipline) => <option key={discipline.id} value={discipline.id}>{discipline.label}</option>)}</NativeMenu></label>
          </div>
          <NativeSearchField aria-label="搜索影响机制" placeholder="搜索心理暗示、负强化、表扬、90%成功率……" value={query} onValueChange={setQuery} />
        </section>

        {matches.length ? <section className="behavior-mechanism-layout"><div className="behavior-mechanism-list" role="list" aria-label="匹配机制">{matches.map((match) => <NativeButton aria-pressed={selected?.mechanism.id === match.mechanism.id} className="behavior-mechanism-card" key={match.mechanism.id} type="button" onClick={() => setSelectedId(match.mechanism.id)}><span><strong>{match.mechanism.label}</strong><small>{BEHAVIOR_MECHANISM_DOMAIN_LABELS[match.mechanism.domain]} · {BEHAVIOR_MECHANISM_EVIDENCE_LABELS[match.mechanism.evidence]}</small></span><p>{match.mechanism.summary}</p><small>{match.reasons.length ? match.reasons.join(' · ') : '可作为备选机制'}</small></NativeButton>)}</div>{selected ? <MechanismDetail entry={selected.mechanism} key={selected.mechanism.id} onOpenRelated={openMechanism} onUseDraft={onUseDraft} /> : null}</section> : <NativeEmptyState description="调整搜索词、场景、学科或机制范畴后再试。" icon={<BrainCircuit size={22} />} title="没有匹配的机制" />}
      </> : null}

      {view === 'disciplines' ? <DisciplineDirectory onOpenMechanism={openMechanism} /> : null}
      {view === 'distinctions' ? <DistinctionDirectory onOpenMechanism={openMechanism} /> : null}
      {view === 'alignment' ? <Suspense fallback={<NativeEmptyState description="首次打开时加载完整来源数据。" icon={<Database size={22} />} title={`正在加载 ${BEHAVIOR_MECHANISM_COVERAGE.alignedRecords} 条权威目录`} />}><BehaviorMechanismAlignmentExplorer /></Suspense> : null}

      <section className="behavior-mechanism-global-boundary"><AlertTriangle size={18} /><span><strong>统一安全边界</strong><p>机制库不能替代医疗、心理治疗、法律或其他专业服务；不生成欺骗、羞辱、暗黑模式、伪造权威或伪造社会证明方案。</p></span></section>
    </div>
  )
}
