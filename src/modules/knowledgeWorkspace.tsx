import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronRight,
  Circle,
  ExternalLink,
  FlaskConical,
  GitBranch,
  LibraryBig,
  Play,
  SearchX,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  BufferedSearchField,
  NativeButton,
  NativeEmptyState,
  NativeInspectorSection,
  NativeProgressBar,
  NativeSegmentedControl,
} from '../ui/native'
import '../styles/apple-knowledge.css'
import {
  AI_KNOWLEDGE_PACK,
  KNOWLEDGE_FOUNDATION_PATH,
  KNOWLEDGE_TOPIC_BY_ID,
  KNOWLEDGE_TOPICS,
  KNOWLEDGE_TRACK_BY_ID,
  KNOWLEDGE_TRACKS,
  knowledgeLevelLabel,
  knowledgeTopicReferences,
  knowledgeTrackTopics,
  searchKnowledgeTopics,
  type KnowledgeTopic,
  type KnowledgeTopicStatus,
} from './knowledgeCatalog'
import {
  knowledgeProgress,
  nextFoundationTopic,
  selectKnowledgeTopic,
  setKnowledgeTopicStatus,
  toggleKnowledgeBookmark,
  useKnowledgeWorkspaceState,
} from './knowledgeWorkspaceStore'
import { WorkspacePageHeader } from './workspaceIdentity'

type KnowledgeView = 'overview' | 'path' | 'map' | 'lab' | 'topic'
type KnowledgeMainView = Exclude<KnowledgeView, 'topic'>
type LabView = 'rag' | 'tools' | 'agent'

const MAIN_VIEW_OPTIONS = [
  { value: 'overview', label: '概览' },
  { value: 'path', label: '路径' },
  { value: 'map', label: '地图' },
  { value: 'lab', label: '实验室' },
] satisfies Array<{ value: KnowledgeMainView; label: string }>

const LAB_VIEW_OPTIONS = [
  { value: 'rag', label: 'RAG' },
  { value: 'tools', label: '工具调用' },
  { value: 'agent', label: 'Agent' },
] satisfies Array<{ value: LabView; label: string }>

const STATUS_OPTIONS = [
  { value: 'not-started', label: '未开始' },
  { value: 'learning', label: '学习中' },
  { value: 'mastered', label: '已掌握' },
] satisfies Array<{ value: KnowledgeTopicStatus; label: string }>

const MAP_LAYERS = [
  { title: '基础层', description: '数学、经典算法、符号推理与神经网络', trackIds: ['foundations', 'math', 'classical-ml', 'symbolic-ai', 'neural-networks'] },
  { title: '模型能力层', description: '大模型、生成模型、提示、检索、训练与多模态', trackIds: ['transformers', 'generative-models', 'prompting', 'retrieval', 'training', 'multimodal'] },
  { title: '应用编排层', description: '强化决策、RAG、工具和自主任务执行', trackIds: ['reinforcement-learning', 'rag', 'tools', 'agents'] },
  { title: '生产治理层', description: '评估、安全、系统、产品与前沿判断', trackIds: ['evaluation', 'safety', 'systems', 'product', 'frontiers'] },
] as const

const RAG_DOCUMENTS = [
  { id: 'doc-1', title: 'RAG 架构', text: 'RAG 在回答前检索外部知识，把可更新知识与模型参数解耦，并保留证据引用。' },
  { id: 'doc-2', title: '混合检索', text: '关键词检索擅长精确术语和编号，向量检索擅长语义改写，RRF 可以融合两路排名。' },
  { id: 'doc-3', title: '切分策略', text: '文档切分应保留标题层级、表格和代码块结构，块大小要匹配查询粒度。' },
  { id: 'doc-4', title: '忠实回答', text: '生成器应只依据证据回答，在证据不足时澄清或拒答，并把引用放在事实声明附近。' },
  { id: 'doc-5', title: '评估方法', text: 'RAG 需要分别评估语料覆盖、召回率、排序、答案正确性、忠实度和引用有效性。' },
] as const

