import {
  BookOpenText,
  ChevronRight,
  ExternalLink,
  FileText,
  Plus,
  Tags,
} from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  BufferedSearchField,
  DialogPortal,
  NativeButton,
  NativeDialog,
  NativeEmptyState,
  NativeInspectorSection,
  NativeSegmentedControl,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import '../styles/apple-knowledge.css'
import categoryGlyph from '../assets/knowledge/folder.svg'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import { DesignStateIcon } from '../ui/DesignStateIcon'
import {
  IMPORT_REPORT_OVERSCAN,
  KNOWLEDGE_VIRTUAL_ROW_HEIGHT,
  KNOWLEDGE_VIRTUAL_THRESHOLD,
} from './appRuntimeConstants'
import { VirtualFixedList } from './VirtualFixedList'
import { MOBILE_TAB_BAR_QUERY } from './useAppEnvironment'
import {
  AI_KNOWLEDGE_PACK,
  KNOWLEDGE_TOPIC_BY_ID,
  KNOWLEDGE_TOPICS,
  KNOWLEDGE_TRACKS,
  knowledgeTopicReferences,
  type KnowledgeTopic,
} from './knowledgeCatalog'
import {
  EMPTY_CUSTOM_KNOWLEDGE_DRAFT,
  addCustomKnowledgeEntry,
  aiKnowledgeStorage,
  deleteCustomKnowledgeEntry,
  exportCustomKnowledge,
  importCustomKnowledge,
  knowledgeEntries,
  knowledgeEntryById,
  createKnowledgeSearch,
  selectKnowledgeEntry,
  updateCustomKnowledgeEntry,
  useKnowledgeWorkspaceState,
  validateCustomKnowledgeDraft,
  type CustomKnowledgeDraft,
  type CustomKnowledgeDraftErrors,
  type KnowledgeEntry,
  type UserKnowledgeEntry,
} from './knowledgeWorkspaceStore'
import { WorkspacePageHeader } from './workspaceIdentity'
import { LocalKnowledgeTransfer } from './LocalKnowledgeTransfer'

type KnowledgeView = 'all' | 'categories' | 'sources' | 'entry'
type KnowledgeMainView = Exclude<KnowledgeView, 'entry'>
type SourceFilter = 'all' | KnowledgeEntry['kind']

const MAIN_VIEW_OPTIONS = [
  { value: 'all', label: '全部知识' },
  { value: 'categories', label: '分类' },
  { value: 'sources', label: '来源' },
] satisfies Array<{ value: KnowledgeMainView; label: string }>

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(date)
    : '未知'
}

function knowledgeCategoryCounts(entries: readonly KnowledgeEntry[]) {
  const counts = new Map<string, number>()
  for (const entry of entries) counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1)
  // 同数量按名称码位排序，避免混合中英文分类随运行环境改变目录顺序。
  return [...counts.entries()].sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))
}

function customDraftFromEntry(entry?: UserKnowledgeEntry): CustomKnowledgeDraft {
  if (!entry) return { ...EMPTY_CUSTOM_KNOWLEDGE_DRAFT, tags: [] }
  return {
    body: entry.entry.body,
    category: entry.category,
    sourceLabel: entry.entry.sourceLabel,
    sourceUrl: entry.entry.sourceUrl,
    summary: entry.summary,
    tags: [...entry.tags],
    title: entry.title,
  }
}

function KnowledgeEntryRow({ entry, onOpen }: { entry: KnowledgeEntry; onOpen: (entry: KnowledgeEntry) => void }) {
  return (
    <NativeButton className="knowledge-entry-row" onClick={() => onOpen(entry)}>
      <span className="knowledge-entry-symbol" data-kind={entry.kind} aria-hidden="true">
        {entry.kind === 'custom' ? <FileText size={17} /> : <BookOpenText size={17} />}
      </span>
      <span className="knowledge-entry-copy">
        <span><strong>{entry.title}</strong>{entry.kind === 'custom' ? <i>自定义</i> : null}</span>
        <small>{entry.summary}</small>
      </span>
      <span className="knowledge-entry-meta"><small>{entry.category}</small><ChevronRight size={15} /></span>
    </NativeButton>
  )
}

