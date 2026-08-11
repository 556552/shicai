import {
  Bookmark,
  BookmarkCheck,
  BookOpenText,
  ExternalLink,
  FileSearch,
  Network,
  SearchX,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BufferedSearchField, NativeButton, NativeEmptyState, NativeSegmentedControl, NativeSelectField } from '../ui/native'
import '../styles/apple-exam.css'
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
import { WorkspacePageOverview } from './workspaceIdentity'

type ExamView = 'encyclopedia' | 'evidence' | 'papers' | 'protocol'
type EvidenceFilter = ExamEvidenceLevel | 'all'
type FormatFilter = ExamFormat | 'all'

const BOOKMARK_STORAGE_KEY = 'random-token-studio-exam-bookmarks-v1'
const EXAM_STRATEGY_IDS = new Set(EXAM_STRATEGIES.map((strategy) => strategy.id))
const EXAM_VIEW_OPTIONS = [
  { value: 'encyclopedia', label: '百科' },
  { value: 'evidence', label: '证据图谱' },
  { value: 'papers', label: '论文库' },
  { value: 'protocol', label: '收录协议' },
] satisfies Array<{ value: ExamView; label: string }>
const EVIDENCE_FILTER_OPTIONS = [
  { value: 'all', label: '全部证据状态' },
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
      ? stored.filter((value): value is string => typeof value === 'string' && EXAM_STRATEGY_IDS.has(value))
      : [])
  } catch {
    return new Set<string>()
  }
}

function writeBookmarks(bookmarks: Set<string>) {
  try {
    window.localStorage.setItem(BOOKMARK_STORAGE_KEY, JSON.stringify([...bookmarks]))
  } catch {
    // 中文注释：隐私模式或存储配额失败时仍保留当前会话收藏，不阻断百科阅读。
  }
}

function EvidenceBadge({ level }: { level: ExamEvidenceLevel }) {
  return <span className="exam-evidence-badge" data-level={level}>{EXAM_EVIDENCE_LABELS[level]}</span>
}

function StrategyIndex({
  items,
  selectedId,
  onSelect,
}: {
  items: readonly ExamStrategy[]
  selectedId?: string
  onSelect: (item: ExamStrategy) => void
}) {
  if (!items.length) {
    return (
      <NativeEmptyState
        className="exam-index-empty"
        icon={<SearchX size={22} />}
        title="没有匹配技巧"
        description="调整分类、证据状态或搜索词。"
      />
    )
  }
  return (
    <nav className="exam-strategy-list" aria-label="应试技巧">
      {items.map((item) => (
        <NativeButton
          className={item.id === selectedId ? 'exam-strategy-row active' : 'exam-strategy-row'}
          type="button"
          aria-current={item.id === selectedId ? 'true' : undefined}
          key={item.id}
          onClick={() => onSelect(item)}
        >
          <span>
            <strong>{item.title}</strong>
            <small>{examCategory(item.categoryId)?.title} · {item.formats.join(' / ')}</small>
          </span>
          <EvidenceBadge level={item.evidenceLevel} />
        </NativeButton>
      ))}
    </nav>
  )
}

