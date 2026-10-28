import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import fileTextGlyph from '../assets/system/file-text.svg'
import {
  BEHAVIOR_ALIGNMENT_CATALOG,
  BEHAVIOR_ALIGNMENT_COVERAGE,
  BEHAVIOR_ALIGNMENT_KIND_LABELS,
  behaviorAlignmentById,
  searchBehaviorAlignmentCatalog,
  type BehaviorAlignmentKind,
  type BehaviorAlignmentRecord,
} from './behaviorMechanismAlignment'
import { NativeButton, NativeEmptyState, NativeMenu, NativeSearchField } from '../ui/native'

const PAGE_SIZE = 60

function AlignmentRecordDetails({ entry }: { entry: BehaviorAlignmentRecord }) {
  return <>
    <p>{entry.definition || '权威源当前未提供正式定义；本目录保留该空缺，不推测补写。'}</p>
    <dl><div><dt>来源 ID</dt><dd>{entry.sourceId}</dd></div>{entry.parentSourceId ? <div><dt>上位项</dt><dd>{entry.parentSourceId}</dd></div> : null}{entry.synonyms.length ? <div><dt>同义词</dt><dd>{entry.synonyms.join('；')}</dd></div> : null}</dl>
    <footer><small>{BEHAVIOR_ALIGNMENT_KIND_LABELS[entry.kind]} · {entry.source} · 版本 {entry.sourceVersion}</small><a href={entry.sourceUrl} rel="noreferrer" target="_blank">查看权威来源</a></footer>
  </>
}

export function BehaviorMechanismAlignmentExplorer() {
  const [kind, setKind] = useState<BehaviorAlignmentKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [expandedTheoryId, setExpandedTheoryId] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const matches = useMemo(() => searchBehaviorAlignmentCatalog({ kind, query }), [kind, query])
  const visible = matches.slice(0, limit)
  const theory = expandedTheoryId ? behaviorAlignmentById(expandedTheoryId) : undefined

  // 理论详情复用当前检索状态；收起后仍回到原来的来源筛选与已加载条数。
  useLayoutEffect(() => { rootRef.current?.closest('.native-sheet-body')?.scrollTo({ top: 0 }) }, [expandedTheoryId])

  if (theory) return <div className="behavior-alignment-directory behavior-alignment-theory-page" ref={rootRef}>
    <header className="behavior-mechanism-heading"><strong>理论结构 · 已展开</strong><p>只展示原目录保存的构念及关系，不推测补写。</p></header>
    <div className="behavior-directory-list">
      <section className="behavior-directory-row"><strong>来源 ID</strong><small>{theory.sourceId} · {theory.label}</small></section>
      <section className="behavior-directory-row"><strong>构念与关系</strong><small>{theory.constructCount} 个构念 · {theory.tripleCount} 条原始关系</small><details className="behavior-alignment-theory-graph"><summary>查看 {theory.tripleCount} 条完整关系</summary><ol>{theory.triples?.map((triple, index) => <li key={`${theory.id}:${index}`}>{triple}</li>)}</ol></details></section>
      <section className="behavior-directory-row"><strong>上位项与同义词</strong><small>{theory.parentSourceId || '来源未记录上位项'}{theory.synonyms.length ? ` · ${theory.synonyms.join('；')}` : ' · 来源未记录同义词'}</small></section>
    </div>
    <NativeButton aria-expanded="true" className="native-action-button behavior-alignment-theory-toggle" type="button" onClick={() => setExpandedTheoryId(null)}>收起理论结构</NativeButton>
    <p className="behavior-alignment-notice">目录未提供正式定义时明确保留空缺。</p>
    <details className="behavior-mechanism-more"><summary>定义、来源与版本</summary><AlignmentRecordDetails entry={theory} /></details>
  </div>

  return <div className="behavior-alignment-directory" ref={rootRef}>
    <header className="behavior-mechanism-heading"><strong>HBCP 权威对齐快照</strong><p>保留权威原始名称、定义、来源 ID、层级父项和版本。</p></header>
    <section className="behavior-mechanism-filters behavior-alignment-controls">
      <label><span>来源类型</span><NativeMenu aria-label="来源类型" value={kind} onChange={(event) => { setKind(event.target.value as BehaviorAlignmentKind | 'all'); setLimit(PAGE_SIZE) }}><option value="all">全部</option><option value="theory">理论 · {BEHAVIOR_ALIGNMENT_COVERAGE.theories}</option><option value="mechanism">作用机制 · {BEHAVIOR_ALIGNMENT_COVERAGE.mechanisms}</option><option value="technique">行为改变技术 · {BEHAVIOR_ALIGNMENT_COVERAGE.techniques}</option></NativeMenu></label>
      <label><span>搜索权威对齐目录</span><NativeSearchField aria-label="搜索权威对齐目录" placeholder="搜索名称、定义、同义词或 BCIO 来源 ID……" value={query} onValueChange={(value) => { setQuery(value); setLimit(PAGE_SIZE) }} /></label>
    </section>
    <section className="behavior-alignment-results" aria-label="权威条目">
      {visible.length ? <div className="behavior-directory-list">{visible.map((entry) => <article className="behavior-directory-row" data-kind={entry.kind} key={entry.id}>
        <details><summary aria-label={entry.kind === 'theory' ? `理论结构：${entry.constructCount} 个构念 · ${entry.tripleCount} 条关系` : undefined} onClick={entry.kind === 'theory' ? (event) => { event.preventDefault(); setExpandedTheoryId(entry.id) } : undefined}><strong>{entry.label}</strong><small>{entry.definition || '权威源尚未提供正式定义'}</small></summary><AlignmentRecordDetails entry={entry} /></details>
      </article>)}</div> : <NativeEmptyState description="可按英文名称、定义、同义词或来源 ID 搜索。" icon={<img alt="" src={fileTextGlyph} width={24} height={24} />} title="没有匹配的权威条目" />}
      {visible.length < matches.length ? <NativeButton className="native-action-button behavior-alignment-more" type="button" onClick={() => setLimit((value) => value + PAGE_SIZE)}>再显示{Math.min(PAGE_SIZE, matches.length - visible.length)}条</NativeButton> : null}
    </section>
    <details className="behavior-mechanism-more behavior-alignment-provenance"><summary>来源与快照信息</summary>
      <strong>{BEHAVIOR_ALIGNMENT_COVERAGE.total} / {BEHAVIOR_ALIGNMENT_COVERAGE.total}</strong><p>快照 {BEHAVIOR_ALIGNMENT_COVERAGE.snapshotDate} · 提交 {BEHAVIOR_ALIGNMENT_COVERAGE.sourceCommit.slice(0, 8)}；匹配 {matches.length} 条，当前显示 {visible.length} 条。</p>
      <p>该目录逐条保存权威来源中的原始英文名称、定义、来源 ID、层级父项与版本。它用于完整检索和审计；现有“核心机制”仍承担中文讲解、证据边界与训练应用，不能把本体中的每个类别直接当成独立干预处方。</p>
      <div className="behavior-mechanism-reference-list">{BEHAVIOR_ALIGNMENT_CATALOG.sources.map((source) => <a href={source.url} key={source.name} rel="noreferrer" target="_blank"><strong>{source.name}</strong><small>版本 {source.version}</small></a>)}</div>
    </details>
  </div>
}