function KnowledgeEntryList({ entries, onAdd, onOpen }: { entries: readonly KnowledgeEntry[]; onAdd?: () => void; onOpen: (entry: KnowledgeEntry) => void }) {
  if (!entries.length) return <NativeEmptyState icon={<DesignStateIcon name="file" />} title="没有匹配的知识" description="调整搜索词或筛选条件，也可以添加一条新知识。" action={onAdd ? <NativeButton leadingIcon={<Plus size={15} />} onClick={onAdd}>添加知识</NativeButton> : undefined} />
  return (
    <VirtualFixedList
      items={entries}
      threshold={KNOWLEDGE_VIRTUAL_THRESHOLD}
      rowHeight={KNOWLEDGE_VIRTUAL_ROW_HEIGHT}
      overscan={IMPORT_REPORT_OVERSCAN}
      className="knowledge-entry-list"
      containerProps={{ 'aria-label': '知识条目' }}
      renderRow={(entry) => <KnowledgeEntryRow entry={entry} key={entry.id} onOpen={onOpen} />}
    />
  )
}

function KnowledgeOverview({ entries, onOpen, onOpenCategory }: {
  entries: readonly KnowledgeEntry[]
  onAdd?: () => void
  onOpen: (entry: KnowledgeEntry) => void
  onOpenCategory: (category: string) => void
}) {
  const categories = knowledgeCategoryCounts(entries)
  const customEntries = entries.filter((entry) => entry.kind === 'custom')
  const featuredIds = ['rag-architecture', 'tool-contract']
  const featured = featuredIds.map((id) => entries.find((entry) => entry.id === id)).filter((entry): entry is KnowledgeEntry => Boolean(entry))
  return (
    <div className="knowledge-overview">
      <section className="knowledge-welcome" aria-labelledby="knowledge-welcome-title">
        <span className="eyebrow">知识资产</span>
        <h2 id="knowledge-welcome-title">可检索、可维护的 AI 知识库</h2>
        <p>统一收录 AI 原理、工程方法与生产实践。内置知识作为通用底座，自定义条目、分类、标签和来源可随业务持续扩展。</p>
      </section>

      <section className="knowledge-stat-grid" aria-label="知识库概览">
        <span><small>全部知识</small><strong>{entries.length}</strong></span>
        <span><small>知识分类</small><strong>{categories.length}</strong></span>
        <span><small>内置知识</small><strong>{KNOWLEDGE_TOPICS.length}</strong></span>
        <span><small>自定义知识</small><strong>{customEntries.length}</strong></span>
      </section>

      {customEntries.length ? (
        <section className="knowledge-section">
          <header><div><span className="eyebrow">最近添加</span><h2>自定义知识</h2></div></header>
          <KnowledgeEntryList entries={customEntries.slice(0, 5)} onOpen={onOpen} />
        </section>
      ) : null}

      <section className="knowledge-section">
        <header><div><span className="eyebrow">核心条目</span><h2>现代 AI 必备知识</h2></div></header>
        <div className="knowledge-feature-grid">
          {featured.map((entry) => (
            <NativeButton className="knowledge-feature-card" key={entry.id} onClick={() => onOpen(entry)}>
              <span>{entry.category}</span><strong>{entry.title}</strong><small>{entry.summary}</small><i>查看知识 ›</i>
            </NativeButton>
          ))}
        </div>
      </section>

      <section className="knowledge-section">
        <header><div><span className="eyebrow">分类目录</span><h2>{categories.length} 个知识分类</h2></div></header>
        <div className="knowledge-category-grid">
          {categories.map(([category, count]) => (
            <NativeButton className="knowledge-category-card" key={category} onClick={() => onOpenCategory(category)}>
              <strong>{category}</strong><small>{count} 条知识</small>
            </NativeButton>
          ))}
        </div>
      </section>
    </div>
  )
}

