import { GitMerge, Pencil, RefreshCw, Tag, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { TagStat } from './appSupport'
import type { TagCenterEntry, TagCenterQuery, TagCenterResult, TagCenterSource } from './tagCenterTypes'
import {
  NativeButton,
  NativeEmptyState,
  NativeSearchField,
  NativeSelectField,
  NativeTextField,
  type NativeSelectOption,
} from '../ui/native'

const tagSourceOptions: NativeSelectOption<TagCenterSource>[] = [
  { value: 'all', label: '全部来源' },
  { value: 'material', label: '素材' },
  { value: 'quote', label: '语录' },
  { value: 'mixed', label: '共同使用' },
]

type TagActionMode = 'rename' | 'merge' | 'delete'

export type TagCenterPanelProps = {
  busy: boolean
  initialTags: TagStat[]
  onDeleteTag: (name: string) => Promise<boolean>
  onLoadTagCenter: (query: TagCenterQuery) => Promise<TagCenterResult>
  onMergeTags: (sourceName: string, targetName: string) => Promise<boolean>
  onRenameTag: (name: string, newName: string) => Promise<boolean>
  statusOk: boolean
}

function resultFromStats(tags: TagStat[]): TagCenterResult {
  const entries = tags.map((tag) => ({
    ...tag,
    materialGroupCount: 0,
    quoteGroupCount: 0,
    totalCount: tag.materialCount + tag.quoteCount,
  }))
  return {
    tags: entries,
    total: entries.length,
    summary: {
      materialCount: entries.reduce((count, tag) => count + tag.materialCount, 0),
      quoteCount: entries.reduce((count, tag) => count + tag.quoteCount, 0),
    },
  }
}

function tagMatchesSource(tag: TagCenterEntry, source: TagCenterSource) {
  if (source === 'material') return tag.materialCount > 0
  if (source === 'quote') return tag.quoteCount > 0
  if (source === 'mixed') return tag.materialCount > 0 && tag.quoteCount > 0
  return true
}

// 中文注释：是什么：TagCenterPanel 的 React 组件；为什么：系统设置需要全局标签管理入口；用处：展示标签统计并执行重命名、合并、删除；目的：把公共产品的标签治理集中到一个轻量页面。
export function TagCenterPanel({
  busy,
  initialTags,
  onDeleteTag,
  onLoadTagCenter,
  onMergeTags,
  onRenameTag,
  statusOk,
}: TagCenterPanelProps) {
  const [result, setResult] = useState<TagCenterResult>(() => resultFromStats(initialTags))
  const [searchTerm, setSearchTerm] = useState('')
  const [source, setSource] = useState<TagCenterSource>('all')
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [activeTag, setActiveTag] = useState<TagCenterEntry | null>(null)
  const [actionMode, setActionMode] = useState<TagActionMode | null>(null)
  const [draftName, setDraftName] = useState('')
  const disabled = busy || loading || !statusOk
  const normalizedSearch = searchTerm.trim().replace(/^#+/, '').toLowerCase()
  const displayedTags = useMemo(() => result.tags.filter((tag) => {
    if (!tagMatchesSource(tag, source)) return false
    if (!normalizedSearch) return true
    return tag.name.includes(normalizedSearch)
  }), [normalizedSearch, result.tags, source])

  useEffect(() => {
    if (result.tags.length || !initialTags.length) return
    setResult(resultFromStats(initialTags))
  }, [initialTags, result.tags.length])

  useEffect(() => {
    if (!statusOk) return
    void refreshTags()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusOk])

  async function refreshTags() {
    if (!statusOk) return
    setLoading(true)
    setErrorMessage('')
    try {
      const next = await onLoadTagCenter({ searchTerm, source, limit: 300 })
      setResult(next)
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '标签中心加载失败')
    } finally {
      setLoading(false)
    }
  }

  function startAction(tag: TagCenterEntry, mode: TagActionMode) {
    setActiveTag(tag)
    setActionMode(mode)
    setDraftName(mode === 'rename' ? tag.name : '')
    setErrorMessage('')
  }

  function cancelAction() {
    setActiveTag(null)
    setActionMode(null)
    setDraftName('')
  }

  async function submitAction() {
    if (!activeTag || !actionMode) return
    let ok = false
    if (actionMode === 'rename') ok = await onRenameTag(activeTag.name, draftName)
    if (actionMode === 'merge') ok = await onMergeTags(activeTag.name, draftName)
    if (actionMode === 'delete') ok = await onDeleteTag(activeTag.name)
    if (!ok) return
    cancelAction()
    await refreshTags()
  }

  const totalUsage = result.summary.materialCount + result.summary.quoteCount

  return (
    <section className="system-settings-card tag-center-panel">
      <div className="system-settings-card-head tag-center-head">
        <div>
          <span className="eyebrow">标签</span>
          <strong>全局标签管理</strong>
          <small>统计 {result.total} 个标签 · 引用 {totalUsage} 次</small>
        </div>
        <NativeButton className="native-action-button" type="button" onClick={() => void refreshTags()} disabled={disabled}>
          <RefreshCw size={16} />
          <span>{loading ? '读取中' : '刷新'}</span>
        </NativeButton>
      </div>

      <div className="tag-center-toolbar">
        <NativeSearchField
          aria-label="搜索标签"
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="搜索标签"
          value={searchTerm}
        />
        <NativeSelectField<TagCenterSource>
          label="来源"
          onChange={setSource}
          options={tagSourceOptions}
          value={source}
        />
      </div>

      <div className="tag-center-summary" aria-label="标签统计">
        <span><small>素材引用</small><strong>{result.summary.materialCount}</strong></span>
        <span><small>语录引用</small><strong>{result.summary.quoteCount}</strong></span>
        <span><small>当前显示</small><strong>{displayedTags.length}</strong></span>
        <span><small>共同标签</small><strong>{result.tags.filter((tag) => tag.materialCount > 0 && tag.quoteCount > 0).length}</strong></span>
      </div>

      {errorMessage ? <div className="tag-center-error">{errorMessage}</div> : null}

      {activeTag && actionMode ? (
        <form className="tag-center-editor" onSubmit={(event) => {
          event.preventDefault()
          void submitAction()
        }}>
          <Tag size={16} />
          <strong>#{activeTag.name}</strong>
          {actionMode === 'delete' ? (
            <span>删除后会从 {activeTag.totalCount} 条素材/语录引用中移除。</span>
          ) : (
            <NativeTextField
              aria-label={actionMode === 'rename' ? '新标签名' : '目标标签名'}
              onChange={(event) => setDraftName(event.target.value)}
              placeholder={actionMode === 'rename' ? '新标签名' : '合并到标签'}
              value={draftName}
            />
          )}
          <NativeButton className="native-action-button primary" type="submit" disabled={disabled}>
            <span>{actionMode === 'delete' ? '确认删除' : '确认'}</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={cancelAction} disabled={disabled}>
            <span>取消</span>
          </NativeButton>
        </form>
      ) : null}

      {displayedTags.length ? (
        <div className="tag-center-list">
          {displayedTags.map((tag) => (
            <article className="tag-center-row" key={tag.name}>
              <div className="tag-center-row-main">
                <strong>#{tag.name}</strong>
                <small>素材 {tag.materialCount} · 语录 {tag.quoteCount} · 素材库 {tag.materialGroupCount} · 语录库 {tag.quoteGroupCount}</small>
              </div>
              <div className="tag-center-row-actions">
                <NativeButton className="native-icon-action" type="button" title="重命名" onClick={() => startAction(tag, 'rename')} disabled={disabled}>
                  <Pencil size={15} />
                </NativeButton>
                <NativeButton className="native-icon-action" type="button" title="合并" onClick={() => startAction(tag, 'merge')} disabled={disabled}>
                  <GitMerge size={15} />
                </NativeButton>
                <NativeButton className="native-icon-action" type="button" title="删除" onClick={() => startAction(tag, 'delete')} disabled={disabled}>
                  <Trash2 size={15} />
                </NativeButton>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <NativeEmptyState title="没有匹配的标签" description="调整搜索或来源筛选后再查看。" />
      )}
    </section>
  )
}
