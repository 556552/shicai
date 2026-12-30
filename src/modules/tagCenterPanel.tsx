import { Check, Pencil, Plus, RefreshCw, Save, Sparkles, Tag, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TagStat } from './appSupport'
import type {
  AutoTagMatchMode,
  AutoTagRule,
  AutoTagRuleDraft,
  AutoTagSource,
  TagCenterEntry,
  TagCenterQuery,
  TagCenterResult,
  TagCenterSource,
} from './tagCenterTypes'
import {
  DraftNumberField,
  NativeButton,
  NativeEmptyState,
  NativeSearchField,
  NativeSelectField,
  NativeCheckbox, NativeTextField,
  type NativeSelectOption,
} from '../ui/native'
import { subscribeServerChanges } from '../serverEvents'

const tagSourceOptions: NativeSelectOption<TagCenterSource>[] = [
  { value: 'all', label: '全部来源' },
  { value: 'material', label: '素材' },
  { value: 'quote', label: '语录' },
  { value: 'mixed', label: '共同使用' },
  { value: 'unused', label: '未使用' },
]

const autoTagSourceOptions = [
  { value: 'all', label: '全部' },
  { value: 'material', label: '素材' },
  { value: 'quote', label: '语录' },
] satisfies NativeSelectOption<AutoTagSource>[]

const autoTagMatchModeOptions = [
  { value: 'contains', label: '包含' },
  { value: 'starts_with', label: '开头' },
  { value: 'ends_with', label: '结尾' },
  { value: 'equals', label: '等于' },
  { value: 'tagless', label: '无标签' },
] satisfies NativeSelectOption<AutoTagMatchMode>[]
const DEFAULT_TAG_COLOR = `#${['5f', '6b', 'ff'].join('')}`

const DEFAULT_RULE_DRAFT: AutoTagRuleDraft = {
  id: null,
  name: '',
  sourceType: 'all',
  matchMode: 'contains',
  pattern: '',
  targetTags: [],
  enabled: true,
  priority: 100,
}

type TagActionMode = 'rename' | 'merge' | 'delete' | 'meta'

export type TagCenterPanelProps = {
  busy: boolean
  initialTags: TagStat[]
  initialSearchTerm?: string
  onApplyAutoTagRules: () => Promise<boolean>
  onCleanupUnusedTags: () => Promise<boolean>
  onDeleteAutoTagRule: (id: number) => Promise<boolean>
  onDeleteTag: (name: string) => Promise<boolean>
  onListAutoTagRules: () => Promise<AutoTagRule[]>
  onLoadTagCenter: (query: TagCenterQuery) => Promise<TagCenterResult>
  onLoadTagSuggestions: (searchTerm: string) => Promise<TagCenterEntry[]>
  onMergeTags: (sourceName: string, targetName: string) => Promise<boolean>
  onRenameTag: (name: string, newName: string) => Promise<boolean>
  onSaveAutoTagRule: (rule: AutoTagRuleDraft) => Promise<boolean>
  onUpdateTagMeta: (name: string, color: string | null, groupName: string | null) => Promise<boolean>
  statusOk: boolean
}