function KnowledgeCategories({ entries, onAdd, onOpen }: {
  entries: readonly KnowledgeEntry[]
  onAdd: (category: string) => void
  onOpen: (category: string) => void
}) {
  const categories = knowledgeCategoryCounts(entries)
  return (
    <section className="knowledge-directory">
      <header><div><h2>按主题组织知识</h2><p>分类由现有条目自动汇总，添加知识时输入新分类即可扩展目录。</p></div></header>
      <div className="knowledge-directory-grid">
        {categories.map(([category, count]) => (
          <article key={category}>
            <span><NativeAssetIcon asset={categoryGlyph} size={24} /></span>
            <NativeButton className="knowledge-category-open" onClick={() => onOpen(category)}><strong>{category}</strong><small>{count} 条知识</small></NativeButton>
            <NativeButton onClick={() => onOpen(category)}>查看</NativeButton>
            <NativeButton leadingIcon={<Plus size={14} />} onClick={() => onAdd(category)}>添加</NativeButton>
          </article>
        ))}
      </div>
    </section>
  )
}

function KnowledgeSources({ entries, onAdd, onOpenSource }: {
  entries: readonly KnowledgeEntry[]
  onAdd: () => void
  onOpenSource: (source: SourceFilter) => void
}) {
  const builtIn = entries.filter((entry) => entry.kind === 'built-in').length
  const custom = entries.length - builtIn
  return (
    <section className="knowledge-directory">
      <header><div><h2>通用底座与自定义扩展</h2><p>内置知识包保持通用且只读，自定义知识由当前工作区维护。</p></div></header>
      <div className="knowledge-source-grid">
        <NativeButton onClick={() => onOpenSource('built-in')}>
          <strong>内置 AI 知识包</strong><small title={`知识版本 ${AI_KNOWLEDGE_PACK.version}`}>{builtIn} 条 · 通用知识底座</small><span className="knowledge-source-description">覆盖LLM、RAG、Function Calling、Skill、Harness、Agent、记忆、护栏与推理系统。</span><i>查看全部</i>
        </NativeButton>
        <NativeButton onClick={() => custom ? onOpenSource('custom') : onAdd()}>
          <strong>自定义知识</strong><small>{custom} 条</small><span className="knowledge-source-description">添加产品术语、业务实践、内部规范或任何需要长期保存的知识。</span><i>{custom ? '查看全部' : '添加第一条'}</i>
        </NativeButton>
      </div>
    </section>
  )
}

function builtInRelatedTopics(topic: KnowledgeTopic) {
  return [...topic.prerequisites, ...KNOWLEDGE_TOPICS.filter((candidate) => candidate.prerequisites.includes(topic.id)).map((candidate) => candidate.id)]
    .filter((id, index, values) => values.indexOf(id) === index)
    .slice(0, 6)
    .map((id) => KNOWLEDGE_TOPIC_BY_ID.get(id))
    .filter((candidate): candidate is KnowledgeTopic => Boolean(candidate))
}

