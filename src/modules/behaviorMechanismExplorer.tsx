import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react'
import fileTextGlyph from '../assets/system/file-text.svg'
import '../styles/apple-behavior-mechanisms.css'
import {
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

function MechanismDetail({ applicationOpen, entry, onApplicationChange, onOpenRelated, onUseDraft }: {
  applicationOpen: boolean
  onApplicationChange: (open: boolean) => void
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

  if (applicationOpen) return (
    <article className="behavior-mechanism-application">
      <header className="behavior-mechanism-heading"><strong>用于一次可验证训练</strong><p>系统只生成可编辑草稿，不会自动实施机制。</p></header>
      <div className="behavior-mechanism-draft-fields">
        <label><span>场景</span><NativeMenu aria-label="训练场景" value={context} onChange={(event) => setContext(event.target.value as FeedbackTrainingContext)}>{Object.entries(FEEDBACK_TRAINING_CONTEXT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
        <label><span>想改变的行为</span><NativeTextField aria-label="想改善的具体行为" maxLength={160} placeholder="例如：下午两点开始写报告" value={target} onChange={(event) => setTarget(event.target.value)} /></label>
        <label><span>当前障碍</span><NativeTextArea aria-label="当前阻碍或触发信号（可选）" maxLength={300} placeholder="只写可观察事实，不评价人格" rows={1} value={obstacle} onChange={(event) => setObstacle(event.target.value)} /></label>
        <label><span>成功标准</span><NativeTextArea aria-label="怎样算有效" maxLength={300} placeholder="例如：连续三天在两点前开始十分钟" rows={1} value={successCriterion} onChange={(event) => setSuccessCriterion(event.target.value)} /></label>
      </div>
      <footer><NativeButton className="native-action-button primary" disabled={!draftReady} type="button" onClick={() => {
        if (draftReady) onUseDraft(buildBehaviorMechanismTrainingDraft(entry, { context, obstacle, successCriterion, target }))
      }}>生成训练草稿</NativeButton><NativeButton className="native-action-button" type="button" onClick={() => onApplicationChange(false)}>返回机制</NativeButton></footer>
    </article>
  )

  return (
    <article className="behavior-mechanism-detail">
      <header className="behavior-mechanism-heading"><strong>{entry.label}</strong><p>{entry.summary}</p></header>
      <section className="behavior-mechanism-summary-section"><strong>证据说明</strong><p>{entry.evidenceNote}</p></section>
      <section className="behavior-mechanism-summary-section"><strong>使用边界</strong><p>{entry.ethicalBoundary}</p></section>
      <NativeButton className="native-action-button primary" type="button" onClick={() => onApplicationChange(true)}>用于一次可验证训练</NativeButton>
      <details className="behavior-mechanism-more">
        <summary>更多机制细节</summary>
        <p>{BEHAVIOR_MECHANISM_DOMAIN_LABELS[entry.domain]} · {BEHAVIOR_MECHANISM_EVIDENCE_LABELS[entry.evidence]}</p>
      <div className="behavior-mechanism-discipline-tags" aria-label="所属学科">
        {entry.disciplines.map((id) => <span key={id}>{disciplineLabel(id)}</span>)}
      </div>

      <section className="behavior-mechanism-definition"><span><strong>定义</strong><p>{entry.definition}</p></span></section>
      <section><strong>核心作用机制</strong><p>{entry.mechanism}</p></section>

      {entry.whyItWorks.length ? <section><strong>为什么可能有效</strong><div className="behavior-mechanism-point-grid">{entry.whyItWorks.map((item) => <article key={item.id}><strong>{item.label}</strong><p>{item.detail}</p>{item.example ? <small>例如：{item.example}</small> : null}</article>)}</div></section> : null}

      {entry.classificationAxes.length ? <section><strong>类型与分类</strong><div className="behavior-mechanism-axis-list">{entry.classificationAxes.map((axis) => <details key={axis.id} open={entry.id === 'psychological-suggestion' || entry.id === 'feedback'}><summary><strong>{axis.label}</strong><small>{axis.options.length} 种</small></summary><div>{axis.options.map((option) => <article key={option.id}><strong>{option.label}</strong><p>{option.detail}</p>{option.example ? <small>例如：{option.example}</small> : null}</article>)}</div></details>)}</div></section> : null}

      {entry.factors.length ? <section><strong>关键影响因素</strong><div className="behavior-mechanism-point-grid">{entry.factors.map((item) => <article key={item.id}><strong>{item.label}</strong><p>{item.detail}</p></article>)}</div></section> : null}

      {entry.examples.length ? <section><strong>案例</strong><div className="behavior-mechanism-example-list">{entry.examples.map((example) => <article data-tone={example.tone ?? 'neutral'} key={example.id}><strong>{example.title}</strong><p>{example.description}</p></article>)}</div></section> : null}

      <section className="behavior-mechanism-evidence-note"><span><strong>证据说明</strong><p>{entry.evidenceNote}</p></span></section>
      {entry.references.length ? <section><strong>来源与延伸阅读</strong><div className="behavior-mechanism-reference-list">{entry.references.map((reference) => reference.url ? <a href={reference.url} key={reference.id} rel="noreferrer" target="_blank"><strong>{reference.label}</strong>{reference.publisher ? <small>{reference.publisher}</small> : null}{reference.note ? <p>{reference.note}</p> : null}</a> : <article key={reference.id}><strong>{reference.label}</strong>{reference.publisher ? <small>{reference.publisher}</small> : null}{reference.note ? <p>{reference.note}</p> : null}</article>)}</div></section> : null}
      <section className="behavior-mechanism-safety"><span><strong>使用边界</strong><p>{entry.ethicalBoundary}</p>{entry.cautions.map((caution) => <small key={caution}>{caution}</small>)}{entry.limitations.map((limitation) => <small key={limitation}>{limitation}</small>)}</span></section>

      {distinctions.length ? <section><strong>最容易混淆</strong><div className="behavior-mechanism-distinction-list compact">{distinctions.map((distinction) => <article key={distinction.id}><span><strong>{distinction.left}</strong><i>≠</i><strong>{distinction.right}</strong></span><p>{distinction.summary}</p><small>判断标准：{distinction.criterion}</small></article>)}</div></section> : null}

      {related.length ? <section><strong>关联机制</strong><div className="behavior-mechanism-related">{related.map((item) => <NativeButton key={item.id} type="button" onClick={() => onOpenRelated(item.id)}><span><strong>{item.label}</strong><small>{item.summary}</small></span></NativeButton>)}</div></section> : null}

      </details>
    </article>
  )
}

function DisciplineDirectory({ onOpenMechanism }: { onOpenMechanism: (id: string) => void }) {
  return <div className="behavior-discipline-directory">
    <header className="behavior-mechanism-heading"><strong>学科与领域</strong><p>按系统现有学科目录浏览关联机制。</p></header>
    <div className="behavior-directory-list">{BEHAVIOR_MECHANISM_DISCIPLINES.map((discipline) => {
      const entries = behaviorMechanismsByDiscipline(discipline.id)
      return <article className="behavior-directory-row" key={discipline.id}><details><summary><strong>{discipline.label}</strong><small>查看该学科下的核心机制</small></summary><p>{discipline.description}</p><div>{entries.map((entry) => <NativeButton className="native-action-button" key={entry.id} type="button" onClick={() => onOpenMechanism(entry.id)}>{entry.label}</NativeButton>)}</div></details></article>
    })}</div>
  </div>
}

function DistinctionDirectory({ onOpenMechanism }: { onOpenMechanism: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const normalized = query.trim().toLocaleLowerCase('zh-CN')
  const visible = BEHAVIOR_MECHANISM_DISTINCTIONS.filter((item) => !normalized || [item.left, item.right, item.summary, item.criterion, item.example, ...item.keywords].join(' ').toLocaleLowerCase('zh-CN').includes(normalized))
  return <div className="behavior-distinction-directory">
    <label><span>搜索易混概念</span><NativeSearchField aria-label="搜索易混概念" placeholder="搜索负强化、表扬、权威、因果……" value={query} onValueChange={setQuery} /></label>
    <header className="behavior-mechanism-heading"><strong>易混概念辨析</strong><p>按目录的判断标准和示例阅读。</p></header>
    {visible.length ? <div className="behavior-mechanism-distinction-list behavior-directory-list">{visible.map((item) => <article className="behavior-directory-row" key={item.id}><details><summary><strong>{item.left} ≠ {item.right}</strong><small>{item.summary}</small></summary><dl><div><dt>判断标准</dt><dd>{item.criterion}</dd></div><div><dt>示例</dt><dd>{item.example}</dd></div></dl><footer>{item.mechanismIds.map((id) => { const entry = behaviorMechanismById(id); return entry ? <NativeButton className="native-action-button" key={id} type="button" onClick={() => onOpenMechanism(id)}>{entry.label}</NativeButton> : null })}</footer></details></article>)}</div> : <NativeEmptyState description="调整搜索词后再试。" icon={<img alt="" src={fileTextGlyph} width={24} height={24} />} title="没有匹配的辨析" />}
    <p className="behavior-alignment-notice">没有匹配的概念时，可调整搜索词后再试。</p>
  </div>
}

export function BehaviorMechanismExplorer({ onUseDraft }: BehaviorMechanismExplorerProps) {
  const [view, setView] = useState<MechanismLibraryView>('browse')
  const [applicationOpen, setApplicationOpen] = useState(false)
  const viewRef = useRef<HTMLDivElement>(null)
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
    setApplicationOpen(false)
    setView('browse')
  }

  // 切换子页面从内容顶部开始；表单state留在同一详情组件，返回时不会丢草稿。
  useLayoutEffect(() => { viewRef.current?.closest('.native-sheet-body')?.scrollTo({ top: 0 }) }, [view, applicationOpen])

  return (
    <div className="behavior-mechanism-view" data-surface={applicationOpen ? 'apply' : 'browse'} ref={viewRef}>
      {view === 'browse' && !applicationOpen ? <header className="behavior-mechanism-heading"><strong>理解机制、分清概念，再验证真实效果</strong><p>通用机制库 · v{BEHAVIOR_MECHANISM_LIBRARY_VERSION}</p></header> : null}

      <NativeSegmentedControl className="behavior-mechanism-navigation" label="机制库区域" onChange={(value) => { setApplicationOpen(false); setView(value) }} options={[{ label: '核心机制', value: 'browse' }, { label: '权威对齐', value: 'alignment' }, { label: '学科', value: 'disciplines' }, { label: '辨析', value: 'distinctions' }]} value={view} />

      {view === 'browse' ? <>
        {!applicationOpen ? <section className="behavior-mechanism-planner" aria-label="机制匹配条件">
          <div className="behavior-mechanism-filters">
            <label><span>场景</span><NativeMenu value={context} onChange={(event) => setContext(event.target.value as FeedbackTrainingContext)}>{Object.entries(FEEDBACK_TRAINING_CONTEXT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
            <label><span>希望改变</span><NativeMenu value={goal} onChange={(event) => setGoal(event.target.value as BehaviorMechanismGoal)}>{Object.entries(BEHAVIOR_MECHANISM_GOAL_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
            <label><span>介入阶段</span><NativeMenu value={stage} onChange={(event) => setStage(event.target.value as BehaviorMechanismStage)}>{Object.entries(BEHAVIOR_MECHANISM_STAGE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
            <label><span>机制范畴</span><NativeMenu value={domain} onChange={(event) => setDomain(event.target.value as BehaviorMechanismDomain | 'all')}><option value="all">全部范畴</option>{Object.entries(BEHAVIOR_MECHANISM_DOMAIN_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeMenu></label>
            <label><span>学科领域</span><NativeMenu value={disciplineId} onChange={(event) => setDisciplineId(event.target.value)}><option value="all">全部学科</option>{BEHAVIOR_MECHANISM_DISCIPLINES.map((discipline) => <option key={discipline.id} value={discipline.id}>{discipline.label}</option>)}</NativeMenu></label>
            <label><span>搜索影响机制</span><NativeSearchField aria-label="搜索影响机制" placeholder="搜索心理暗示、负强化、表扬、90%成功率……" value={query} onValueChange={setQuery} /></label>
          </div>
        </section> : null}

        {matches.length ? <section className="behavior-mechanism-layout" data-surface={applicationOpen ? 'apply' : 'browse'}>{!applicationOpen ? <div className="behavior-mechanism-list behavior-directory-list" role="list" aria-label="匹配机制">{matches.map((match) => <NativeButton aria-pressed={selected?.mechanism.id === match.mechanism.id} className="behavior-mechanism-card behavior-directory-row" key={match.mechanism.id} title={match.reasons.join(' · ')} type="button" onClick={() => setSelectedId(match.mechanism.id)}><strong>{match.mechanism.label}</strong><small>{match.mechanism.summary}</small></NativeButton>)}</div> : null}{selected ? <MechanismDetail applicationOpen={applicationOpen} entry={selected.mechanism} key={selected.mechanism.id} onApplicationChange={setApplicationOpen} onOpenRelated={openMechanism} onUseDraft={onUseDraft} /> : null}</section> : <NativeEmptyState description="调整搜索词、场景、学科或机制范畴后再试。" icon={<img alt="" src={fileTextGlyph} width={24} height={24} />} title="没有匹配的机制" />}
      </> : null}

      {view === 'disciplines' ? <DisciplineDirectory onOpenMechanism={openMechanism} /> : null}
      {view === 'distinctions' ? <DistinctionDirectory onOpenMechanism={openMechanism} /> : null}
      {view === 'alignment' ? <Suspense fallback={<NativeEmptyState description="首次打开时加载完整来源数据。" icon={<img alt="" src={fileTextGlyph} width={24} height={24} />} title={`正在加载 ${BEHAVIOR_MECHANISM_COVERAGE.alignedRecords} 条权威目录`} />}><BehaviorMechanismAlignmentExplorer /></Suspense> : null}

      <details className="behavior-mechanism-more behavior-library-details"><summary>目录版本与安全边界</summary>
        <p>以 COM-B、TDF 和 BCTTv1 为可审计骨架，保留可操作的中文核心导航，并完整对齐 HBCP 的 {BEHAVIOR_MECHANISM_COVERAGE.alignedTheories} 个理论、{BEHAVIOR_MECHANISM_COVERAGE.alignedMechanisms} 个作用机制和 {BEHAVIOR_MECHANISM_COVERAGE.alignedTechniques} 个行为改变技术；不提供隐蔽操控，也不把研究结论当成对个人必然有效。</p>
        <div className="behavior-mechanism-library-stats"><span><strong>{BEHAVIOR_MECHANISMS.length}</strong><small>核心机制</small></span><span><strong>{BEHAVIOR_MECHANISM_COVERAGE.alignedRecords}</strong><small>权威对齐</small></span><span><strong>{BEHAVIOR_MECHANISM_DISCIPLINES.length}</strong><small>学科与领域</small></span><span><strong>{BEHAVIOR_MECHANISM_DISTINCTIONS.length}</strong><small>易混概念</small></span><span><strong>{BEHAVIOR_MECHANISM_COVERAGE.tdfDomains}</strong><small>TDF 领域</small></span><span><strong>{BEHAVIOR_MECHANISM_COVERAGE.bctTechniques}</strong><small>BCTTv1 技术</small></span></div>
        <strong>统一安全边界</strong><p>机制库不能替代医疗、心理治疗、法律或其他专业服务；不生成欺骗、羞辱、暗黑模式、伪造权威或伪造社会证明方案。</p>
      </details>
    </div>
  )
}