function resultFromStats(tags: TagStat[]): TagCenterResult {
  const entries = tags.map((tag) => ({
    ...tag,
    color: tag.color ?? null,
    groupName: tag.groupName ?? null,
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
  if (source === 'unused') return tag.totalCount === 0
  return true
}

function splitTagText(value: string) {
  return [...new Set(value
    .split(/[\s,，;；]+/)
    .map((tag) => tag.trim().replace(/^#+/, '').toLowerCase())
    .filter(Boolean))]
}

function ruleLabel(rule: AutoTagRule) {
  const sourceLabel = autoTagSourceOptions.find((option) => option.value === rule.sourceType)?.label ?? rule.sourceType
  const modeLabel = autoTagMatchModeOptions.find((option) => option.value === rule.matchMode)?.label ?? rule.matchMode
  return `${sourceLabel} · ${modeLabel}${rule.pattern ? ` · ${rule.pattern}` : ''}`
}

export function TagCenterPanel({
  busy,
  initialTags,
  initialSearchTerm = '',
  onApplyAutoTagRules,
  onCleanupUnusedTags,
  onDeleteAutoTagRule,
  onDeleteTag,
  onListAutoTagRules,
  onLoadTagCenter,
  onLoadTagSuggestions,
  onMergeTags,
  onRenameTag,
  onSaveAutoTagRule,
  onUpdateTagMeta,
  statusOk,
}: TagCenterPanelProps) {
  // null 表示尚未读取；空 tags 是已确认的空结果，不能回退到删除前的初始快照。
  const [result, setResult] = useState<TagCenterResult | null>(null)
  const [searchState, setSearchState] = useState(() => ({
    initialSearchTerm,
    value: initialSearchTerm,
  }))
  const [source, setSource] = useState<TagCenterSource>('all')
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [activeTag, setActiveTag] = useState<TagCenterEntry | null>(null)
  const [actionMode, setActionMode] = useState<TagActionMode | null>(null)
  const [draftName, setDraftName] = useState('')
  const [colorDraft, setColorDraft] = useState('')
  const [groupDraft, setGroupDraft] = useState('')
  const [suggestions, setSuggestions] = useState<TagCenterEntry[]>([])
  const [rules, setRules] = useState<AutoTagRule[]>([])
  const [rulesLoading, setRulesLoading] = useState(false)
  const [ruleDraft, setRuleDraft] = useState<AutoTagRuleDraft>(DEFAULT_RULE_DRAFT)
  const [ruleTargetText, setRuleTargetText] = useState('')
  const editorRef = useRef<HTMLFormElement>(null)
  const initialResult = useMemo(() => resultFromStats(initialTags), [initialTags])
  const resolvedResult = result ?? initialResult
  const searchTerm = searchState.initialSearchTerm === initialSearchTerm ? searchState.value : initialSearchTerm
  const disabled = busy || loading || rulesLoading || !statusOk
  const normalizedSearch = searchTerm.trim().replace(/^#+/, '').toLowerCase()
  const displayedTags = useMemo(() => resolvedResult.tags.filter((tag) => {
    if (!tagMatchesSource(tag, source)) return false
    if (!normalizedSearch) return true
    return tag.name.includes(normalizedSearch)
  }), [normalizedSearch, resolvedResult.tags, source])
  const tagGroups = useMemo(() => {
    const groups = new Map<string, TagCenterEntry[]>()
    for (const tag of displayedTags) {
      const key = tag.groupName?.trim() || '未分组'
      groups.set(key, [...(groups.get(key) ?? []), tag])
    }
    return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right, 'zh-Hans-CN'))
  }, [displayedTags])
  const groupOptions = useMemo(() => {
    const groups = new Set(resolvedResult.tags.map((tag) => tag.groupName?.trim()).filter(Boolean) as string[])
    return [...groups].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
  }, [resolvedResult.tags])
  const suggestionOptions = suggestions.length ? suggestions : resolvedResult.tags
  function setSearchTerm(value: string) {
    setSearchState({ initialSearchTerm, value })
  }

  const refreshTags = useCallback(async () => {
    if (!statusOk) return
    setLoading(true)
    setErrorMessage('')
    try {
      const next = await onLoadTagCenter({ searchTerm, source, limit: 300 })
      setResult({ ...next, summary: next.summary ?? resultFromStats(next.tags).summary })
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '标签中心加载失败')
    } finally {
      setLoading(false)
    }
  }, [onLoadTagCenter, searchTerm, source, statusOk])

  const refreshRules = useCallback(async () => {
    if (!statusOk) return
    setRulesLoading(true)
    setErrorMessage('')
    try {
      setRules(await onListAutoTagRules())
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '自动打标签规则加载失败')
    } finally {
      setRulesLoading(false)
    }
  }, [onListAutoTagRules, statusOk])

  useEffect(() => {
    if (!statusOk) return
    const timer = window.setTimeout(() => {
      void refreshTags()
      void refreshRules()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [refreshRules, refreshTags, statusOk])

  useEffect(() => {
    if (!statusOk) return
    let refreshTimer = 0
    const unsubscribe = subscribeServerChanges(['tags'], () => {
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => {
        void refreshTags()
        void refreshRules()
      }, 100)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(refreshTimer)
    }
  }, [refreshRules, refreshTags, statusOk])

  async function refreshSuggestions(term: string) {
    if (!statusOk) return
    try {
      setSuggestions(await onLoadTagSuggestions(term.trim().replace(/^#+/, '')))
    } catch {
      setSuggestions([])
    }
  }

  useEffect(() => {
    if (!activeTag || !actionMode || actionMode === 'delete') return
    const frame = window.requestAnimationFrame(() => {
      const editor = editorRef.current
      if (!editor) return
      editor.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      editor.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [actionMode, activeTag])

  function startAction(tag: TagCenterEntry, mode: TagActionMode) {
    setActiveTag(tag)
    setActionMode(mode)
    setDraftName(mode === 'rename' ? tag.name : '')
    setColorDraft(tag.color ?? '')
    setGroupDraft(tag.groupName ?? '')
    setErrorMessage('')
    if (mode === 'merge') void refreshSuggestions('')
  }

  function cancelAction() {
    setActiveTag(null)
    setActionMode(null)
    setDraftName('')
    setColorDraft('')
    setGroupDraft('')
  }

  async function submitAction() {
    if (!activeTag || !actionMode) return
    let ok = false
    if (actionMode === 'rename') ok = await onRenameTag(activeTag.name, draftName)
    if (actionMode === 'merge') ok = await onMergeTags(activeTag.name, draftName)
    if (actionMode === 'delete') ok = await onDeleteTag(activeTag.name)
    if (actionMode === 'meta') ok = await onUpdateTagMeta(activeTag.name, colorDraft || null, groupDraft.trim() || null)
    if (!ok) return
    cancelAction()
    await refreshTags()
  }

  async function cleanupUnusedTags() {
    if (!(await onCleanupUnusedTags())) return
    await refreshTags()
  }

  function editRule(rule: AutoTagRule) {
    setRuleDraft({
      id: rule.id,
      name: rule.name,
      sourceType: rule.sourceType,
      matchMode: rule.matchMode,
      pattern: rule.pattern,
      targetTags: rule.targetTags,
      enabled: rule.enabled,
      priority: rule.priority,
    })
    setRuleTargetText(rule.targetTags.map((tag) => `#${tag}`).join(', '))
  }

  function resetRuleDraft() {
    setRuleDraft(DEFAULT_RULE_DRAFT)
    setRuleTargetText('')
  }

  async function submitRule() {
    const trimmedName = ruleDraft.name.trim()
    if (!trimmedName) {
      setErrorMessage('规则名称不能为空')
      return
    }
    const trimmedPattern = ruleDraft.matchMode === 'tagless' ? '' : ruleDraft.pattern.trim()
    if (ruleDraft.matchMode !== 'tagless' && !trimmedPattern) {
      setErrorMessage('匹配内容不能为空')
      return
    }
    const targetTags = splitTagText(ruleTargetText)
    if (!targetTags.length) {
      setErrorMessage('目标标签不能为空')
      return
    }
    const priority = Number.isFinite(ruleDraft.priority)
      ? Math.max(0, Math.min(10000, Math.trunc(ruleDraft.priority)))
      : 100
    const ok = await onSaveAutoTagRule({
      ...ruleDraft,
      name: trimmedName,
      pattern: trimmedPattern,
      priority,
      targetTags,
    })
    if (!ok) return
    resetRuleDraft()
    await refreshRules()
    await refreshTags()
  }

  async function deleteRule(id: number) {
    if (!(await onDeleteAutoTagRule(id))) return
    if (ruleDraft.id === id) resetRuleDraft()
    await refreshRules()
  }

  async function applyRules() {
    if (!(await onApplyAutoTagRules())) return
    await refreshRules()
    await refreshTags()
  }

  const totalUsage = resolvedResult.summary.materialCount + resolvedResult.summary.quoteCount

  return (
    <section className="system-settings-card tag-center-panel">
      <datalist id="tag-center-suggestions">
        {suggestionOptions.map((tag) => (
          <option value={tag.name} key={tag.name} />
        ))}
      </datalist>
      <datalist id="tag-center-groups">
        {groupOptions.map((group) => (
          <option value={group} key={group} />
        ))}
      </datalist>

      <div className="system-settings-card-head tag-center-head">
        <div>
          <span className="eyebrow">标签</span>
          <strong>全局标签管理</strong>
          <small>统计 {resolvedResult.total} 个标签 · 引用 {totalUsage} 次</small>
        </div>
        <div className="tag-center-head-actions">
          <NativeButton className="native-action-button" type="button" onClick={() => void cleanupUnusedTags()} disabled={disabled}>
            <span>清理未使用</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={() => void refreshTags()} disabled={disabled}>
            <span>{loading ? '读取中' : '刷新'}</span>
          </NativeButton>
        </div>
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
        <span><small>素材引用</small><strong>{resolvedResult.summary.materialCount}</strong></span>
        <span><small>语录引用</small><strong>{resolvedResult.summary.quoteCount}</strong></span>
        <span><small>当前显示</small><strong>{displayedTags.length}</strong></span>
        <span><small>共同标签</small><strong>{resolvedResult.tags.filter((tag) => tag.materialCount > 0 && tag.quoteCount > 0).length}</strong></span>
      </div>

      {errorMessage ? <div className="tag-center-error">{errorMessage}</div> : null}

      {activeTag && actionMode && actionMode !== 'delete' ? (
        <form className="tag-center-editor" ref={editorRef} onSubmit={(event) => {
          event.preventDefault()
          void submitAction()
        }}>
          <Tag size={16} />
          <strong>#{activeTag.name}</strong>
          {actionMode === 'meta' ? (
            <>
              <NativeTextField
                aria-label="标签颜色"
                type="color"
                value={colorDraft || DEFAULT_TAG_COLOR}
                onChange={(event) => setColorDraft(event.target.value)}
              />
              <NativeTextField
                aria-label="标签分组"
                list="tag-center-groups"
                onChange={(event) => setGroupDraft(event.target.value)}
                placeholder="标签分组"
                value={groupDraft}
              />
              <NativeButton className="native-action-button" type="button" onClick={() => setColorDraft('')} disabled={disabled}>
                <X size={15} />
                <span>清除颜色</span>
              </NativeButton>
            </>
          ) : (
            <NativeTextField
              aria-label={actionMode === 'rename' ? '新标签名' : '目标标签名'}
              list="tag-center-suggestions"
              onChange={(event) => {
                setDraftName(event.target.value)
                if (actionMode === 'merge') void refreshSuggestions(event.target.value)
              }}
              onFocus={() => void refreshSuggestions(draftName)}
              placeholder={actionMode === 'rename' ? '新标签名' : '合并到标签'}
              value={draftName}
            />
          )}
          <NativeButton className="native-action-button primary" variant="primary" type="submit" disabled={disabled}>
            <Check size={15} />
            <span>确认</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={cancelAction} disabled={disabled}>
            <X size={15} />
            <span>取消</span>
          </NativeButton>
        </form>
      ) : null}

      {displayedTags.length ? (
        <div className="tag-center-list">
          {tagGroups.map(([groupName, tags]) => (
            <section className="tag-center-group" key={groupName}>
              <div className="tag-center-group-title">
                <strong>{groupName}</strong>
                <small>{tags.length} 个</small>
              </div>
              {tags.map((tag) => {
                const confirmingDelete = actionMode === 'delete' && activeTag?.name === tag.name
                return (
                  <article className="tag-center-row" key={tag.name}>
                    <div className="tag-center-row-main">
                      <strong>
                        {tag.color ? <span className="tag-center-color" style={{ background: tag.color }} /> : null}
                        #{tag.name}
                      </strong>
                      <small className={confirmingDelete ? 'tag-center-delete-warning' : undefined}>{confirmingDelete
                        ? `删除后会从 ${tag.totalCount} 条引用中移除。`
                        : `素材 ${tag.materialCount} · 语录 ${tag.quoteCount} · 素材库 ${tag.materialGroupCount} · 语录库 ${tag.quoteGroupCount}`}</small>
                    </div>
                    {confirmingDelete ? (
                      // 中文注释：确认留在原标签行，取消或请求失败时保留列表位置和当前上下文。
                      <form className="tag-center-row-actions tag-center-row-confirm" aria-label={`删除标签：${tag.name}`} onSubmit={(event) => {
                        event.preventDefault()
                        void submitAction()
                      }}>
                        <NativeButton className="native-action-button compact" type="button" onClick={cancelAction} disabled={disabled}>取消</NativeButton>
                        <NativeButton className="native-action-button compact danger-text" type="submit" disabled={disabled}>确认删除</NativeButton>
                      </form>
                    ) : (
                      <div className="tag-center-row-actions">
                        <NativeButton className="native-action-button compact" type="button" title="颜色与分组" onClick={() => startAction(tag, 'meta')} disabled={disabled}>颜色</NativeButton>
                        <NativeButton className="native-action-button compact" type="button" title="重命名" onClick={() => startAction(tag, 'rename')} disabled={disabled}>改名</NativeButton>
                        <NativeButton className="native-action-button compact" type="button" title="合并" onClick={() => startAction(tag, 'merge')} disabled={disabled}>合并</NativeButton>
                        <NativeButton className="native-action-button compact danger-text" type="button" title="删除" onClick={() => startAction(tag, 'delete')} disabled={disabled}>删除</NativeButton>
                      </div>
                    )}
                  </article>
                )
              })}
            </section>
          ))}
        </div>
      ) : (
        <NativeEmptyState title="没有匹配的标签" description="调整搜索或来源筛选后再查看。" />
      )}

      <div className="tag-center-rules">
        <div className="tag-center-rules-head">
          <div>
            <span className="eyebrow">规则</span>
            <strong>自动打标签</strong>
          </div>
          <div className="tag-center-head-actions">
            <NativeButton className="native-action-button" type="button" onClick={() => void applyRules()} disabled={disabled}>
              <Sparkles size={16} />
              <span>应用规则</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={() => void refreshRules()} disabled={disabled}>
              <RefreshCw size={16} />
              <span>刷新规则</span>
            </NativeButton>
          </div>
        </div>

        <form className="tag-center-rule-form" onSubmit={(event) => {
          event.preventDefault()
          void submitRule()
        }}>
          <NativeTextField
            aria-label="规则名称"
            onChange={(event) => setRuleDraft((current) => ({ ...current, name: event.target.value }))}
            placeholder="规则名称"
            value={ruleDraft.name}
          />
          <NativeSelectField<AutoTagSource>
            label="范围"
            onChange={(value) => setRuleDraft((current) => ({ ...current, sourceType: value }))}
            options={autoTagSourceOptions}
            value={ruleDraft.sourceType}
          />
          <NativeSelectField<AutoTagMatchMode>
            label="匹配"
            onChange={(value) => setRuleDraft((current) => ({ ...current, matchMode: value, pattern: value === 'tagless' ? '' : current.pattern }))}
            options={autoTagMatchModeOptions}
            value={ruleDraft.matchMode}
          />
          <NativeTextField
            aria-label="匹配内容"
            disabled={ruleDraft.matchMode === 'tagless'}
            onChange={(event) => setRuleDraft((current) => ({ ...current, pattern: event.target.value }))}
            placeholder="匹配内容"
            value={ruleDraft.pattern}
          />
          <NativeTextField
            aria-label="目标标签"
            list="tag-center-suggestions"
            onChange={(event) => {
              setRuleTargetText(event.target.value)
              void refreshSuggestions(event.target.value)
            }}
            onFocus={() => void refreshSuggestions(ruleTargetText)}
            placeholder="目标标签"
            value={ruleTargetText}
          />
          <DraftNumberField
            aria-label="优先级"
            leadingIcon={<small>优先级</small>}
            integer
            min={0}
            max={10000}
            fallbackValue={100}
            onValueChange={(priority) => setRuleDraft((current) => ({ ...current, priority }))}
            value={ruleDraft.priority}
          />
          <NativeCheckbox
            rootClassName="tag-center-rule-toggle"
            label="启用"
              checked={ruleDraft.enabled}
              onChange={(event) => setRuleDraft((current) => ({ ...current, enabled: event.target.checked }))}
          />
          <NativeButton className="native-action-button primary" type="submit" disabled={disabled}>
            {ruleDraft.id ? <Save size={15} /> : <Plus size={15} />}
            <span>{ruleDraft.id ? '保存' : '新增'}</span>
          </NativeButton>
          {ruleDraft.id ? (
            <NativeButton className="native-action-button" type="button" onClick={resetRuleDraft} disabled={disabled}>
              <X size={15} />
              <span>取消</span>
            </NativeButton>
          ) : null}
        </form>

        {rules.length ? (
          <div className="tag-center-rule-list">
            {rules.map((rule) => (
              <article className="tag-center-rule-row" key={rule.id}>
                <div>
                  <strong>{rule.name}</strong>
                  <small>{ruleLabel(rule)} · {rule.targetTags.map((tag) => `#${tag}`).join(' ')}</small>
                </div>
                <span className={rule.enabled ? 'tag-center-rule-status active' : 'tag-center-rule-status'}>
                  {rule.enabled ? '启用' : '停用'}
                </span>
                <div className="tag-center-row-actions">
                  <NativeButton className="native-icon-action" type="button" title="编辑规则" onClick={() => editRule(rule)} disabled={disabled}>
                    <Pencil size={15} />
                  </NativeButton>
                  <NativeButton className="native-icon-action" type="button" title="删除规则" onClick={() => void deleteRule(rule.id)} disabled={disabled}>
                    <Trash2 size={15} />
                  </NativeButton>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <NativeEmptyState title="没有自动规则" description="新增规则后可一键应用到素材和语录。" />
        )}
      </div>
    </section>
  )
}
