import {
  Bookmark,
  ExternalLink,
  FileSearch,
  Pencil,
  Plus,
  SearchX,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BufferedSearchField,
  DialogPortal,
  NativeButton,
  NativeDialog,
  NativeEmptyState,
  NativeSegmentedControl,
  NativeSelectField,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import '../styles/apple-exam.css'
import { DesignStateIcon } from '../ui/DesignStateIcon'
import {
  EXAM_VIRTUAL_ROW_HEIGHT,
  EXAM_VIRTUAL_THRESHOLD,
  IMPORT_REPORT_OVERSCAN,
} from './appRuntimeConstants'
import { VirtualFixedList } from './VirtualFixedList'
import {
  EXAM_CATEGORIES,
  EXAM_EVIDENCE_LABELS,
  EXAM_KNOWLEDGE_RELEASE,
  EXAM_PUBLICATIONS,
  EXAM_STRATEGIES,
  examCategory,
  examEvidenceFor,
  examStrategySearchText,
  type ExamEvidenceLevel,
  type ExamFormat,
  type ExamPublication,
  type ExamStrategy,
} from './examKnowledge'
import {
  deleteCustomExamKnowledge,
  examKnowledgeStorage,
  exportCustomExamKnowledge,
  importCustomExamKnowledge,
  isCustomExamKnowledge,
  saveCustomExamKnowledge,
  useCustomExamKnowledge,
  type CustomExamKnowledge,
  type CustomExamKnowledgeDraft,
} from './examKnowledgeStore'
import { WorkspacePageOverview } from './workspaceIdentity'
import { LocalKnowledgeTransfer } from './LocalKnowledgeTransfer'

type ExamView = 'encyclopedia' | 'evidence' | 'papers' | 'protocol'
type ExamKnowledgeItem = ExamStrategy | CustomExamKnowledge
type EvidenceFilter = ExamEvidenceLevel | 'custom' | 'all'
type FormatFilter = ExamFormat | 'all'

const BOOKMARK_STORAGE_KEY = 'random-token-studio-exam-bookmarks-v1'
const EXAM_STRATEGY_IDS = new Set(EXAM_STRATEGIES.map((strategy) => strategy.id))
const EXAM_VIEW_OPTIONS = [
  { value: 'encyclopedia', label: '知识库' },
  { value: 'evidence', label: '证据图谱' },
  { value: 'papers', label: '论文库' },
  { value: 'protocol', label: '收录协议' },
] satisfies Array<{ value: ExamView; label: string }>
const EVIDENCE_FILTER_OPTIONS = [
  { value: 'all', label: '全部证据状态' },
  { value: 'custom', label: '个人扩展' },
  ...Object.entries(EXAM_EVIDENCE_LABELS).map(([value, label]) => ({ value: value as ExamEvidenceLevel, label })),
] satisfies Array<{ value: EvidenceFilter; label: string }>
const FORMAT_FILTER_OPTIONS = [
  { value: 'all', label: '全部考试形式' },
  ...(['通用', '选择题', '主观题', '数理题', '开卷', '口试/实操', '机考'] as const).map((value) => ({ value, label: value })),
] satisfies Array<{ value: FormatFilter; label: string }>

function readBookmarks() {
  if (typeof window === 'undefined') return new Set<string>()
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(BOOKMARK_STORAGE_KEY) ?? '[]')
    return new Set(Array.isArray(stored)
      ? stored.filter((value): value is string => typeof value === 'string' && (EXAM_STRATEGY_IDS.has(value) || value.startsWith('custom-')))
      : [])
  } catch {
    return new Set<string>()
  }
}

function writeBookmarks(bookmarks: Set<string>) {
  try {
    window.localStorage.setItem(BOOKMARK_STORAGE_KEY, JSON.stringify([...bookmarks]))
  } catch {
    // 中文注释：隐私模式或存储配额失败时仍保留当前会话收藏，不阻断知识库阅读。
  }
}

const KNOWLEDGE_CATEGORY_OPTIONS = EXAM_CATEGORIES.map((category) => ({ value: category.id, label: `${String(category.index).padStart(2, '0')} ${category.title}` }))
const KNOWLEDGE_FORMAT_OPTIONS = (['通用', '选择题', '主观题', '数理题', '开卷', '口试/实操', '机考'] as const).map((value) => ({ value, label: value }))

