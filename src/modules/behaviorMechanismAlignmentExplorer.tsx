import { Database, ExternalLink } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  BEHAVIOR_ALIGNMENT_CATALOG,
  BEHAVIOR_ALIGNMENT_COVERAGE,
  BEHAVIOR_ALIGNMENT_KIND_LABELS,
  searchBehaviorAlignmentCatalog,
  type BehaviorAlignmentKind,
} from './behaviorMechanismAlignment'
import { NativeButton, NativeEmptyState, NativeMenu, NativeSearchField } from '../ui/native'

const PAGE_SIZE = 60

export function BehaviorMechanismAlignmentExplorer() {
  const [kind, setKind] = useState<BehaviorAlignmentKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [expandedTheoryId, setExpandedTheoryId] = useState<string | null>(null)
  const matches = useMemo(() => searchBehaviorAlignmentCatalog({ kind, query }), [kind, query])
  const visible = matches.slice(0, limit)

  return <div className="behavior-alignment-directory">
    <section className="behavior-mechanism-intro behavior-alignment-provenance">
      <header><span><Database size={19} /><span><strong>HBCP 权威对齐快照</strong><small>快照 {BEHAVIOR_ALIGNMENT_COVERAGE.snapshotDate} · 提交 {BEHAVIOR_ALIGNMENT_COVERAGE.sourceCommit.slice(0, 8)}</small></span></span><strong>{BEHAVIOR_ALIGNMENT_COVERAGE.total} / {BEHAVIOR_ALIGNMENT_COVERAGE.total}</strong></header>
      <p>该目录逐条保存权威来源中的原始英文名称、定义、来源 ID、层级父项与版本。它用于完整检索和审计；现有“核心机制”仍承担中文讲解、证据边界与训练应用，不能把本体中的每个类别直接当成独立干预处方。</p>
      <div className="behavior-mechanism-reference-list">{BEHAVIOR_ALIGNMENT_CATALOG.sources.map((source) => <a href={source.url} key={source.name} rel="noreferrer" target="_blank"><span><strong>{source.name}</strong><small>版本 {source.version}</small></span><ExternalLink size={14} /></a>)}</div>
    </section>

    <section className="behavior-mechanism-filters behavior-alignment-controls">
      <label><span>来源类型</span><NativeMenu value={kind} onChange={(event) => { setKind(event.target.value as BehaviorAlignmentKind | 'all'); setLimit(PAGE_SIZE) }}><option value="all">全部 {BEHAVIOR_ALIGNMENT_COVERAGE.total} 条</option><option value="theory">理论 · {BEHAVIOR_ALIGNMENT_COVERAGE.theories}</option><option value="mechanism">作用机制 · {BEHAVIOR_ALIGNMENT_COVERAGE.mechanisms}</option><option value="technique">行为改变技术 · {BEHAVIOR_ALIGNMENT_COVERAGE.techniques}</option></NativeMenu></label>
      <NativeSearchField aria-label="搜索权威对齐目录" placeholder="搜索名称、定义、同义词或 BCIO 来源 ID……" value={query} onValueChange={(value) => { setQuery(value); setLimit(PAGE_SIZE) }} />
    </section>

    <section className="behavior-distinction-directory behavior-alignment-results">
      <header><strong>权威条目</strong><small>匹配 {matches.length} 条 · 当前显示 {visible.length} 条</small></header>
      {visible.length ? <div className="behavior-mechanism-distinction-list">{visible.map((entry) => <article data-kind={entry.kind} key={entry.id}>
        <header><span><small>{BEHAVIOR_ALIGNMENT_KIND_LABELS[entry.kind]}</small><strong>{entry.label}</strong></span><code>{entry.sourceId}</code></header>
        <p>{entry.definition || '权威源当前未提供正式定义；本目录保留该空缺，不推测补写。'}</p>
        {entry.kind === 'theory' ? <div className="behavior-alignment-theory-graph"><NativeButton aria-expanded={expandedTheoryId === entry.id} type="button" onClick={() => setExpandedTheoryId((id) => id === entry.id ? null : entry.id)}>理论结构：{entry.constructCount} 个构念 · {entry.tripleCount} 条关系</NativeButton>{expandedTheoryId === entry.id ? <ol>{entry.triples?.map((triple, index) => <li key={`${entry.id}:${index}`}>{triple}</li>)}</ol> : null}</div> : null}
        {entry.synonyms.length || entry.parentSourceId ? <dl>{entry.parentSourceId ? <div><dt>上位项</dt><dd>{entry.parentSourceId}</dd></div> : null}{entry.synonyms.length ? <div><dt>同义词</dt><dd>{entry.synonyms.join('；')}</dd></div> : null}</dl> : null}
        <footer><small>{entry.source} · 版本 {entry.sourceVersion}</small><a href={entry.sourceUrl} rel="noreferrer" target="_blank">查看权威来源<ExternalLink size={13} /></a></footer>
      </article>)}</div> : <NativeEmptyState description="可按英文名称、定义、同义词或来源 ID 搜索。" icon={<Database size={22} />} title="没有匹配的权威条目" />}
      {visible.length < matches.length ? <NativeButton className="behavior-alignment-more" type="button" onClick={() => setLimit((value) => value + PAGE_SIZE)}>再显示 {Math.min(PAGE_SIZE, matches.length - visible.length)} 条</NativeButton> : null}
    </section>
  </div>
}