function KnowledgeEntryArticle({ entry, entries, onBack, onDelete, onEdit, onOpen }: {
  entry: KnowledgeEntry
  entries: readonly KnowledgeEntry[]
  onBack: () => void
  onDelete: (entry: UserKnowledgeEntry) => void
  onEdit: (entry: UserKnowledgeEntry) => void
  onOpen: (entry: KnowledgeEntry) => void
}) {
  const related = entry.kind === 'built-in'
    ? builtInRelatedTopics(entry.topic).map((topic) => entries.find((candidate) => candidate.id === topic.id)).filter((candidate): candidate is KnowledgeEntry => Boolean(candidate))
    : entries.filter((candidate) => candidate.id !== entry.id && candidate.category === entry.category).slice(0, 6)
  const references = entry.kind === 'built-in' ? knowledgeTopicReferences(entry.topic) : []
  const customHasSource = entry.kind === 'custom' && Boolean(entry.entry.sourceLabel || entry.entry.sourceUrl)
  const relatedSectionNumber = entry.kind === 'built-in'
    ? '04'
    : String(2 + Number(entry.tags.length > 0) + Number(customHasSource)).padStart(2, '0')
  const hasSourceAndRelated = entry.kind === 'built-in' || related.length > 0
  const referenceSectionNumber = hasSourceAndRelated ? '05' : '04'
  return (
    <article className="knowledge-reader" data-kind={entry.kind}>
      <header>
        {entry.kind === 'built-in' ? <NativeButton className="knowledge-back-action" aria-label="返回知识库" onClick={onBack}>← 返回知识库</NativeButton> : null}
        <div className="knowledge-reader-heading"><span className="eyebrow">{entry.kind === 'custom' ? `自定义知识 · ${entry.category}` : `${entry.category} · 内置知识`}</span><h2>{entry.title}</h2>{entry.kind === 'built-in' ? <p>{entry.summary}</p> : null}</div>
        {entry.kind === 'custom' ? <div className="knowledge-reader-actions"><NativeButton variant="secondary" onClick={onBack}>返回知识库</NativeButton><NativeButton variant="secondary" onClick={() => onEdit(entry)}>编辑</NativeButton><NativeButton variant="secondary" onClick={() => onDelete(entry)}>删除</NativeButton></div> : null}
      </header>
      {entry.kind === 'custom' ? (
        <>
          <section><span className="knowledge-section-number">01</span><div><h3>知识正文</h3><div className="knowledge-custom-body">{entry.entry.body}</div></div></section>
          {entry.tags.length ? <section><span className="knowledge-section-number">02</span><div><h3>标签</h3><p className="knowledge-tag-list">{entry.tags.join('、')}</p></div></section> : null}
          {customHasSource ? <section><span className="knowledge-section-number">{entry.tags.length ? '03' : '02'}</span><div><h3>来源</h3>{entry.entry.sourceUrl ? <a className="knowledge-custom-source" href={entry.entry.sourceUrl} target="_blank" rel="noreferrer">{entry.entry.sourceLabel ? `${entry.entry.sourceLabel} · ` : ''}{entry.entry.sourceUrl}</a> : <p>{entry.entry.sourceLabel}</p>}</div></section> : null}
        </>
      ) : (
        <>
          <section><span className="knowledge-section-number">01</span><div><h3>核心原理</h3><p>{entry.topic.concepts[0]}</p>{entry.topic.concepts.length > 1 ? <ul>{entry.topic.concepts.slice(1).map((concept) => <li key={concept}>{concept}</li>)}</ul> : null}</div></section>
          <section><span className="knowledge-section-number">02</span><div><h3>实践应用</h3><p>{entry.topic.practice}</p></div></section>
          <section><span className="knowledge-section-number">03</span><div><h3>注意事项</h3><p className="knowledge-pitfall">{entry.topic.pitfall}</p></div></section>
        </>
      )}
      {hasSourceAndRelated ? <section><span className="knowledge-section-number">{relatedSectionNumber}</span><div><h3>{entry.kind === 'built-in' ? '来源与关联' : '相关知识'}</h3>{entry.kind === 'built-in' ? <p className="knowledge-source-guide">保留内置条目来源、标签与相关知识入口。</p> : null}<div className="knowledge-related-topics">{related.map((candidate) => <NativeButton key={candidate.id} onClick={() => onOpen(candidate)}><strong>{candidate.title}</strong><small>{candidate.category}</small></NativeButton>)}</div></div></section> : null}
      {references.length ? <section><span className="knowledge-section-number">{referenceSectionNumber}</span><div><h3>参考资料</h3><div className="knowledge-reference-list">{references.map((reference) => <a href={reference.url} key={reference.id} target="_blank" rel="noreferrer"><span><strong>{reference.label}</strong><small>{reference.publisher}</small></span><ExternalLink size={14} /></a>)}</div></div></section> : null}
    </article>
  )
}