function statusLabel(status: KnowledgeTopicStatus | undefined) {
  if (status === 'mastered') return '已掌握'
  if (status === 'learning') return '学习中'
  return '未开始'
}

function topicStatusIcon(status: KnowledgeTopicStatus | undefined) {
  if (status === 'mastered') return <Check size={14} />
  if (status === 'learning') return <Play size={13} />
  return <Circle size={12} />
}

function KnowledgeTopicRow({ onOpen, topic }: { onOpen: (topic: KnowledgeTopic) => void; topic: KnowledgeTopic }) {
  const state = useKnowledgeWorkspaceState()
  const status = state.statuses[topic.id]
  return (
    <NativeButton className="knowledge-topic-row" data-status={status ?? 'not-started'} onClick={() => onOpen(topic)}>
      <span className="knowledge-topic-status" aria-hidden="true">{topicStatusIcon(status)}</span>
      <span className="knowledge-topic-row-copy">
        <strong>{topic.title}</strong>
        <small>{topic.summary}</small>
      </span>
      <span className="knowledge-topic-meta"><small>{knowledgeLevelLabel(topic.level)} · {topic.minutes} 分钟</small><ChevronRight size={15} /></span>
    </NativeButton>
  )
}

function KnowledgeOverview({ onOpen, onOpenView }: { onOpen: (topic: KnowledgeTopic) => void; onOpenView: (view: KnowledgeMainView) => void }) {
  const state = useKnowledgeWorkspaceState()
  const progress = knowledgeProgress(state)
  const nextTopic = nextFoundationTopic(state)
  const featured = ['rag-architecture', 'tool-contract', 'agent-anatomy', 'eval-design']
    .map((id) => KNOWLEDGE_TOPIC_BY_ID.get(id))
    .filter((topic): topic is KnowledgeTopic => Boolean(topic))
  return (
    <div className="knowledge-overview">
      <section className="knowledge-welcome" aria-labelledby="knowledge-welcome-title">
        <span className="eyebrow">从原理到生产</span>
        <h2 id="knowledge-welcome-title">建立可迁移的 AI 知识体系</h2>
        <p>不是术语字典，而是一条从数学与经典模型出发，通向 RAG、工具、Agent、安全和生产治理的完整路径。</p>
        <div className="knowledge-welcome-actions">
          {nextTopic ? <NativeButton variant="primary" leadingIcon={<Play size={16} />} onClick={() => onOpen(nextTopic)}>继续学习 · {nextTopic.title}</NativeButton> : null}
          <NativeButton variant="secondary" leadingIcon={<GitBranch size={16} />} onClick={() => onOpenView('path')}>查看学习路径</NativeButton>
        </div>
      </section>

      <section className="knowledge-stat-grid" aria-label="知识库概览">
        <span><strong>{progress.total}</strong><small>核心主题</small></span>
        <span><strong>{KNOWLEDGE_TRACKS.length}</strong><small>知识轨道</small></span>
        <span><strong>{progress.mastered}</strong><small>已经掌握</small></span>
        <span><strong>{state.bookmarks.length}</strong><small>稍后学习</small></span>
      </section>

      <section className="knowledge-section">
        <header><div><span className="eyebrow">必备专题</span><h2>先掌握四条现代 AI 主线</h2></div></header>
        <div className="knowledge-feature-grid">
          {featured.map((topic) => (
            <NativeButton className="knowledge-feature-card" key={topic.id} onClick={() => onOpen(topic)}>
              <span>{KNOWLEDGE_TRACK_BY_ID.get(topic.trackId)?.title}</span>
              <strong>{topic.title}</strong>
              <small>{topic.summary}</small>
              <i>开始学习 <ChevronRight size={14} /></i>
            </NativeButton>
          ))}
        </div>
      </section>

      <section className="knowledge-section">
        <header><div><span className="eyebrow">全景目录</span><h2>17 条知识轨道</h2></div><NativeButton className="knowledge-text-action" onClick={() => onOpenView('map')}>打开知识地图</NativeButton></header>
        <div className="knowledge-track-grid">
          {KNOWLEDGE_TRACKS.map((track) => {
            const mastered = track.topicIds.filter((id) => state.statuses[id] === 'mastered').length
            return (
              <NativeButton className="knowledge-track-card" key={track.id} onClick={() => {
                const topic = KNOWLEDGE_TOPIC_BY_ID.get(track.topicIds[0])
                if (topic) onOpen(topic)
              }}>
                <span>{String(track.index + 1).padStart(2, '0')}</span>
                <strong>{track.title}</strong>
                <small>{track.description}</small>
                <i>{mastered}/{track.topicIds.length} 掌握</i>
              </NativeButton>
            )
          })}
        </div>
      </section>
    </div>
  )
}