function knowledgeForm(item?: CustomExamKnowledge) {
  return {
    aliases: item?.aliases.join('、') ?? '',
    boundary: item?.boundary ?? '',
    categoryId: item?.categoryId ?? EXAM_CATEGORIES[0]?.id ?? '',
    format: item?.formats[0] ?? '通用',
    keywords: item?.keywords.join('、') ?? '',
    rationale: item?.rationale ?? '',
    sourceNote: item?.sourceNote ?? '',
    steps: item?.steps.join('\n') ?? '',
    summary: item?.summary ?? '',
    title: item?.title ?? '',
  }
}

function splitKnowledgeList(value: string) {
  return value.split(/[、,，\n]/).map((item) => item.trim()).filter(Boolean)
}

function ExamKnowledgeEditor({ item, onClose, onDeleted, onSaved }: {
  item?: CustomExamKnowledge
  onClose: () => void
  onDeleted: (itemId: string) => void
  onSaved: (item: CustomExamKnowledge) => void
}) {
  const [form, setForm] = useState(() => knowledgeForm(item))
  const writeGuard = useRef(examKnowledgeStorage.captureWriteGuard())
  const [error, setError] = useState('')
  const [deleteArmed, setDeleteArmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const canSave = Boolean(form.title.trim() && form.summary.trim() && form.steps.trim() && form.categoryId)

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }))
    setError('')
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    try {
      writeGuard.current()
      const draft: CustomExamKnowledgeDraft = {
        aliases: splitKnowledgeList(form.aliases),
        boundary: form.boundary,
        categoryId: form.categoryId,
        formats: [form.format],
        keywords: splitKnowledgeList(form.keywords),
        rationale: form.rationale,
        sourceNote: form.sourceNote,
        steps: form.steps.split('\n').map((step) => step.trim()).filter(Boolean),
        summary: form.summary,
        title: form.title,
      }
      onSaved(await saveCustomExamKnowledge(draft, item?.id, item))
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败，请检查填写内容。')
    } finally { submitting.current = false; setSaving(false) }
  }

  async function remove() {
    if (!item || submitting.current) return
    if (!deleteArmed) {
      setDeleteArmed(true)
      return
    }
    submitting.current = true
    setSaving(true)
    try {
      writeGuard.current()
      await deleteCustomExamKnowledge(item.id, item)
      onDeleted(item.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : '删除失败，请重试。') }
    finally { submitting.current = false; setSaving(false) }
  }

  return (
    <DialogPortal>
      <NativeDialog
        className="exam-knowledge-dialog"
        data-dialog-busy={saving}
        label={item ? '编辑应试知识' : '添加应试知识'}
        title={item ? '编辑知识条目' : '添加知识条目'}
        onClose={onClose}
        footer={<div className="exam-knowledge-form-actions">
          {item ? <NativeButton className={deleteArmed ? 'native-button danger armed' : 'native-button danger'} type="button" disabled={saving} onClick={remove}>{deleteArmed ? '再次确认删除' : '删除'}</NativeButton> : null}
          <NativeButton variant="secondary" disabled={saving} onClick={onClose}>取消</NativeButton>
          <NativeButton variant="primary" type="submit" form="exam-knowledge-editor-form" busy={saving} disabled={!canSave}>{item ? '保存修改' : '添加到知识库'}</NativeButton>
        </div>}
      >
        <form id="exam-knowledge-editor-form" className="exam-knowledge-form" onSubmit={(event) => { void submit(event) }}>
          <label className="exam-knowledge-field exam-knowledge-field-wide">
            <span>标题<small>· 必填</small></span>
            <NativeTextField disabled={saving} autoFocus maxLength={120} value={form.title} placeholder="例如：我的考前证件检查表" onChange={(event) => update('title', event.target.value)} />
          </label>
          <NativeSelectField disabled={saving} label="知识分类" value={form.categoryId} options={KNOWLEDGE_CATEGORY_OPTIONS} onChange={(value) => update('categoryId', value)} />
          <NativeSelectField disabled={saving} label="考试形式" value={form.format} options={KNOWLEDGE_FORMAT_OPTIONS} onChange={(value) => update('format', value)} />
          <label className="exam-knowledge-field exam-knowledge-field-wide">
            <span>摘要<small>· 必填</small></span>
            <NativeTextArea disabled={saving} rows={1} maxLength={1_200} value={form.summary} placeholder="用一两句话说明这项知识解决什么问题。" onChange={(event) => update('summary', event.target.value)} />
          </label>
          <label className="exam-knowledge-field exam-knowledge-field-wide">
            <span>应用要点<small>· 每行一条</small></span>
            <NativeTextArea disabled={saving} rows={3} maxLength={8_000} value={form.steps} placeholder={'确认考试官方规则\n准备所需材料\n在模拟环境中验证流程'} onChange={(event) => update('steps', event.target.value)} />
          </label>
          <label className="exam-knowledge-field">
            <span>原理或依据<small>· 可选</small></span>
            <NativeTextArea disabled={saving} rows={1} maxLength={1_200} value={form.rationale} placeholder="记录为什么有用；未审校内容不会标记为核心证据。" onChange={(event) => update('rationale', event.target.value)} />
          </label>
          <label className="exam-knowledge-field">
            <span>适用边界<small>· 可选</small></span>
            <NativeTextArea disabled={saving} rows={1} maxLength={1_200} value={form.boundary} placeholder="记录不适用的考试、规则或人群。" onChange={(event) => update('boundary', event.target.value)} />
          </label>
          <label className="exam-knowledge-field">
            <span>别名</span>
            <NativeTextField disabled={saving} maxLength={500} value={form.aliases} placeholder="检查清单、考前 checklist" onChange={(event) => update('aliases', event.target.value)} />
          </label>
          <label className="exam-knowledge-field">
            <span>关键词</span>
            <NativeTextField disabled={saving} maxLength={800} value={form.keywords} placeholder="证件、考场、流程" onChange={(event) => update('keywords', event.target.value)} />
          </label>
          <label className="exam-knowledge-field exam-knowledge-field-wide">
            <span>来源或备注<small>· 可选</small></span>
            <NativeTextArea disabled={saving} rows={1} maxLength={1_000} value={form.sourceNote} placeholder="例如官方考务通知、课程笔记、书名或链接。" onChange={(event) => update('sourceNote', event.target.value)} />
          </label>
          {deleteArmed ? <p className="exam-knowledge-error" role="status">再次点击“再次确认删除”以删除当前个人知识。内置知识不会改变。</p> : null}
          {error ? <p className="exam-knowledge-error" role="alert">{error}</p> : null}

        </form>
      </NativeDialog>
    </DialogPortal>
  )
}