function StrategyArticle({
  bookmarked,
  item,
  onToggleBookmark,
  titleRef,
}: {
  bookmarked: boolean
  item: ExamStrategy
  onToggleBookmark: () => void
  titleRef: React.RefObject<HTMLHeadingElement | null>
}) {
  const category = examCategory(item.categoryId)
  return (
    <article className="exam-article">
      <header className="exam-article-header">
        <div className="exam-article-meta">
          <EvidenceBadge level={item.evidenceLevel} />
          <span>{String(category?.index ?? 0).padStart(2, '0')} · {category?.title}</span>
          {item.classic ? <span><Sparkles size={12} />经典技巧</span> : null}
        </div>
        <NativeButton
          className={bookmarked ? 'exam-bookmark-button active' : 'exam-bookmark-button'}
          type="button"
          aria-pressed={bookmarked}
          title={bookmarked ? '取消收藏' : '收藏技巧'}
          onClick={onToggleBookmark}
        >
          {bookmarked ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          <span>{bookmarked ? '已收藏' : '收藏'}</span>
        </NativeButton>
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
        <p>{item.boundary}</p>
      </aside>
      <footer>
        {item.formats.map((format) => <span key={format}>{format}</span>)}
        {item.keywords.map((keyword) => <span key={keyword}>#{keyword}</span>)}
      </footer>
    </article>
  )
}

function EvidenceRail({ item }: { item: ExamStrategy }) {
  const publications = examEvidenceFor(item.id)
  return (
    <aside className="exam-evidence-rail" aria-label="论文证据">
      <header>
        <span>证据检查器</span>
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
            </details>
            <a href={publication.url} target="_blank" rel="noreferrer">
              {publication.identifier}<ExternalLink size={13} />
            </a>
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
        <p>按知识域查看技巧数量、证据结构和争议区域。点击任一知识域进入对应百科。</p>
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
              <span className="exam-map-index">{String(category.index).padStart(2, '0')}</span>
              <span className="exam-map-copy"><strong>{category.title}</strong><small>{category.subtitle}</small></span>
              <span className="exam-map-count">{items.length}</span>
              <span className="exam-map-bars" role="img" aria-label={`强证据 ${counts.strong}，条件性证据 ${counts.moderate}，有限证据 ${counts.limited}，边界 ${counts.boundary}`}>
                {(['strong', 'moderate', 'limited', 'boundary'] as const).map((level) => counts[level] ? <i key={level} data-level={level} style={{ flexGrow: counts[level] }} /> : null)}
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
  return (
    <section className="exam-overview-page exam-papers-page" aria-labelledby="exam-paper-library-title">
      <header>
        <span>Literature Library</span>
        <h2 id="exam-paper-library-title">论文库</h2>
        <p>当前为经典核心证据种子；所有论文均关联到具体技巧，并保留结果边界与原始链接。</p>
      </header>
      <div className="exam-paper-summary"><strong>{publications.length}</strong><span>{query ? '篇匹配论文' : '篇核心论文'} · {EXAM_PUBLICATIONS.filter((item) => item.kind === '元分析' || item.kind === '系统综述').length} 篇证据综合</span></div>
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
        <ShieldCheck size={24} />
        <span><strong>知识版本 {EXAM_KNOWLEDGE_RELEASE.version}</strong><small>证据检查截至 {EXAM_KNOWLEDGE_RELEASE.reviewedThrough} · {EXAM_KNOWLEDGE_RELEASE.languages.join(' / ')}</small></span>
      </div>
      <div className="exam-protocol-grid">
        <section><b>01</b><strong>范围版本化</strong><p>21 个知识域覆盖备考、考场、题型、状态、特殊考试、公平与误区；每次调整保留版本和日期。</p></section>
        <section><b>02</b><strong>多源检索</strong><p>{EXAM_KNOWLEDGE_RELEASE.discoverySources.join('、')}。付费数据库只通过合法授权或用户导入接入。</p></section>
        <section><b>03</b><strong>双向引文追踪</strong><p>从系统综述、元分析和奠基论文同时执行参考文献回溯与后续被引追踪。</p></section>
        <section><b>04</b><strong>规范化与去重</strong><p>优先使用 DOI、PMID，再以标题、作者和年份组合核对；修订版与重复报告建立关联。</p></section>
        <section><b>05</b><strong>声明级证据</strong><p>论文不只挂在文章尾部，而是关联到具体建议、适用人群、结果方向、局限和冲突结果。</p></section>
        <section><b>06</b><strong>撤稿与更新</strong><p>定期检查 Crossref 更新和撤稿元数据；来源变化时重新评估受影响技巧，不静默覆盖历史结论。</p></section>
        <section><b>07</b><strong>版权边界</strong><p>默认保存书目、允许使用的摘要和原始链接；全文仅保存开放许可或用户合法导入内容。</p></section>
        <section><b>08</b><strong>人工复核</strong><p>自动系统可以协助发现与分类，但任何面向用户的效果结论必须经过人工核验后发布。</p></section>
      </div>
      <aside className="exam-protocol-caveat"><strong>本版本的诚实边界</strong><p>当前内置的是可离线使用的经典技巧百科与核心论文种子，不宣称穷尽全球持续新增、未数字化或未获授权的全文。后续采集器应公开每个数据库的检索式、命中数、去重数、排除理由和失败状态。</p></aside>
    </section>
  )
}

export function ExamWorkspace() {
  const [view, setView] = useState<ExamView>('encyclopedia')
  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState('all')
  const [evidenceFilter, setEvidenceFilter] = useState<EvidenceFilter>('all')
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all')
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false)
  const [bookmarks, setBookmarks] = useState(readBookmarks)
  const [selectedStrategyId, setSelectedStrategyId] = useState(EXAM_STRATEGIES[0]?.id ?? '')
  const articleTitleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const syncBookmarks = (event: StorageEvent) => {
      if (event.key === BOOKMARK_STORAGE_KEY) setBookmarks(readBookmarks())
    }
    window.addEventListener('storage', syncBookmarks)
    return () => window.removeEventListener('storage', syncBookmarks)
  }, [])
  const normalizedQuery = query.trim().toLocaleLowerCase('zh-CN')
  const visibleStrategies = useMemo(() => EXAM_STRATEGIES.filter((item) => {
    if (categoryId !== 'all' && item.categoryId !== categoryId) return false
    if (evidenceFilter !== 'all' && item.evidenceLevel !== evidenceFilter) return false
    if (formatFilter !== 'all' && !item.formats.includes(formatFilter)) return false
    if (bookmarkedOnly && !bookmarks.has(item.id)) return false
    return !normalizedQuery || examStrategySearchText(item).includes(normalizedQuery)
  }), [bookmarkedOnly, bookmarks, categoryId, evidenceFilter, formatFilter, normalizedQuery])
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

  function selectStrategy(item: ExamStrategy) {
    setSelectedStrategyId(item.id)
    window.requestAnimationFrame(() => articleTitleRef.current?.focus({ preventScroll: true }))
  }

  function toggleBookmark(item: ExamStrategy) {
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
    setSelectedStrategyId(EXAM_STRATEGIES.find((item) => item.categoryId === nextCategoryId)?.id ?? '')
    setView('encyclopedia')
  }

  return (
    <section className="exam-page" data-testid="exam-workspace">
      <WorkspacePageOverview
        module="exam"
        eyebrow="证据驱动的应试知识系统"
        title="应试百科"
        description={`${EXAM_CATEGORIES.length} 个知识域 · ${EXAM_STRATEGIES.length} 项技巧 · ${EXAM_PUBLICATIONS.length} 篇核心论文`}
        actions={(
          <NativeButton className={bookmarkedOnly ? 'exam-saved-toggle active' : 'exam-saved-toggle'} type="button" aria-pressed={bookmarkedOnly} onClick={() => { setBookmarkedOnly((value) => !value); setView('encyclopedia') }}>
            <Bookmark size={15} /><span>收藏 {bookmarks.size}</span>
          </NativeButton>
        )}
      />
      <div className="exam-toolbar">
        <BufferedSearchField
          aria-label="搜索应试百科"
          value={query}
          onValueChange={setQuery}
          placeholder="搜索技巧、别名、题型、论文或 DOI"
        />
        <NativeSegmentedControl label="百科模式" options={EXAM_VIEW_OPTIONS} value={view} onChange={setView} />
      </div>
      <div className="exam-filterbar" aria-label="百科筛选">
        <nav className="exam-category-strip" aria-label="知识分类">
          <NativeButton className={categoryId === 'all' ? 'active' : ''} type="button" aria-pressed={categoryId === 'all'} onClick={() => setCategoryId('all')}>全部 <small>{EXAM_STRATEGIES.length}</small></NativeButton>
          {EXAM_CATEGORIES.map((category) => (
            <NativeButton className={categoryId === category.id ? 'active' : ''} type="button" aria-pressed={categoryId === category.id} key={category.id} onClick={() => setCategoryId(category.id)}>
              {String(category.index).padStart(2, '0')} {category.title}<small>{EXAM_STRATEGIES.filter((item) => item.categoryId === category.id).length}</small>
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
      {view === 'encyclopedia' ? (
        <div className="exam-reader-layout">
          <aside className="exam-index" aria-label="技巧目录">
            <header><span>{visibleStrategies.length} 项技巧</span><small>{bookmarkedOnly ? '仅显示收藏' : categoryId === 'all' ? '全部知识域' : examCategory(categoryId)?.description}</small></header>
            <StrategyIndex items={visibleStrategies} selectedId={selectedStrategy?.id} onSelect={selectStrategy} />
          </aside>
          {selectedStrategy ? (
            <>
              <StrategyArticle item={selectedStrategy} bookmarked={bookmarks.has(selectedStrategy.id)} onToggleBookmark={() => toggleBookmark(selectedStrategy)} titleRef={articleTitleRef} />
              <EvidenceRail item={selectedStrategy} />
            </>
          ) : (
            <NativeEmptyState className="exam-reader-empty" icon={<BookOpenText size={24} />} title="没有可显示的技巧" description="清除筛选或添加收藏后再查看。" />
          )}
        </div>
      ) : null}
      {view === 'evidence' ? <EvidenceMap items={visibleMapStrategies} onOpenCategory={openCategory} /> : null}
      {view === 'papers' ? <PaperLibrary publications={visiblePublications} query={query} /> : null}
      {view === 'protocol' ? <ProtocolPage /> : null}
      <div className="exam-module-signature" aria-hidden="true"><Network size={13} /> Evidence Atlas · {EXAM_KNOWLEDGE_RELEASE.version}</div>
    </section>
  )
}
