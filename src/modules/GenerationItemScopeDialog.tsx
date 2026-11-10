import { useEffect, useMemo, useRef, useState } from 'react'
import { BufferedSearchField, DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeMenu } from '../ui/native'
import { errorMessage, type MaterialCategory, type MaterialGroup, type MaterialItem, type PagedResult } from './appSupport'
import { useMaterialBackend } from './backendHooks'
import type { GenerationSourceScope } from './generationSource'
import { generationItemScopeBrowse, generationItemScopePageQuery } from './generationItemScopePage'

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
  const [preferredGroupId, setPreferredGroupId] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const { leaves, groupId, key: queryKey } = useMemo(
    () => generationItemScopeBrowse(scope, groups, categories, preferredGroupId, query),
    [scope, groups, categories, preferredGroupId, query],
  )
  const [mode, setMode] = useState<'all' | 'selected'>(scope.itemSelection?.mode ?? 'all')
  const [selected, setSelected] = useState(() => new Set(scope.itemSelection?.mode === 'selected' ? scope.itemSelection.itemIds : []))
  const [known, setKnown] = useState(new Map<number, MaterialItem>())
  const [pageState, setPageState] = useState<{ key: string; page: PagedResult<MaterialItem> } | null>(null)
  const [loadState, setLoadState] = useState({ key: queryKey, loading: groupId !== null })
  const [saving, setSaving] = useState(false)
  const [readErrorState, setReadErrorState] = useState<{ key: string; message: string; append: boolean } | null>(null)
  const [applyError, setApplyError] = useState('')
  const [selectedOnly, setSelectedOnly] = useState(false)
  const request = useRef<{ version: number; controller: AbortController | null }>({ version: 0, controller: null })
  const submitting = useRef(false)
  // 库或范围一变，旧分页立即退出渲染，不等待 effect 发出新请求。
  const page = pageState?.key === queryKey ? pageState.page : null
  const readError = readErrorState?.key === queryKey ? readErrorState : null
  const loading = groupId !== null && (loadState.key !== queryKey || loadState.loading)
  const groupLabel = (id: number) => {
    const group = groups.find((entry) => entry.id === id)
    const parent = groups.find((entry) => entry.id === group?.parentGroupId)
    return parent ? `${parent.name} / ${group?.name}` : group?.name ?? '素材库已失效'
  }

  async function load(append = false) {
    const previous = append ? page : null
    if (groupId === null || append && !previous?.hasMore) return
    request.current.controller?.abort()
    const controller = new AbortController()
    const version = ++request.current.version
    request.current.controller = controller
    setLoadState({ key: queryKey, loading: true })
    setReadErrorState(null)
    try {
      const result = await backend.loadMaterialPage(generationItemScopePageQuery(groupId, query, previous), { signal: controller.signal })
      if (version !== request.current.version || controller.signal.aborted) return
      setPageState({ key: queryKey, page: { ...result, items: previous ? [...previous.items, ...result.items] : result.items } })
      setKnown((current) => new Map([...current, ...result.items.map((item) => [item.id, item] as const)]))
    } catch (reason) {
      if (version === request.current.version && !controller.signal.aborted) setReadErrorState({ key: queryKey, message: errorMessage(reason), append })
    } finally {
      if (version === request.current.version) setLoadState({ key: queryKey, loading: false })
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
  }, [queryKey])

  const toggle = (id: number) => {
    setMode('selected')
    setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  async function apply() {
    if (submitting.current || mode === 'selected' && !selected.size) return
    submitting.current = true
    setSaving(true)
    setApplyError('')
    try {
      const result = await onApply({ ...scope, itemSelection: mode === 'all' ? { mode: 'all' } : { mode: 'selected', itemIds: [...selected] } })
      if (result === false) setApplyError('素材范围未保存，请重试')
      else onClose()
    } catch (reason) { setApplyError(errorMessage(reason)) }
    finally { submitting.current = false; setSaving(false) }
  }
  const candidate = (item: MaterialItem) => <span style={{ display: 'grid', minWidth: 0, gap: 'var(--apple-space-0-5)', overflowWrap: 'anywhere' }}>
    <strong>{item.title || item.value.replace(/\s+/g, ' ').slice(0, 100) || `素材 #${item.id}`}</strong>
    <small style={{ color: 'var(--apple-text-secondary)' }}>{groupLabel(item.groupId)}</small>
  </span>

  return <DialogPortal><NativeDialog className="generator-source-dialog generation-item-scope-dialog" overlayClassName="generator-source-backdrop" label="选择参与随机的素材" title="选择参与随机的素材" description="指定素材时，搜索、翻页和切换素材库都会保留已选项。" onClose={saving ? undefined : onClose} data-dialog-busy={saving} footer={(requestClose) => <>
    <span className="generator-source-summary"><small>生成范围</small><strong role="status">{mode === 'all' ? '当前范围全部可用素材参与' : `仅从已选 ${selected.size} 条素材生成`}</strong></span>
    <div className="generator-source-apply">
      <NativeButton disabled={saving} onClick={requestClose}>取消</NativeButton>
      <NativeButton variant="primary" busy={saving} disabled={mode === 'selected' && !selected.size} onClick={() => void apply()}>应用素材范围</NativeButton>
    </div>
  </>}>
    <div className="generator-source-content"><div className="generator-source-tools">
      <NativeButton className={mode === 'all' ? 'native-action-button primary' : 'native-action-button'} aria-pressed={mode === 'all'} onClick={() => setMode('all')}>全部可用素材</NativeButton>
      <NativeButton className={mode === 'selected' ? 'native-action-button primary' : 'native-action-button'} aria-pressed={mode === 'selected'} onClick={() => setMode('selected')}>仅指定素材</NativeButton>
    </div>
    {scope.kind === 'smartView' ? <small>指定素材须符合当前智能集合的规则。</small> : null}
    <div className="generator-source-tools">
      <label className="generator-source-search" style={{ flex: '1 1 12rem', minWidth: 0 }}>浏览素材库<NativeMenu aria-label="浏览候选素材库" value={groupId ?? ''} disabled={saving} onChange={(event) => { setPreferredGroupId(Number(event.target.value) || null); setSelectedOnly(false) }}>
        {leaves.map((group) => <option key={group.id} value={group.id}>{groupLabel(group.id)}</option>)}
      </NativeMenu></label>
      <label className="generator-source-search" style={{ flex: '1 1 12rem', minWidth: 0 }}>查找素材<BufferedSearchField value={query} onValueChange={setQuery} placeholder="搜索当前库全部素材" /></label>
    </div>
    <div className="generator-source-tools">
      <NativeButton aria-pressed={selectedOnly} onClick={() => setSelectedOnly((value) => !value)}>{selectedOnly ? '返回候选' : `查看已选 ${selected.size} 条`}</NativeButton>
      <NativeButton disabled={!page?.items.length || saving} onClick={() => { setMode('selected'); setSelected((current) => new Set([...current, ...(page?.items.map((item) => item.id) ?? [])])) }}>选中已加载项</NativeButton>
      <NativeButton disabled={!selected.size || saving} onClick={() => { setMode('selected'); setSelected(new Set()) }}>清空选择</NativeButton>
    </div>
    {readError ? <p role="alert">{readError.message}<NativeButton disabled={loading || saving} onClick={() => void load(readError.append)}>重试读取</NativeButton></p> : null}
    {applyError ? <p role="alert">{applyError}<NativeButton disabled={saving} onClick={() => void apply()}>重试保存</NativeButton></p> : null}
    <div className="generator-source-browser"><div className="generator-source-groups" role="group" aria-label={selectedOnly ? '已选素材' : '可选素材'} aria-busy={loading}>
      {selectedOnly ? [...selected].map((id) => <NativeCheckbox key={id} checked disabled={saving} onChange={() => toggle(id)} label={known.has(id) ? candidate(known.get(id)!) : `已选素材 #${id}`} />)
        : page?.items.map((item) => <NativeCheckbox key={item.id} checked={selected.has(item.id)} disabled={saving} onChange={() => toggle(item.id)} label={candidate(item)} />)}
      {!loading && !(selectedOnly ? selected.size : page?.items.length) ? <p className="generator-source-empty">{selectedOnly ? '还没有选中素材。' : query ? '没有匹配的素材，请调整搜索词。' : '当前素材库没有可用素材。'}</p> : null}
    </div></div>
    {loading ? <p role="status">正在读取候选素材…</p> : null}
    {!selectedOnly && page?.hasMore ? <NativeButton disabled={loading || saving} onClick={() => void load(true)}>继续加载候选（已载入 {page.items.length} / {page.total} 条）</NativeButton> : null}
    </div>
  </NativeDialog></DialogPortal>
}