function EvidenceBadge({ level }: { level: ExamEvidenceLevel }) {
  return <span className="exam-evidence-badge" data-level={level}>{EXAM_EVIDENCE_LABELS[level]}</span>
}

function StrategyIndex({
  items,
  selectedId,
  onSelect,
}: {
  items: readonly ExamKnowledgeItem[]
  selectedId?: string
  onSelect: (item: ExamKnowledgeItem) => void
}) {
  if (!items.length) {
    return (
      <NativeEmptyState
        className="exam-index-empty"
        icon={<SearchX size={22} />}
        title="没有匹配知识"
        description="调整分类、证据状态或搜索词。"
      />
    )
  }
  return (
    <VirtualFixedList
      items={items}
      threshold={EXAM_VIRTUAL_THRESHOLD}
      rowHeight={EXAM_VIRTUAL_ROW_HEIGHT}
      expandedRow={{ index: items.findIndex((item) => item.id === selectedId), extraHeight: 16 }}
      overscan={IMPORT_REPORT_OVERSCAN}
      className="exam-strategy-list"
      containerProps={{ role: 'navigation', 'aria-label': '应试知识' }}
      renderRow={(item) => (
        <NativeButton
          className={item.id === selectedId ? 'exam-strategy-row active' : 'exam-strategy-row'}
          type="button"
          aria-current={item.id === selectedId ? 'true' : undefined}
          key={item.id}
          onClick={() => onSelect(item)}
        >
          <span>
            <strong>{item.title}</strong>
            <small>{isCustomExamKnowledge(item) ? `个人扩展 · ${item.formats.join(' / ')} · 未审校` : `${examCategory(item.categoryId)?.title} · ${item.formats.join(' / ')} / ${EXAM_EVIDENCE_LABELS[item.evidenceLevel]}`}</small>
          </span>
        </NativeButton>
      )}
    />
  )
}