function KnowledgePath({ onOpen }: { onOpen: (topic: KnowledgeTopic) => void }) {
  const state = useKnowledgeWorkspaceState()
  return (
    <div className="knowledge-path">
      <section className="knowledge-section knowledge-foundation-path">
        <header><div><span className="eyebrow">推荐顺序</span><h2>AI 工程师基础路径</h2><p>从问题定义到生产发布，共 {KNOWLEDGE_FOUNDATION_PATH.length} 个关键节点。</p></div></header>
        <ol>
          {KNOWLEDGE_FOUNDATION_PATH.map((topicId, index) => {
            const topic = KNOWLEDGE_TOPIC_BY_ID.get(topicId)
            if (!topic) return null
            const status = state.statuses[topic.id]
            return (
              <li key={topic.id} data-status={status ?? 'not-started'}>
                <span>{status === 'mastered' ? <Check size={14} /> : index + 1}</span>
                <KnowledgeTopicRow onOpen={onOpen} topic={topic} />
              </li>
            )
          })}
        </ol>
      </section>
      <section className="knowledge-section knowledge-all-tracks">
        <header><div><span className="eyebrow">按领域深入</span><h2>完整课程目录</h2></div></header>
        {KNOWLEDGE_TRACKS.map((track) => (
          <details key={track.id} open={track.index < 2}>
            <summary><span>{String(track.index + 1).padStart(2, '0')}</span><strong>{track.title}</strong><small>{track.topicIds.length} 个主题</small></summary>
            <div>{knowledgeTrackTopics(track.id).map((topic) => <KnowledgeTopicRow key={topic.id} onOpen={onOpen} topic={topic} />)}</div>
          </details>
        ))}
      </section>
    </div>
  )
}

