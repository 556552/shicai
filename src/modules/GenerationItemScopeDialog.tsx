import { useEffect, useMemo, useRef, useState } from 'react'
import { BufferedSearchField, DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeMenu } from '../ui/native'
import { errorMessage, type MaterialCategory, type MaterialGroup, type MaterialItem, type PagedResult } from './appSupport'
import { useMaterialBackend } from './backendHooks'
import { generationSourceGroupIds, type GenerationSourceScope } from './generationSource'

type Props = {
  scope: GenerationSourceScope
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  onApply: (scope: GenerationSourceScope) => boolean | void | Promise<boolean | void>
  onClose: () => void
}

/** 候选查询独立于管理页分页；选择存入来源规则，搜索和翻页不清空跨页 ID。 */
export function GenerationItemScopeDialog({ scope, groups, categories, onApply, onClose }: Props) {
  const backend = useMaterialBackend()
  const sourceIds = useMemo(() => scope.kind === 'smartView'
    ? groups.filter((group) => group.contentMode !== 'modules').map((group) => group.id)
    : generationSourceGroupIds(scope, groups, categories, {}, new Set()), [scope, groups, categories])
  const leaves = groups.filter((group) => sourceIds.includes(group.id) && group.contentMode !== 'modules')
  const [groupId, setGroupId] = useState<number | null>(leaves[0]?.id ?? null)
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'all' | 'selected'>(scope.itemSelection?.mode ?? 'all')
  const [selected, setSelected] = useState(() => new Set(scope.itemSelection?.mode === 'selected' ? scope.itemSelection.itemIds : []))
  const [known, setKnown] = useState(new Map<number, MaterialItem>())
  const [page, setPage] = useState<PagedResult<MaterialItem> | null>(null)
  const [loading, setLoading] = useState(groupId !== null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [selectedOnly, setSelectedOnly] = useState(false)
  const request = useRef<{ version: number; controller: AbortController | null }>({ version: 0, controller: null })
  const submitting = useRef(false)
  const groupLabel = (id: number) => {
    const group = groups.find((entry) => entry.id === id)
    const parent = groups.find((entry) => entry.id === group?.parentGroupId)
    return parent ? `${parent.name} / ${group?.name}` : group?.name ?? '素材库已失效'
  }

  async function load(append = false) {
    if (groupId === null) return
    request.current.controller?.abort()
    const controller = new AbortController()
    const version = ++request.current.version
    request.current.controller = controller
    try {
      const result = await backend.loadMaterialPage({
        groupId, searchTerm: query, statusFilter: 'enabled', typeFilter: 'all', weightFilter: 'all',
        tagFilter: '', sortMode: 'created_desc', limit: 200,
        ...(append ? { offset: page?.items.length ?? 0, ...(page?.nextCursor ? { cursor: page.nextCursor } : {}) } : {}),
      }, { signal: controller.signal })
      if (version !== request.current.version || controller.signal.aborted) return
      setPage((current) => ({ ...result, items: append ? [...(current?.items ?? []), ...result.items] : result.items }))
      setKnown((current) => new Map([...current, ...result.items.map((item) => [item.id, item] as const)]))
    } catch (reason) {
      if (!controller.signal.aborted) setError(errorMessage(reason))
    } finally {
      if (version === request.current.version) setLoading(false)
    }
  }

  useEffect(() => {
    const currentRequest = request.current
    let cancelled = false
    // 合并同轮查询切换，StrictMode 的已清理 effect 不发送重复读取。
    queueMicrotask(() => { if (!cancelled) void load() })
    return () => { cancelled = true; currentRequest.controller?.abort(); currentRequest.version++ }
    // 查询仅由明确的库/搜索变更驱动，翻页沿用当前候选与选择。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, query])

  const toggle = (id: number) => {
    setMode('selected')
    setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  async function apply() {
    if (submitting.current || mode === 'selected' && !selected.size) return
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      const result = await onApply({ ...scope, itemSelection: mode === 'all' ? { mode: 'all' } : { mode: 'selected', itemIds: [...selected] } })
      if (result === false) setError('素材范围未保存，请重试')
      else onClose()
    } catch (reason) { setError(errorMessage(reason)) }
    finally { submitting.current = false; setSaving(false) }
  }
  const candidate = (item: MaterialItem) => <span><strong>{item.title || item.value.replace(/\s+/g, ' ').slice(0, 100) || `素材 #${item.id}`}</strong><small>{groupLabel(item.groupId)}</small></span>

  return <DialogPortal><NativeDialog className="generator-source-dialog generation-item-scope-dialog" overlayClassName="generator-source-backdrop" label="选择参与随机的素材" title="选择参与随机的素材" onClose={saving ? undefined : onClose} data-dialog-busy={saving} footer={<>
    <span role="status">{mode === 'all' ? '当前范围全部可用素材参与' : `仅从已选 ${selected.size} 条素材生成`}</span>
    <NativeButton disabled={saving} onClick={onClose}>取消</NativeButton>
    <NativeButton variant="primary" busy={saving} disabled={mode === 'selected' && !selected.size} onClick={() => void apply()}>应用素材范围</NativeButton>
  </>}>
    <div className="generator-source-content"><div className="generator-source-tools">
      <NativeButton className={mode === 'all' ? 'native-action-button primary' : 'native-action-button'} aria-pressed={mode === 'all'} onClick={() => setMode('all')}>全部可用素材</NativeButton>
      <NativeButton className={mode === 'selected' ? 'native-action-button primary' : 'native-action-button'} aria-pressed={mode === 'selected'} onClick={() => setMode('selected')}>仅指定素材</NativeButton>
    </div>
    <p>全部模式覆盖当前来源的完整素材池；指定模式保留跨页和跨库选择。</p>
    {scope.kind === 'smartView' ? <p>智能集合会在生成时继续校验，指定素材也需符合该集合规则。</p> : null}
    <div className="generator-source-tools">
      <label>浏览素材库<NativeMenu aria-label="浏览候选素材库" value={groupId ?? ''} disabled={saving} onChange={(event) => { setPage(null); setLoading(Boolean(event.target.value)); setError(''); setGroupId(Number(event.target.value) || null); setSelectedOnly(false) }}>
        {leaves.map((group) => <option key={group.id} value={group.id}>{groupLabel(group.id)}</option>)}
      </NativeMenu></label>
      <BufferedSearchField value={query} onValueChange={(value) => { setPage(null); setLoading(groupId !== null); setError(''); setQuery(value) }} placeholder="搜索当前库全部素材" />
      <NativeButton aria-pressed={selectedOnly} onClick={() => setSelectedOnly((value) => !value)}>{selectedOnly ? '返回候选' : `查看已选 ${selected.size} 条`}</NativeButton>
      <NativeButton disabled={!page?.items.length || saving} onClick={() => { setMode('selected'); setSelected((current) => new Set([...current, ...(page?.items.map((item) => item.id) ?? [])])) }}>选中已加载项</NativeButton>
      <NativeButton disabled={!selected.size || saving} onClick={() => { setMode('selected'); setSelected(new Set()) }}>清空选择</NativeButton>
    </div>
    {error ? <p role="alert">{error}<NativeButton disabled={loading || saving} onClick={() => { setLoading(true); setError(''); void load() }}>重试读取</NativeButton></p> : null}
    <div className="generator-source-browser"><div className="generator-source-groups" aria-label={selectedOnly ? '已选素材' : '可选素材'} aria-busy={loading}>
      {selectedOnly ? [...selected].map((id) => <NativeCheckbox key={id} checked disabled={saving} onChange={() => toggle(id)} label={known.has(id) ? candidate(known.get(id)!) : `已选素材 #${id}`} />)
        : page?.items.map((item) => <NativeCheckbox key={item.id} checked={selected.has(item.id)} disabled={saving} onChange={() => toggle(item.id)} label={candidate(item)} />)}
      {!loading && !(selectedOnly ? selected.size : page?.items.length) ? <p>没有可选素材，请调整范围或搜索。</p> : null}
    </div></div>
    {loading ? <p role="status">正在读取候选素材…</p> : null}
    {!selectedOnly && page?.hasMore ? <NativeButton disabled={loading || saving} onClick={() => { setLoading(true); setError(''); void load(true) }}>继续加载候选（已载入 {page.items.length} / {page.total} 条）</NativeButton> : null}
    </div>
  </NativeDialog></DialogPortal>
}