function KnowledgeEditorDialog({ editing, initialDraft, onClose, onSaved }: {
  editing?: UserKnowledgeEntry
  initialDraft: CustomKnowledgeDraft
  onClose: () => void
  onSaved: (entry: UserKnowledgeEntry['entry']) => void
}) {
  const [draft, setDraft] = useState(initialDraft)
  const writeGuard = useRef(aiKnowledgeStorage.captureWriteGuard())
  const [errors, setErrors] = useState<CustomKnowledgeDraftErrors>({})
  const errorId = useId()
  // 校验文案和字段共享标识，让错误态及辅助技术指向同一处反馈。
  const fieldNames: Record<keyof CustomKnowledgeDraft, string> = { title: '标题 必填', category: '分类 必填', summary: '摘要 必填', body: '正文 必填', sourceUrl: '来源链接', sourceLabel: '来源名称', tags: '标签' }
  const fieldError = (key: keyof CustomKnowledgeDraft) => ({ disabled: saving, 'aria-label': fieldNames[key], 'aria-invalid': errors[key] ? true : undefined, 'aria-describedby': errors[key] ? `${errorId}-${key}` : undefined })
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const [tagsText, setTagsText] = useState(initialDraft.tags.join('，'))
  function update<Key extends keyof CustomKnowledgeDraft>(key: Key, value: CustomKnowledgeDraft[Key]) {
    setDraft((current) => ({ ...current, [key]: value }))
    setErrors((current) => current[key] ? { ...current, [key]: undefined } : current)
    setSubmitError('')
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    const pending = { ...draft, tags: tagsText.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean) }
    const result = validateCustomKnowledgeDraft(pending)
    if (!result.valid) {
      setErrors(result.errors)
      setSubmitError(Object.values(result.errors).join(' '))
      return
    }
    submitting.current = true
    setSaving(true)
    try {
      writeGuard.current()
      const saved = editing ? await updateCustomKnowledgeEntry(editing.id, result.value, editing.entry) : await addCustomKnowledgeEntry(result.value)
      onSaved(saved)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '保存失败，请保留内容后重试。')
    } finally { submitting.current = false; setSaving(false) }
  }
  const hasFieldErrors = Object.values(errors).some(Boolean)
  return (
    <DialogPortal>
      <NativeDialog className={hasFieldErrors ? 'knowledge-editor-dialog is-invalid' : 'knowledge-editor-dialog'} data-dialog-busy={saving} label={editing ? '编辑知识' : '添加知识'} title={editing ? '编辑知识' : '添加知识'} onClose={onClose} footer={<><NativeButton variant="secondary" disabled={saving} onClick={onClose}>取消</NativeButton><NativeButton type="submit" form="knowledge-editor-form" variant="primary" busy={saving}>{editing ? '保存更改' : '添加知识'}</NativeButton></>}>
        <form id="knowledge-editor-form" className="knowledge-editor-form" data-invalid={hasFieldErrors || undefined} onSubmit={(event) => { void submit(event) }}>
          <label><span id={`${errorId}-title-label`}>标题 <i>· 必填</i></span><NativeTextField autoFocus {...fieldError('title')} value={draft.title} onChange={(event) => update('title', event.currentTarget.value)} placeholder="例如：客服 RAG 的引用规范" />{errors.title ? <small id={`${errorId}-title`} role="alert">{errors.title}</small> : null}</label>
          <label><span id={`${errorId}-category-label`}>分类 <i>· 必填</i></span><NativeTextField {...fieldError('category')} value={draft.category} onChange={(event) => update('category', event.currentTarget.value)} placeholder="选择已有名称或输入新分类" />{errors.category ? <small id={`${errorId}-category`} role="alert">{errors.category}</small> : null}</label>
          <label className="knowledge-editor-wide"><span id={`${errorId}-summary-label`}>摘要 <i>· 必填</i></span><NativeTextArea rows={1} {...fieldError('summary')} value={draft.summary} onChange={(event) => update('summary', event.currentTarget.value)} placeholder="用一句话说明这条知识解决什么问题" />{errors.summary ? <small id={`${errorId}-summary`} role="alert">{errors.summary}</small> : null}</label>
          <label className="knowledge-editor-wide"><span id={`${errorId}-body-label`}>正文 <i>· 必填</i></span><NativeTextArea rows={1} {...fieldError('body')} value={draft.body} onChange={(event) => update('body', event.currentTarget.value)} placeholder="记录原理、做法、约束、示例或其他需要长期保存的内容" />{errors.body ? <small id={`${errorId}-body`} role="alert">{errors.body}</small> : null}</label>
          <label className="knowledge-editor-wide knowledge-editor-optional"><span>标签</span><NativeTextField disabled={saving} value={tagsText} onChange={(event) => { setTagsText(event.currentTarget.value); setSubmitError('') }} placeholder="RAG，检索，引用（用逗号分隔）" /></label>
          <label className="knowledge-editor-optional"><span>来源名称</span><NativeTextField disabled={saving} value={draft.sourceLabel} onChange={(event) => update('sourceLabel', event.currentTarget.value)} placeholder="文档、论文或团队名称" /></label>
          <label className="knowledge-editor-source-url"><span id={`${errorId}-sourceUrl-label`}>来源链接</span><NativeTextField inputMode="url" {...fieldError('sourceUrl')} value={draft.sourceUrl} onChange={(event) => update('sourceUrl', event.currentTarget.value)} placeholder="https://…" />{errors.sourceUrl ? <small id={`${errorId}-sourceUrl`} role="alert">{errors.sourceUrl}</small> : null}</label>
          {submitError ? <p className="knowledge-editor-submit-error" role="alert">{submitError}</p> : null}
        </form>
      </NativeDialog>
    </DialogPortal>
  )
}