function KnowledgeMap({ onOpen }: { onOpen: (topic: KnowledgeTopic) => void }) {
  return (
    <div className="knowledge-map" aria-label="AI 知识依赖地图">
      <header className="knowledge-map-intro"><span className="eyebrow">依赖关系</span><h2>知识从基础逐层流向产品</h2><p>每一层都可独立进入；连线语义由主题的先修关系定义，而不是装饰。</p></header>
      {MAP_LAYERS.map((layer, index) => (
        <section className="knowledge-map-layer" key={layer.title}>
          <header><span>{index + 1}</span><div><strong>{layer.title}</strong><small>{layer.description}</small></div></header>
          <div>
            {layer.trackIds.map((trackId) => {
              const track = KNOWLEDGE_TRACK_BY_ID.get(trackId)
              if (!track) return null
              const dependencyCount = knowledgeTrackTopics(track.id).reduce((count, topic) => count + topic.prerequisites.length, 0)
              return (
                <NativeButton className="knowledge-map-node" key={track.id} onClick={() => {
                  const topic = KNOWLEDGE_TOPIC_BY_ID.get(track.topicIds[0])
                  if (topic) onOpen(topic)
                }}>
                  <LibraryBig size={17} />
                  <span><strong>{track.title}</strong><small>{track.topicIds.length} 个主题 · {dependencyCount} 条先修关系</small></span>
                  <ChevronRight size={15} />
                </NativeButton>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

function tokenize(value: string) {
  return [...new Set(value.toLocaleLowerCase('zh-CN').replace(/[^\p{L}\p{N}]+/gu, ' ').split(/\s+/).flatMap((term) => term.length > 2 && /[\u3400-\u9fff]/.test(term) ? [...term] : [term]).filter(Boolean))]
}

function RagLab() {
  const [query, setQuery] = useState('RAG 如何保证回答有依据')
  const [topK, setTopK] = useState<'2' | '3' | '5'>('3')
  const results = useMemo(() => {
    const terms = tokenize(query)
    return RAG_DOCUMENTS.map((document) => {
      const content = `${document.title} ${document.text}`.toLocaleLowerCase('zh-CN')
      const score = terms.reduce((total, term) => total + (content.includes(term) ? 1 : 0), 0)
      return { ...document, score }
    }).sort((left, right) => right.score - left.score).slice(0, Number(topK))
  }, [query, topK])
  return (
    <section className="knowledge-lab-panel">
      <header><span><FlaskConical size={18} /></span><div><h2>RAG 检索装配实验</h2><p>用一个可解释的本地词项检索器观察 query → candidates → context。生产环境可替换为 BM25、向量检索与重排器。</p></div></header>
      <div className="knowledge-lab-controls">
        <BufferedSearchField aria-label="实验查询" placeholder="输入一个问题" value={query} onValueChange={setQuery} />
        <NativeSegmentedControl label="候选数量" value={topK} onChange={setTopK} options={[{ value: '2', label: 'Top 2' }, { value: '3', label: 'Top 3' }, { value: '5', label: 'Top 5' }]} />
      </div>
      <div className="knowledge-pipeline" aria-label="RAG 流程">
        {['查询理解', '候选召回', '重排去重', '上下文装配', '基于证据生成'].map((step, index) => <span key={step}><i>{index + 1}</i><strong>{step}</strong></span>)}
      </div>
      <div className="knowledge-lab-output">
        <section><h3>召回结果</h3>{results.map((result, index) => <article key={result.id}><span>{index + 1}</span><div><strong>{result.title}</strong><p>{result.text}</p></div><small>匹配 {result.score}</small></article>)}</section>
        <section><h3>装配后的上下文</h3><pre><code>{`任务：仅依据证据回答；不足则说明未知。\n问题：${query}\n\n${results.map((result, index) => `[证据 ${index + 1}｜${result.title}]\n${result.text}`).join('\n\n')}`}</code></pre></section>
      </div>
    </section>
  )
}

function ToolLab() {
  const [intent, setIntent] = useState<'weather' | 'order' | 'unsafe'>('weather')
  const samples = {
    weather: { request: '明天上海天气怎么样？', tool: 'get_weather', arguments: { city: '上海', date: '2026-08-11' }, valid: true, note: '只读参数完整，可执行后把结果按 call_id 返回模型。' },
    order: { request: '查询订单 RT-2048', tool: 'get_order', arguments: { order_id: 'RT-2048' }, valid: true, note: '稳定 ID 与展示名称分离，执行器仍需校验当前用户是否有权访问。' },
    unsafe: { request: '删除所有测试数据', tool: 'delete_records', arguments: { scope: '*' }, valid: false, note: '通配目标不可执行：先解析精确资源、展示影响范围并请求授权。' },
  } as const
  const sample = samples[intent]
  return (
    <section className="knowledge-lab-panel">
      <header><span><FlaskConical size={18} /></span><div><h2>Function Calling 契约实验</h2><p>模型提出调用意图，应用做 Schema、权限和业务校验；模型永远不直接执行真实操作。</p></div></header>
      <NativeSegmentedControl label="调用场景" value={intent} onChange={setIntent} options={[{ value: 'weather', label: '天气' }, { value: 'order', label: '订单' }, { value: 'unsafe', label: '高风险' }]} />
      <div className="knowledge-tool-flow">
        <article><span>用户请求</span><strong>{sample.request}</strong></article><ChevronRight size={17} />
        <article><span>模型调用</span><strong>{sample.tool}</strong></article><ChevronRight size={17} />
        <article data-valid={sample.valid}><span>执行器校验</span><strong>{sample.valid ? '通过' : '阻止并升级'}</strong></article>
      </div>
      <pre><code>{JSON.stringify({ type: 'function_call', name: sample.tool, arguments: sample.arguments, call_id: 'call_demo_01' }, null, 2)}</code></pre>
      <p className={sample.valid ? 'knowledge-lab-note success' : 'knowledge-lab-note warning'}>{sample.note}</p>
    </section>
  )
}

function AgentLab() {
  const [mode, setMode] = useState<'research' | 'operations'>('research')
  const stages = mode === 'research'
    ? [
      ['定义目标', '产出带来源的三点结论'], ['规划', '拆分检索、阅读、核验'], ['行动', '并行检索两个独立来源'], ['验证', '逐项检查证据与冲突'], ['完成', '在预算内生成可追溯结果'],
    ]
    : [
      ['定义目标', '安全更新一条业务记录'], ['读取状态', '确认资源、版本与权限'], ['预览变更', '生成精确差异和影响范围'], ['人工确认', '高风险写操作等待授权'], ['执行与审计', '使用幂等键并记录结果'],
    ]
  return (
    <section className="knowledge-lab-panel">
      <header><span><FlaskConical size={18} /></span><div><h2>Agent 控制循环实验</h2><p>对比知识任务与有副作用任务：同样是多步循环，权限、确认和完成条件完全不同。</p></div></header>
      <NativeSegmentedControl label="Agent 场景" value={mode} onChange={setMode} options={[{ value: 'research', label: '研究任务' }, { value: 'operations', label: '业务操作' }]} />
      <ol className="knowledge-agent-loop">
        {stages.map(([title, description], index) => <li key={title}><span>{index + 1}</span><div><strong>{title}</strong><small>{description}</small></div>{index < stages.length - 1 ? <ChevronRight size={15} /> : <Check size={15} />}</li>)}
      </ol>
      <div className="knowledge-agent-guards"><span><strong>最多 8 步</strong><small>防止无界循环</small></span><span><strong>60 秒</strong><small>执行时间预算</small></span><span><strong>{mode === 'operations' ? '必须确认' : '只读工具'}</strong><small>权限边界</small></span></div>
    </section>
  )
}

function KnowledgeLab() {
  const [lab, setLab] = useState<LabView>('rag')
  return (
    <div className="knowledge-lab">
      <div className="knowledge-lab-switcher"><NativeSegmentedControl label="选择实验" value={lab} onChange={setLab} options={LAB_VIEW_OPTIONS} /></div>
      {lab === 'rag' ? <RagLab /> : lab === 'tools' ? <ToolLab /> : <AgentLab />}
    </div>
  )
}

function KnowledgeSearchResults({ onOpen, query }: { onOpen: (topic: KnowledgeTopic) => void; query: string }) {
  const results = useMemo(() => searchKnowledgeTopics(query), [query])
  if (!results.length) return <NativeEmptyState icon={<SearchX size={24} />} title="没有匹配主题" description="尝试搜索 RAG、注意力、评估、安全、向量或 Function Calling。" />
  return (
    <section className="knowledge-search-results">
      <header><span className="eyebrow">搜索结果</span><h2>找到 {results.length} 个相关主题</h2></header>
      <div>{results.map((topic) => <KnowledgeTopicRow key={topic.id} onOpen={onOpen} topic={topic} />)}</div>
    </section>
  )
}

function KnowledgeTopicArticle({ onBack, topic }: { onBack: () => void; topic: KnowledgeTopic }) {
  const state = useKnowledgeWorkspaceState()
  const track = KNOWLEDGE_TRACK_BY_ID.get(topic.trackId)
  const references = knowledgeTopicReferences(topic)
  const related = [...topic.prerequisites, ...KNOWLEDGE_TOPICS.filter((candidate) => candidate.prerequisites.includes(topic.id)).map((candidate) => candidate.id)]
    .filter((id, index, values) => values.indexOf(id) === index)
    .slice(0, 6)
    .map((id) => KNOWLEDGE_TOPIC_BY_ID.get(id))
    .filter((candidate): candidate is KnowledgeTopic => Boolean(candidate))
  const bookmarked = state.bookmarks.includes(topic.id)
  return (
    <article className="knowledge-reader">
      <header>
        <NativeButton className="knowledge-back-action" leadingIcon={<ArrowLeft size={15} />} onClick={onBack}>返回目录</NativeButton>
        <div className="knowledge-reader-heading"><span className="eyebrow">{track?.title} · {knowledgeLevelLabel(topic.level)} · {topic.minutes} 分钟</span><h2>{topic.title}</h2><p>{topic.summary}</p></div>
        <div className="knowledge-reader-actions">
          <NativeButton variant="primary" leadingIcon={state.statuses[topic.id] === 'mastered' ? <Check size={16} /> : <Play size={16} />} onClick={() => setKnowledgeTopicStatus(topic.id, state.statuses[topic.id] === 'mastered' ? 'learning' : 'mastered')}>{state.statuses[topic.id] === 'mastered' ? '已掌握' : '标记为已掌握'}</NativeButton>
          <NativeButton variant="secondary" leadingIcon={bookmarked ? <BookmarkCheck size={16} /> : <Bookmark size={16} />} onClick={() => toggleKnowledgeBookmark(topic.id)}>{bookmarked ? '已收藏' : '稍后学习'}</NativeButton>
        </div>
      </header>
      <section><span className="knowledge-section-number">01</span><div><h3>核心原理</h3><ul>{topic.concepts.map((concept) => <li key={concept}>{concept}</li>)}</ul></div></section>
      <section><span className="knowledge-section-number">02</span><div><h3>动手练习</h3><p>{topic.practice}</p><aside><FlaskConical size={17} /><span><strong>完成标准</strong><small>能解释选择、展示输入输出，并记录一个失败样例，而不只是跑通 happy path。</small></span></aside></div></section>
      <section><span className="knowledge-section-number">03</span><div><h3>常见误区</h3><p className="knowledge-pitfall">{topic.pitfall}</p></div></section>
      {related.length ? <section><span className="knowledge-section-number">04</span><div><h3>相关主题</h3><div className="knowledge-related-topics">{related.map((candidate) => <NativeButton key={candidate.id} onClick={() => selectKnowledgeTopic(candidate.id)}><strong>{candidate.title}</strong><small>{KNOWLEDGE_TRACK_BY_ID.get(candidate.trackId)?.title}</small></NativeButton>)}</div></div></section> : null}
      <section><span className="knowledge-section-number">{related.length ? '05' : '04'}</span><div><h3>一手资料</h3><div className="knowledge-reference-list">{references.map((reference) => <a href={reference.url} key={reference.id} target="_blank" rel="noreferrer"><span><strong>{reference.label}</strong><small>{reference.publisher}</small></span><ExternalLink size={14} /></a>)}</div></div></section>
    </article>
  )
}

export function KnowledgeWorkspace() {
  const state = useKnowledgeWorkspaceState()
  const [view, setView] = useState<KnowledgeView>('overview')
  const [lastMainView, setLastMainView] = useState<KnowledgeMainView>('overview')
  const [query, setQuery] = useState('')
  const selectedTopic = KNOWLEDGE_TOPIC_BY_ID.get(state.selectedTopicId) ?? KNOWLEDGE_TOPICS[0]
  function openTopic(topic: KnowledgeTopic) {
    selectKnowledgeTopic(topic.id)
    setView('topic')
  }
  function openMainView(next: KnowledgeMainView) {
    setLastMainView(next)
    setView(next)
  }
  return (
    <section className="workspace-module-page knowledge-workspace-page">
      <WorkspacePageHeader module="knowledge" eyebrow="知识空间" title="AI 知识库" description={`${AI_KNOWLEDGE_PACK.version} · ${KNOWLEDGE_TOPICS.length} 个主题 · 原理、实践与生产治理`} />
      <div className="knowledge-toolbar">
        <BufferedSearchField aria-label="搜索 AI 知识" placeholder="搜索 RAG、Function Calling、Transformer、安全…" value={query} onValueChange={setQuery} />
        <NativeSegmentedControl label="知识库视图" value={view === 'topic' ? lastMainView : view} onChange={openMainView} options={MAIN_VIEW_OPTIONS} />
      </div>
      <div className="knowledge-content">
        {query.trim() ? <KnowledgeSearchResults query={query} onOpen={openTopic} />
          : view === 'overview' ? <KnowledgeOverview onOpen={openTopic} onOpenView={openMainView} />
            : view === 'path' ? <KnowledgePath onOpen={openTopic} />
              : view === 'map' ? <KnowledgeMap onOpen={openTopic} />
                : view === 'lab' ? <KnowledgeLab />
                  : selectedTopic ? <KnowledgeTopicArticle topic={selectedTopic} onBack={() => setView(lastMainView)} /> : null}
      </div>
    </section>
  )
}

export function KnowledgeInspector() {
  const state = useKnowledgeWorkspaceState()
  const topic = KNOWLEDGE_TOPIC_BY_ID.get(state.selectedTopicId) ?? KNOWLEDGE_TOPICS[0]
  const progress = knowledgeProgress(state)
  if (!topic) return null
  const status = state.statuses[topic.id] ?? 'not-started'
  const prerequisites = topic.prerequisites.map((id) => KNOWLEDGE_TOPIC_BY_ID.get(id)).filter((candidate): candidate is KnowledgeTopic => Boolean(candidate))
  return (
    <div className="knowledge-inspector">
      <NativeInspectorSection eyebrow="学习进度" title={`${progress.mastered} / ${progress.total} 已掌握`}>
        <NativeProgressBar aria-label="AI 知识学习进度" value={progress.percent} />
        <div className="knowledge-inspector-stats"><span><strong>{progress.learning}</strong><small>学习中</small></span><span><strong>{state.bookmarks.length}</strong><small>已收藏</small></span></div>
      </NativeInspectorSection>
      <NativeInspectorSection eyebrow="当前主题" title={topic.title}>
        <p>{topic.summary}</p>
        <dl><div><dt>轨道</dt><dd>{KNOWLEDGE_TRACK_BY_ID.get(topic.trackId)?.title}</dd></div><div><dt>难度</dt><dd>{knowledgeLevelLabel(topic.level)}</dd></div><div><dt>预计</dt><dd>{topic.minutes} 分钟</dd></div></dl>
        <NativeSegmentedControl label="学习状态" value={status} onChange={(next) => setKnowledgeTopicStatus(topic.id, next)} options={STATUS_OPTIONS} />
        <NativeButton className="knowledge-inspector-bookmark" leadingIcon={state.bookmarks.includes(topic.id) ? <BookmarkCheck size={16} /> : <Bookmark size={16} />} onClick={() => toggleKnowledgeBookmark(topic.id)}>{state.bookmarks.includes(topic.id) ? '移出稍后学习' : '添加到稍后学习'}</NativeButton>
      </NativeInspectorSection>
      {prerequisites.length ? <NativeInspectorSection eyebrow="建议先学" title={`${prerequisites.length} 个先修主题`}><div className="knowledge-inspector-links">{prerequisites.map((candidate) => <NativeButton key={candidate.id} onClick={() => selectKnowledgeTopic(candidate.id)}><span>{candidate.title}</span><ChevronRight size={14} /></NativeButton>)}</div></NativeInspectorSection> : null}
      <NativeInspectorSection eyebrow="知识包" title={AI_KNOWLEDGE_PACK.name}>
        <dl><div><dt>版本</dt><dd>{AI_KNOWLEDGE_PACK.version}</dd></div><div><dt>更新</dt><dd>{AI_KNOWLEDGE_PACK.updatedAt}</dd></div><div><dt>当前状态</dt><dd>{statusLabel(status)}</dd></div></dl>
      </NativeInspectorSection>
    </div>
  )
}