function StrategyArticle({
  bookmarked,
  item,
  onEdit,
  onToggleBookmark,
  titleRef,
}: {
  bookmarked: boolean
  item: ExamKnowledgeItem
  onEdit?: () => void
  onToggleBookmark: () => void
  titleRef: React.RefObject<HTMLHeadingElement | null>
}) {
  const category = examCategory(item.categoryId)
  return (
    <article className="exam-article">
      <header className="exam-article-header">
        <div className="exam-article-meta">
          {isCustomExamKnowledge(item) ? <span className="exam-custom-badge">个人扩展</span> : <EvidenceBadge level={item.evidenceLevel} />}
          <span>{String(category?.index ?? 0).padStart(2, '0')} · {category?.title}</span>
        </div>
        <div className="exam-entry-actions">
          {onEdit ? <NativeButton className="native-icon-action exam-bookmark-button" title="编辑" type="button" onClick={onEdit}><Pencil size={16} /></NativeButton> : null}
          <NativeButton
            className={bookmarked ? 'native-icon-action exam-bookmark-button active' : 'native-icon-action exam-bookmark-button'}
            type="button"
            aria-pressed={bookmarked}
            title={bookmarked ? '取消收藏' : '收藏知识'}
            onClick={onToggleBookmark}
          >
            <Bookmark size={16} fill={bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
          </NativeButton>
        </div>
        <h2 ref={titleRef} tabIndex={-1}>{item.title}</h2>
        {item.aliases.length ? <p className="exam-aliases">也称：{item.aliases.join('、')}</p> : null}
        <p className="exam-deck">{item.summary}</p>
      </header>
      <section>
        <h3>怎么做</h3>
        <ol>{item.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      </section>
      <section>
        <h3>为什么可能有效</h3>
        <p>{item.rationale}</p>
      </section>
      <aside className="exam-boundary-note" data-level={item.evidenceLevel}>
        <strong>{item.evidenceLevel === 'boundary' ? '不要误用' : '适用边界'}</strong>
        <p><DesignStateIcon name="note" />{item.boundary}</p>
      </aside>
      <footer>
        {item.formats.map((format) => <span key={format}>{format}</span>)}
        {item.keywords.map((keyword) => <span key={keyword}>#{keyword}</span>)}
      </footer>
    </article>
  )
}

function EvidenceRail({ item }: { item: ExamKnowledgeItem }) {
  if (isCustomExamKnowledge(item)) {
    return (
      <aside className="exam-evidence-rail exam-custom-evidence" aria-label="个人扩展信息">
        <header>
          <span>个人扩展</span>
          <strong>尚未进入核心证据审校</strong>
          <small>自定义知识与内置论文证据分开显示，避免把个人经验误标为研究结论。</small>
        </header>
        <section className="exam-custom-source">
          <small>来源或备注</small>
          <p>{item.sourceNote || '尚未填写来源。编辑此条知识时可补充官方规则、书目、课程笔记或链接。'}</p>
          <span>更新于 {new Date(item.updatedAt).toLocaleDateString('zh-CN')}</span>
        </section>
      </aside>
    )
  }
  const publications = examEvidenceFor(item.id)
  return (
    <aside className="exam-evidence-rail" aria-label="论文证据">
      <header>
        <span>证据检索器</span>
        <strong>{publications.length} 篇核心依据</strong>
        <small>每条建议显示支持范围与局限，不以引用数量代替质量。</small>
      </header>
      <div className="exam-evidence-list">
        {publications.map((publication, index) => (
          <section key={publication.id} className="exam-evidence-card">
            <div><span>{index + 1}</span><small>{publication.kind} · {publication.year}</small></div>
            <strong>{publication.title}</strong>
            <p>{publication.finding}</p>
            <details>
              <summary>局限与书目信息</summary>
              <small>{publication.limitation}</small>
              <small>{publication.authors} · {publication.source}</small>
              <a href={publication.url} target="_blank" rel="noreferrer">
                {publication.identifier}<ExternalLink size={13} />
              </a>
            </details>
          </section>
        ))}
      </div>
    </aside>
  )
}

function EvidenceMap({ items: strategies, onOpenCategory }: { items: readonly ExamStrategy[]; onOpenCategory: (categoryId: string) => void }) {
  return (
    <section className="exam-overview-page" aria-labelledby="exam-evidence-map-title">
      <header>
        <span>Evidence Atlas</span>
        <h2 id="exam-evidence-map-title">证据图谱</h2>
        <p>按知识域查看内置知识数量、证据结构和争议区域。点击任一知识域进入对应知识库。</p>
      </header>
      <div className="exam-evidence-map">
        {EXAM_CATEGORIES.flatMap((category) => {
          const items = strategies.filter((item) => item.categoryId === category.id)
          if (!items.length) return []
          const counts = items.reduce<Record<ExamEvidenceLevel, number>>((total, item) => {
            total[item.evidenceLevel] += 1
            return total
          }, { strong: 0, moderate: 0, limited: 0, boundary: 0 })
          return (
            <NativeButton className="exam-map-node" type="button" key={category.id} onClick={() => onOpenCategory(category.id)}>
              <span className="exam-map-copy"><strong>{String(category.index).padStart(2, '0')} {category.title}</strong><small>{category.subtitle} · {items.length} 项知识</small></span>
              {/* 保留当前知识域首次出现的证据顺序，色条宽度始终来自实时统计。 */}
              <span className="exam-map-bars" role="img" aria-label={`强证据 ${counts.strong}，条件性证据 ${counts.moderate}，有限证据 ${counts.limited}，边界 ${counts.boundary}`}>
                {[...new Set(items.map((item) => item.evidenceLevel))].map((level) => counts[level] ? <i key={level} data-level={level} style={{ flexGrow: counts[level] }} /> : null)}
              </span>
            </NativeButton>
          )
        })}
      </div>
      {!strategies.length ? <NativeEmptyState icon={<SearchX size={22} />} title="证据图谱中没有匹配结果" description="清除搜索词后查看完整的 21 个知识域。" /> : null}
    </section>
  )
}

function PublicationRow({ publication }: { publication: ExamPublication }) {
  return (
    <details className="exam-publication-row">
      <summary>
        <span>{publication.kind}<small>{publication.year}</small></span>
        <span><strong>{publication.title}</strong><small>{publication.authors} · {publication.source}</small></span>
        <span>{publication.identifier}</span>
      </summary>
      <div>
        <section><strong>主要发现</strong><p>{publication.finding}</p></section>
        <section><strong>解释限制</strong><p>{publication.limitation}</p></section>
        <a href={publication.url} target="_blank" rel="noreferrer">打开原始来源<ExternalLink size={14} /></a>
      </div>
    </details>
  )
}

function PaperLibrary({ publications, query }: { publications: readonly ExamPublication[]; query: string }) {
  // 汇总与当前搜索、分类后的列表保持一致，避免将全库综述数混入筛选结果。
  const synthesisCount = publications.filter((item) => item.kind === '元分析' || item.kind === '系统综述').length
  return (
    <section className="exam-overview-page exam-papers-page" aria-labelledby="exam-paper-library-title">
      <header>
        <span>Literature Library</span>
        <h2 id="exam-paper-library-title">论文库</h2>
        <p>当前为经典核心证据种子；所有论文均关联到具体技巧，并保留结果边界与原始链接。</p>
      </header>
      <div className="exam-paper-summary"><strong>{publications.length}</strong><span>{query ? '篇匹配论文' : '篇核心论文'} · {synthesisCount} 篇证据综述</span></div>
      {publications.length ? <div className="exam-publication-list">{publications.map((publication) => <PublicationRow publication={publication} key={publication.id} />)}</div> : (
        <NativeEmptyState icon={<FileSearch size={23} />} title="论文库中没有匹配结果" description="尝试搜索作者、标题、主题或 DOI。" />
      )}
    </section>
  )
}

function ProtocolPage() {
  return (
    <section className="exam-overview-page exam-protocol-page" aria-labelledby="exam-protocol-title">
      <header>
        <span>Living Review Protocol</span>
        <h2 id="exam-protocol-title">收录协议与覆盖声明</h2>
        <p>“完整”由可审计范围定义，而不是不可验证的宣传语。</p>
      </header>
      <div className="exam-coverage-statement">
        <ShieldCheck size={14} />
        <span><strong>知识版本 {EXAM_KNOWLEDGE_RELEASE.version}</strong><small>证据检查截至 {EXAM_KNOWLEDGE_RELEASE.reviewedThrough} · {EXAM_KNOWLEDGE_RELEASE.languages.join(' / ')}</small></span>
      </div>
      <div className="exam-protocol-grid">
        <section><b>01</b><strong>范围版本化</strong><p>{EXAM_CATEGORIES.length}个知识域覆盖备考、考场、题型、状态、特殊考试、公平与误区；每次调整保留版本和日期。</p></section>
        <section><b>02</b><strong>多源检索</strong><p>{EXAM_KNOWLEDGE_RELEASE.discoverySources.join('、')}。付费数据库只通过合法授权或用户导入接入。</p></section>
        <section><b>03</b><strong>双向引文追踪</strong><p>从系统综述、元分析和奠基论文同时执行参考文献回溯与后续被引追踪。</p></section>
        <section><b>04</b><strong>规范化与去重</strong><p>优先使用 DOI、PMID，再以标题、作者和年份组合核对；修订版与重复报告建立关联。</p></section>
        <section><b>05</b><strong>声明级证据</strong><p>论文不只挂在文章尾部，而是关联到具体建议、适用人群、结果方向、局限和冲突结果。</p></section>
        <section><b>06</b><strong>撤稿与更新</strong><p>定期检查 Crossref 更新和撤稿元数据；来源变化时重新评估受影响技巧，不静默覆盖历史结论。</p></section>
        <section><b>07</b><strong>版权边界</strong><p>默认保存书目、允许使用的摘要和原始链接；全文仅保存开放许可或用户合法导入内容。</p></section>
        <section><b>08</b><strong>人工复核</strong><p>自动系统可以协助发现与分类，但任何面向用户的效果结论必须经过人工核验后发布。</p></section>
      </div>
      <aside className="exam-protocol-caveat"><strong>本版本的诚实边界</strong><p>当前内置的是可离线使用的经典应试知识与核心论文种子，并允许用户持续添加个人扩展；不宣称穷尽全球持续新增、未数字化或未获授权的全文。后续采集器应公开每个数据库的检索式、命中数、去重数、排除理由和失败状态。</p></aside>
    </section>
  )
}

export function ExamWorkspace() {
  const customKnowledge = useCustomExamKnowledge()
  const [view, setView] = useState<ExamView>('encyclopedia')
  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState('all')
  const [evidenceFilter, setEvidenceFilter] = useState<EvidenceFilter>('all')
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all')
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false)
  const [bookmarks, setBookmarks] = useState(readBookmarks)
  const [selectedStrategyId, setSelectedStrategyId] = useState(EXAM_STRATEGIES[0]?.id ?? '')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<CustomExamKnowledge>()
  const articleTitleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const syncBookmarks = (event: StorageEvent) => {
      if (event.key === BOOKMARK_STORAGE_KEY) setBookmarks(readBookmarks())
    }
    window.addEventListener('storage', syncBookmarks)
    return () => window.removeEventListener('storage', syncBookmarks)
  }, [])
  const allKnowledge = useMemo<readonly ExamKnowledgeItem[]>(() => [...customKnowledge, ...EXAM_STRATEGIES], [customKnowledge])
  const normalizedQuery = query.trim().toLocaleLowerCase('zh-CN')
  const visibleStrategies = useMemo(() => allKnowledge.filter((item) => {
    if (categoryId !== 'all' && item.categoryId !== categoryId) return false
    if (evidenceFilter === 'custom' && !isCustomExamKnowledge(item)) return false
    if (evidenceFilter !== 'all' && evidenceFilter !== 'custom' && item.evidenceLevel !== evidenceFilter) return false
    if (formatFilter !== 'all' && !item.formats.includes(formatFilter)) return false
    if (bookmarkedOnly && !bookmarks.has(item.id)) return false
    const searchText = `${examStrategySearchText(item)} ${isCustomExamKnowledge(item) ? item.sourceNote : ''}`
    return !normalizedQuery || searchText.includes(normalizedQuery)
  }), [allKnowledge, bookmarkedOnly, bookmarks, categoryId, evidenceFilter, formatFilter, normalizedQuery])
  const selectedStrategy = visibleStrategies.find((item) => item.id === selectedStrategyId) ?? visibleStrategies[0]
  const visibleMapStrategies = useMemo(
    () => normalizedQuery ? EXAM_STRATEGIES.filter((item) => examStrategySearchText(item).includes(normalizedQuery)) : EXAM_STRATEGIES,
    [normalizedQuery],
  )
  const visiblePublications = useMemo(() => EXAM_PUBLICATIONS.filter((publication) => {
    if (categoryId !== 'all' && !publication.topics.includes(categoryId)) return false
    if (!normalizedQuery) return true
    const topicLabels = publication.topics.map((topic) => examCategory(topic)?.title ?? topic)
    return [publication.title, publication.authors, publication.source, publication.identifier, publication.finding, ...topicLabels]
      .join(' ')
      .toLocaleLowerCase('zh-CN')
      .includes(normalizedQuery)
  }), [categoryId, normalizedQuery])

  function selectStrategy(item: ExamKnowledgeItem) {
    setSelectedStrategyId(item.id)
    window.requestAnimationFrame(() => articleTitleRef.current?.focus({ preventScroll: true }))
  }

  function toggleBookmark(item: ExamKnowledgeItem) {
    setBookmarks((current) => {
      const next = new Set(current)
      if (next.has(item.id)) next.delete(item.id)
      else next.add(item.id)
      writeBookmarks(next)
      return next
    })
  }

  function openCategory(nextCategoryId: string) {
    setCategoryId(nextCategoryId)
    setEvidenceFilter('all')
    setFormatFilter('all')
    setBookmarkedOnly(false)
    setSelectedStrategyId(allKnowledge.find((item) => item.categoryId === nextCategoryId)?.id ?? '')
    setView('encyclopedia')
  }

  function openNewKnowledge() {
    setEditingItem(undefined)
    setEditorOpen(true)
  }

  function handleKnowledgeSaved(item: CustomExamKnowledge) {
    setEditorOpen(false)
    setEditingItem(undefined)
    setCategoryId(item.categoryId)
    setEvidenceFilter('all')
    setFormatFilter('all')
    setBookmarkedOnly(false)
    setQuery('')
    setSelectedStrategyId(item.id)
    setView('encyclopedia')
  }

  function handleKnowledgeDeleted(itemId: string) {
    setEditorOpen(false)
    setEditingItem(undefined)
    setBookmarks((current) => {
      const next = new Set(current)
      next.delete(itemId)
      writeBookmarks(next)
      return next
    })
    setSelectedStrategyId(EXAM_STRATEGIES[0]?.id ?? '')
  }

  const personalEntry = view === 'encyclopedia' && selectedStrategy && isCustomExamKnowledge(selectedStrategy) ? selectedStrategy : null
  const emptyResult = view === 'encyclopedia' && !selectedStrategy
  function clearFilters() {
    setQuery('')
    setCategoryId('all')
    setEvidenceFilter('all')
    setFormatFilter('all')
    setBookmarkedOnly(false)
    setSelectedStrategyId(EXAM_STRATEGIES[0]?.id ?? '')
  }

  return (
    <section className="exam-page" data-testid="exam-workspace" data-state={personalEntry ? 'personal' : emptyResult ? 'empty' : undefined}>
      {personalEntry ? <header className="exam-personal-heading">
        {/* 精简阅读页保留返回完整知识库的标题入口，筛选状态仍由同一控制器维护。 */}
        <h1><NativeButton className="exam-library-title" aria-label="返回完整应试知识库" onClick={clearFilters}>应试知识库</NativeButton></h1>
        <div className="exam-entry-actions">
          <NativeButton variant="secondary" onClick={() => { setEditingItem(personalEntry); setEditorOpen(true) }}>编辑</NativeButton>
          <NativeButton variant="secondary" aria-pressed={bookmarks.has(personalEntry.id)} onClick={() => toggleBookmark(personalEntry)}>{bookmarks.has(personalEntry.id) ? '已收藏' : '收藏'}</NativeButton>
        </div>
      </header> : null}
      <WorkspacePageOverview
        module="exam"
        eyebrow={null}
        title="应试知识库"
        description={`${EXAM_CATEGORIES.length} 个知识域 · ${EXAM_STRATEGIES.length} 项内置知识${customKnowledge.length ? ` · ${customKnowledge.length} 项个人扩展` : ''} · ${EXAM_PUBLICATIONS.length} 篇核心论文`}
        actions={(
          <div className="exam-header-actions">
            <NativeButton aria-label="添加知识" className="native-button native-button-primary exam-add-knowledge" title="添加知识" type="button" onClick={openNewKnowledge}><Plus size={16} aria-hidden="true" /><span>添加知识</span></NativeButton>
            <NativeButton aria-label={`收藏 ${bookmarks.size}`} className={`native-button native-button-secondary exam-saved-toggle${bookmarkedOnly ? ' active' : ''}`} title={`收藏 ${bookmarks.size}`} type="button" aria-pressed={bookmarkedOnly} onClick={() => { setBookmarkedOnly((value) => !value); setView('encyclopedia') }}>
              <Bookmark size={16} aria-hidden="true" /><span>{bookmarks.size}</span>
            </NativeButton>
          </div>
        )}
      />
      <LocalKnowledgeTransfer storage={examKnowledgeStorage} localOnlyNote="应试收藏仍保存在当前浏览器，不随个人知识同步或导出。" name="应试知识" fileName="exam-knowledge.json" exportData={exportCustomExamKnowledge} importData={importCustomExamKnowledge} />
      <div className="exam-toolbar">
        <label className="exam-search-field"><span className="visually-hidden">搜索应试知识库</span><BufferedSearchField
          aria-label="搜索应试知识库"
          value={query}
          onValueChange={setQuery}
          placeholder="搜索知识、技巧、别名、论文或 DOI"
        /></label>
        <NativeSegmentedControl label="知识库视图" options={EXAM_VIEW_OPTIONS} value={view} onChange={setView} />
      </div>
      <div className="exam-filterbar" role="group" aria-label="知识库筛选">
        <nav className="exam-category-strip" aria-label="知识分类">
          <NativeButton className={categoryId === 'all' ? 'active' : ''} type="button" aria-pressed={categoryId === 'all'} onClick={() => setCategoryId('all')}>全部 <small>{allKnowledge.length}</small></NativeButton>
          {EXAM_CATEGORIES.map((category) => (
            <NativeButton className={categoryId === category.id ? 'active' : ''} type="button" aria-pressed={categoryId === category.id} key={category.id} onClick={() => setCategoryId(category.id)}>
              {String(category.index).padStart(2, '0')} {category.title}<small>{allKnowledge.filter((item) => item.categoryId === category.id).length}</small>
            </NativeButton>
          ))}
        </nav>
        {view === 'encyclopedia' ? (
          <div className="exam-filter-controls">
            <NativeSelectField label="证据" value={evidenceFilter} options={EVIDENCE_FILTER_OPTIONS} onChange={setEvidenceFilter} />
            <NativeSelectField label="形式" value={formatFilter} options={FORMAT_FILTER_OPTIONS} onChange={setFormatFilter} />
          </div>
        ) : null}
      </div>
      {emptyResult ? <div className="exam-empty-actions"><NativeButton variant="secondary" aria-pressed={bookmarkedOnly} onClick={() => { clearFilters(); setBookmarkedOnly(!bookmarkedOnly) }}>收藏 {bookmarks.size}</NativeButton><NativeButton variant="secondary" onClick={clearFilters}>全部</NativeButton></div> : null}
      {view === 'encyclopedia' ? (
        <div className="exam-reader-layout">
          <aside className="exam-index" aria-label="知识目录">
            <header><span>{visibleStrategies.length} 项知识</span><small>{bookmarkedOnly ? '仅显示收藏' : categoryId === 'all' ? '内置知识与个人扩展' : examCategory(categoryId)?.description}</small></header>
            <StrategyIndex items={personalEntry ? visibleStrategies.filter(isCustomExamKnowledge) : visibleStrategies} selectedId={selectedStrategy?.id} onSelect={selectStrategy} />
          </aside>
          {personalEntry ? <article className="exam-article exam-personal-article">
            <header><h2 ref={articleTitleRef} tabIndex={-1}>{personalEntry.title}</h2><p>个人扩展知识</p></header>
            <section><h3>怎么做</h3><p>{personalEntry.steps.join('；')}。</p></section>
            <section><h3>为什么可能有效</h3><p>{personalEntry.rationale}</p></section>
            <section className="exam-custom-evidence" aria-label="个人扩展信息"><h3>个人扩展信息</h3><p>{personalEntry.sourceNote || '尚未填写来源。'} 个人扩展不作为核心论文证据。</p></section>
          </article> : selectedStrategy ? (
            <>
              <StrategyArticle item={selectedStrategy} bookmarked={bookmarks.has(selectedStrategy.id)} onEdit={isCustomExamKnowledge(selectedStrategy) ? () => { setEditingItem(selectedStrategy); setEditorOpen(true) } : undefined} onToggleBookmark={() => toggleBookmark(selectedStrategy)} titleRef={articleTitleRef} />
              <EvidenceRail item={selectedStrategy} />
            </>
          ) : (
            <NativeEmptyState className="exam-reader-empty" icon={<DesignStateIcon name="file" />} title="没有可显示的知识" description="清除筛选，或添加一条新的应试知识。" action={<NativeButton variant="secondary" onClick={openNewKnowledge}>添加知识</NativeButton>} />
          )}
        </div>
      ) : null}
      {view === 'evidence' ? <EvidenceMap items={visibleMapStrategies} onOpenCategory={openCategory} /> : null}
      {view === 'papers' ? <PaperLibrary publications={visiblePublications} query={query} /> : null}
      {view === 'protocol' ? <ProtocolPage /> : null}
      {editorOpen ? <ExamKnowledgeEditor item={editingItem} onClose={() => setEditorOpen(false)} onDeleted={handleKnowledgeDeleted} onSaved={handleKnowledgeSaved} /> : null}
    </section>
  )
}