export function KnowledgeWorkspace() {
  const pageRef = useRef<HTMLElement>(null)
  const mainScrollTopRef = useRef(0)
  const scrollFrameRef = useRef(0)
  const state = useKnowledgeWorkspaceState()
  const entries = useMemo(() => knowledgeEntries({ customEntries: state.customEntries }), [state.customEntries])
  const searchEntries = useMemo(() => createKnowledgeSearch(entries), [entries])
  const [view, setView] = useState<KnowledgeView>('all')
  const [lastMainView, setLastMainView] = useState<KnowledgeMainView>('all')
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [editor, setEditor] = useState<{ draft: CustomKnowledgeDraft; entry?: UserKnowledgeEntry } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<UserKnowledgeEntry | null>(null)
  const deleteGuard = useRef<(() => void) | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const deletingRef = useRef(false)
  const selectedEntry = knowledgeEntryById(state, state.selectedEntryId) ?? entries[0]
  const visibleEntries = useMemo(() => searchEntries(query, (entry) => {
    if (categoryFilter && entry.category !== categoryFilter) return false
    return sourceFilter === 'all' || entry.kind === sourceFilter
  }), [categoryFilter, searchEntries, query, sourceFilter])
  useEffect(() => () => window.cancelAnimationFrame(scrollFrameRef.current), [])
  function scrollContainer() {
    const page = pageRef.current
    // 手机由外层工作区滚动；详情切换和返回必须使用同一个实际滚动容器。
    return page && window.matchMedia(MOBILE_TAB_BAR_QUERY).matches
      ? page.closest<HTMLElement>('.workspace') ?? page
      : page
  }
  function scrollPageTo(top: number) {
    window.cancelAnimationFrame(scrollFrameRef.current)
    scrollFrameRef.current = window.requestAnimationFrame(() => scrollContainer()?.scrollTo({ left: 0, top }))
  }
  function openEntry(entry: KnowledgeEntry) {
    if (view !== 'entry') mainScrollTopRef.current = scrollContainer()?.scrollTop ?? 0
    selectKnowledgeEntry(entry.id)
    setView('entry')
    scrollPageTo(0)
  }
  function openMainView(next: KnowledgeMainView) {
    setLastMainView(next)
    setView(next)
    if (next !== 'all') {
      setQuery('')
      setCategoryFilter(null)
      setSourceFilter('all')
    }
    scrollPageTo(0)
  }
  function updateQuery(next: string) {
    setQuery(next)
    if (!next.trim()) return
    setLastMainView('all')
    setView('all')
    scrollPageTo(0)
  }
  function returnToMainView() {
    setView(lastMainView)
    scrollPageTo(mainScrollTopRef.current)
  }
  function showCategory(category: string) {
    setCategoryFilter(category)
    setSourceFilter('all')
    setQuery('')
    openMainView('all')
  }
  function showSource(source: SourceFilter) {
    setSourceFilter(source)
    setCategoryFilter(null)
    setQuery('')
    openMainView('all')
  }
  function beginAdd(category = '') {
    setEditor({ draft: { ...customDraftFromEntry(), category } })
  }
  async function deleteKnowledge() {
    if (!deleteTarget || deletingRef.current) return
    deletingRef.current = true
    setDeleting(true)
    setDeleteError('')
    try {
      deleteGuard.current?.()
      await deleteCustomKnowledgeEntry(deleteTarget.id, deleteTarget.entry)
      setDeleteTarget(null)
      setView('all')
      scrollPageTo(0)
    } catch (error) { setDeleteError(error instanceof Error ? error.message : '删除失败，请重试。') }
    finally { deletingRef.current = false; setDeleting(false) }
  }
  const isEmptyResult = view !== 'entry' && Boolean(query.trim() || categoryFilter || sourceFilter !== 'all') && !visibleEntries.length
  return (
    <section className="workspace-module-page knowledge-workspace-page" ref={pageRef}
      data-entry-kind={view === 'entry' ? selectedEntry?.kind : undefined}
      data-empty={isEmptyResult || undefined}>
      {view === 'entry' && selectedEntry?.kind === 'custom' ? <h1 className="knowledge-personal-title">我的知识条目</h1> : null}
      <WorkspacePageHeader module="knowledge" eyebrow="知识空间" title="AI 知识库" description={`${entries.length} 条知识 · ${knowledgeCategoryCounts(entries).length} 个分类 · 支持自定义扩展`} actions={!isEmptyResult ? <NativeButton variant="primary" onClick={() => beginAdd()}>添加知识</NativeButton> : undefined} />
      <LocalKnowledgeTransfer storage={aiKnowledgeStorage} name="AI 知识" fileName="ai-knowledge.json" exportData={exportCustomKnowledge} importData={importCustomKnowledge} />
      <div className="knowledge-toolbar">
        <div className="knowledge-search-field"><span>搜索 AI 知识</span><BufferedSearchField aria-label="搜索 AI 知识" placeholder="搜索标题、正文、分类或标签…" value={query} onValueChange={updateQuery} /></div>
        <NativeSegmentedControl label="知识库视图" value={view === 'entry' ? lastMainView : view} onChange={openMainView} options={MAIN_VIEW_OPTIONS} />
      </div>
      <div className="knowledge-active-filters" aria-label="当前筛选">
        {categoryFilter ? <NativeButton onClick={() => { setCategoryFilter(null); scrollPageTo(0) }}>分类：{categoryFilter} ×</NativeButton> : null}
        {sourceFilter !== 'all' ? <NativeButton onClick={() => { setSourceFilter('all'); scrollPageTo(0) }}>来源：{sourceFilter === 'built-in' ? '内置知识' : '自定义知识'} ×</NativeButton> : null}
      </div>
      <div className="knowledge-content">
        {view === 'entry' && selectedEntry ? <KnowledgeEntryArticle entry={selectedEntry} entries={entries} onBack={returnToMainView} onDelete={(entry) => { deleteGuard.current = aiKnowledgeStorage.captureWriteGuard(); setDeleteError(''); setDeleteTarget(entry) }} onEdit={(entry) => setEditor({ draft: customDraftFromEntry(entry), entry })} onOpen={openEntry} />
          : query.trim() || categoryFilter || sourceFilter !== 'all' ? (
          <section className="knowledge-results"><header><div><h2>知识条目</h2><p>搜索与筛选结果<span className="visually-hidden">，{visibleEntries.length} 条结果</span></p></div></header><KnowledgeEntryList entries={visibleEntries} onAdd={() => beginAdd(categoryFilter ?? '')} onOpen={openEntry} /></section>
        ) : view === 'all' ? <KnowledgeOverview entries={entries} onAdd={() => beginAdd()} onOpen={openEntry} onOpenCategory={showCategory} />
          : view === 'categories' ? <KnowledgeCategories entries={entries} onAdd={beginAdd} onOpen={showCategory} />
            : view === 'sources' ? <KnowledgeSources entries={entries} onAdd={() => beginAdd()} onOpenSource={showSource} />
              : null}
      </div>
      {editor ? <KnowledgeEditorDialog editing={editor.entry} initialDraft={editor.draft} onClose={() => setEditor(null)} onSaved={(entry) => { setEditor(null); openEntry(knowledgeEntryById({ ...state, customEntries: [entry, ...state.customEntries.filter((candidate) => candidate.id !== entry.id)] }, entry.id) ?? entries[0]) }} /> : null}
      {deleteTarget ? <DialogPortal><NativeDialog className="knowledge-delete-dialog" data-dialog-busy={deleting} label="删除知识" title="删除这条知识？" onClose={() => setDeleteTarget(null)} footer={<><NativeButton variant="secondary" disabled={deleting} onClick={() => setDeleteTarget(null)}>取消</NativeButton><NativeButton variant="danger-filled" busy={deleting} onClick={deleteKnowledge}>删除知识</NativeButton></>}><p className="knowledge-delete-warning">“{deleteTarget.title}”将从当前知识库中移除，此操作不可撤销。</p><p>内置知识不会受到影响。</p>{deleteError ? <p role="alert">{deleteError}</p> : null}</NativeDialog></DialogPortal> : null}
    </section>
  )
}

export function KnowledgeInspector() {
  const state = useKnowledgeWorkspaceState()
  const entries = useMemo(() => knowledgeEntries({ customEntries: state.customEntries }), [state.customEntries])
  const entry = knowledgeEntryById(state, state.selectedEntryId) ?? entries[0]
  const categoryCount = knowledgeCategoryCounts(entries).length
  const customCount = state.customEntries.length
  if (!entry) return null
  return (
    <div className="knowledge-inspector">
      <NativeInspectorSection eyebrow="知识库" title={`${entries.length} 条知识`}>
        <div className="knowledge-inspector-stats"><span><strong>{categoryCount}</strong><small>分类</small></span><span><strong>{customCount}</strong><small>自定义</small></span></div>
      </NativeInspectorSection>
      <NativeInspectorSection eyebrow="当前知识" title={entry.title}>
        <p>{entry.summary}</p>
        <dl><div><dt>分类</dt><dd>{entry.category}</dd></div><div><dt>来源</dt><dd>{entry.kind === 'custom' ? '自定义' : '内置知识包'}</dd></div><div><dt>更新</dt><dd>{formatDate(entry.updatedAt)}</dd></div></dl>
        {entry.tags.length ? <div className="knowledge-inspector-tags"><Tags size={14} />{entry.tags.slice(0, 6).map((tag) => <span key={tag}>{tag}</span>)}</div> : null}
      </NativeInspectorSection>
      <NativeInspectorSection eyebrow="内置知识包" title={AI_KNOWLEDGE_PACK.name}>
        <dl><div><dt>版本</dt><dd>{AI_KNOWLEDGE_PACK.version}</dd></div><div><dt>知识</dt><dd>{KNOWLEDGE_TOPICS.length} 条</dd></div><div><dt>分类</dt><dd>{KNOWLEDGE_TRACKS.length} 个</dd></div></dl>
      </NativeInspectorSection>
    </div>
  )
}