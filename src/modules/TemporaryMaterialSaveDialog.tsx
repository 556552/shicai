import { useEffect, useMemo, useRef, useState } from 'react'
import { CategoryOutline, DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeSelectField, NativeTextField } from '../ui/native'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { errorMessage, type MaterialCategory, type MaterialGroup } from './appSupport'
import { useMaterialBackend } from './backendHooks'
import { materialLibraryOutlineIndex, materialLibraryOutlineNodes } from './materialLibraryOutline'
import type { TemporaryMaterial } from './simpleGeneration'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import { createTemporaryMaterialSaveAttempt, saveTemporaryMaterialAttempt, validateTemporaryMaterialSaveItems, type TemporaryMaterialSaveState } from './temporaryMaterialSave'

type TemporaryMaterialSaveDialogProps = {
  open: boolean
  saveState: TemporaryMaterialSaveState
  items: TemporaryMaterial[]
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  disabled: boolean
  onClose: () => void
  onComplete: (result: { savedCount: number; skippedCount: number }) => void
  onLibrarySaved?: () => void | Promise<unknown>
}

/** 沿用素材库的分类/父子库树；关闭后保留未确认批次，重开仍可安全重试。 */
export function TemporaryMaterialSaveDialog({ open, saveState, items, groups, categories, disabled, onClose, onComplete, onLibrarySaved }: TemporaryMaterialSaveDialogProps) {
  const backend = useMaterialBackend()
  const { session, onChange: setSession } = saveState
  const [selectedKey, setSelectedKey] = useState<string | null>(() => session ? `library:${session.attempt.groupId}` : null)
  const [branches, setBranches] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const [createdGroups, setCreatedGroups] = useState<MaterialGroup[]>([])
  const [createdCategories, setCreatedCategories] = useState<MaterialCategory[]>([])
  const [createOpen, setCreateOpen] = useState(false)
  const [creationError, setCreationError] = useState('')
  const [newLibraryName, setNewLibraryName] = useState(() => session?.targetName ?? groups.find((group) => group.id === session?.attempt.groupId)?.name ?? '')
  const [createKind, setCreateKind] = useState<'category' | 'parent'>('category')
  const [name, setName] = useState('')
  const [autoDeduplicate, setAutoDeduplicate] = useState(session?.attempt.autoDeduplicate ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [processed, setProcessed] = useState(session?.attempt.processedCount ?? 0)
  const pending = useRef(false)
  useEffect(() => {
    const resetTarget = () => {
      // 不同数据集可能复用同一个库 ID；切换后必须重新明确选择保存位置。
      setSelectedKey(null); setCreatedGroups([]); setCreatedCategories([]); setBranches(new Map()); setName(''); setCreateKind('category')
      setError(''); setProcessed(0); setAutoDeduplicate(false); setCreateOpen(false); setCreationError(''); setNewLibraryName('')
    }
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, resetTarget)
    return () => window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, resetTarget)
  }, [])
  const allGroups = useMemo(() => {
    const known = new Set(groups.map((group) => group.id))
    return [...groups, ...createdGroups.filter((group) => !known.has(group.id))]
  }, [groups, createdGroups])
  // 服务端目录接管新库后移除本地占位，后续删除或归档不会被旧回执补回。
  const confirmedGroupIds = useMemo(() => new Set(groups.map((group) => group.id)), [groups])
  if (createdGroups.some((group) => confirmedGroupIds.has(group.id))) setCreatedGroups(createdGroups.filter((group) => !confirmedGroupIds.has(group.id)))
  const allCategories = useMemo(() => {
    const known = new Set(categories.map((category) => category.id))
    return [...categories, ...createdCategories.filter((category) => !known.has(category.id))]
  }, [categories, createdCategories])
  // 目录与新库同样保留创建回执，刷新暂不可用时仍能继续创建下一级。
  const confirmedCategoryIds = useMemo(() => new Set(categories.map((category) => category.id)), [categories])
  if (createdCategories.some((category) => confirmedCategoryIds.has(category.id))) setCreatedCategories(createdCategories.filter((category) => !confirmedCategoryIds.has(category.id)))
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(allCategories), [allCategories])
  const outline = useMemo(() => materialLibraryOutlineIndex(allGroups.filter((group) => group.contentMode === 'modules'), [], []), [allGroups])
  const nodes = useMemo(() => materialLibraryOutlineNodes([{
    key: 'unclassified', parentKey: null, depth: 0, label: '未分类', path: '未分类',
    hasChildren: false, expanded: branches.get('unclassified') ?? true,
  }, ...categoryIndex.visibleRows(new Set(allCategories.map((category) => category.id))).map(({ category, depth, hasChildren }) => ({
    key: `category:${category.id}`, parentKey: depth ? `category:${category.parentId}` : null,
    depth, label: category.name, path: categoryIndex.path(category.id), hasChildren,
    expanded: branches.get(`category:${category.id}`) ?? true,
  }))], outline.children, (key) => branches.get(key) ?? false), [allCategories, categoryIndex, outline, branches])
  const selectedNode = nodes.find((node) => node.key === selectedKey)
  const selectedGroup = selectedKey?.startsWith('library:') ? outline.groupById.get(Number(selectedKey.slice(8))) : undefined
  const creationLabel = createKind === 'category' ? '目录' : '一级素材库'
  const categoryId = selectedGroup?.categoryId ?? (selectedKey?.startsWith('category:') ? Number(selectedKey.slice(9)) : null)
  const locked = busy || session !== null
  const canSave = items.length > 0 && Boolean(selectedNode && newLibraryName.trim())

  async function refreshLibrary() {
    // 保存回执已经确认落盘，刷新失败不能把成功写入当成失败再提交。
    try { await onLibrarySaved?.() } catch { /* 目录仍可由服务端变更通知刷新。 */ }
  }

  async function createDestination() {
    if (pending.current || locked || !createOpen || !name.trim() || disabled) return
    const scope = offlineQueueScope()
    pending.current = true; setBusy(true); setCreationError('')
    try {
      let key: string
      if (createKind === 'category') {
        const result = await backend.createMaterialCategory(name.trim(), categoryId)
        if (scope !== offlineQueueScope()) return
        const id = result.createdCategoryId ?? result.data.categories?.find((category) => category.name === name.trim() && category.parentId === categoryId)?.id
        const created = result.data.categories?.find((category) => category.id === id)
        if (!created) throw new Error('目录已创建，请刷新目录后选择')
        setCreatedCategories((current) => [...current, created])
        key = `category:${created.id}`
      } else {
        // 一级库作为容器，只有 direct 素材库接收素材；沿用服务端的父子关系规则。
        const result = await backend.createGroup(name.trim(), categoryId, '', { contentMode: 'modules', parentGroupId: null })
        if (scope !== offlineQueueScope()) return
        const id = result.groupId ?? result.data.activeGroupId
        const created = result.data.groups.find((group) => group.id === id)
        if (!created) throw new Error('素材库已创建，请刷新目录后选择')
        setCreatedGroups((current) => [...current, created])
        key = `library:${created.id}`
      }
      setBranches((current) => new Map(current).set(selectedKey ?? 'unclassified', true).set(key, true))
      // 创建位置只更新目录；最终归属必须由用户再次点击树明确选择。
      setSelectedKey(null); setName(''); setCreateOpen(false)
      await refreshLibrary()
    } catch (cause) { if (scope === offlineQueueScope()) setCreationError(errorMessage(cause)) }
    finally { pending.current = false; setBusy(false) }
  }

  async function save() {
    if (pending.current || disabled || (!session && !canSave)) return
    const scope = offlineQueueScope()
    const creatingLibrary = !session
    pending.current = true; setBusy(true); setError('')
    let current = session
    try {
      if (current && current.attempt.scope !== scope) throw new Error('工作区已更换，请在原工作区确认保存结果')
      if (!current) {
        validateTemporaryMaterialSaveItems(items)
        const result = await backend.createGroup(newLibraryName.trim(), categoryId, '', { contentMode: 'direct', parentGroupId: selectedGroup?.id ?? null })
        if (scope !== offlineQueueScope()) return
        const id = result.groupId ?? result.data.activeGroupId
        const group = result.data.groups.find((entry) => entry.id === id)
        if (!group) throw new Error('素材库已创建，请刷新目录后选择')
        setCreatedGroups((previous) => [...previous, group])
        current = { attempt: createTemporaryMaterialSaveAttempt(items, group.id, autoDeduplicate), targetPath: `${selectedNode!.path ?? selectedNode!.label} › ${group.name}`, targetName: group.name }
        setSession(current)
      } else if (current.attempt.canReset) {
        // 明确尚未写入时允许修正素材，但共享会话始终保留已建库，关闭重开也不会重复建库。
        current = { ...current, attempt: createTemporaryMaterialSaveAttempt(items, current.attempt.groupId, autoDeduplicate) }
        setSession(current)
      }
      const result = await saveTemporaryMaterialAttempt(current.attempt, backend, { onProgress: setProcessed })
      // 旧请求迟到时只清理自己的会话，不能覆盖新工作区已经开始的保存。
      setSession((latest) => latest === current ? null : latest); setProcessed(0)
      await refreshLibrary()
      // 写入已确认后刷新仍可能跨越工作区切换，旧结果不能关闭新工作区弹窗。
      if (current.attempt.scope === offlineQueueScope()) { setNewLibraryName(''); setSelectedKey(null); onComplete(result) }
    } catch (cause) {
      if (scope === offlineQueueScope()) {
        setError(errorMessage(cause))
        if (creatingLibrary) await refreshLibrary()
      }
    } finally { pending.current = false; setBusy(false) }
  }

  if (!open) return null
  return <DialogPortal><NativeDialog className="generator-core-dialog simple-generation-edit-dialog" label="保存临时素材到素材库" title="保存临时素材到素材库" inert={createOpen || undefined} description={session?.attempt.canReset ? '素材库已创建，请检查临时素材后重试保存。' : session ? `正在确认上次提交的 ${session.attempt.totalCount} 条素材，后续编辑或新添加的内容不包含在本次保存中。` : `将 ${items.length} 条素材永久保存，临时素材仍可继续使用。`} closeBehavior="navigate" data-dialog-busy={busy} onClose={onClose} footer={<>
    <NativeButton className="native-action-button" disabled={busy} onClick={onClose}>取消</NativeButton>
    <NativeButton className="native-action-button primary" busy={busy} disabled={disabled || (!session && !canSave)} onClick={() => void save()}>{session ? '重试保存' : '保存'}</NativeButton>
  </>}>
    <div className="simple-generation-edit-form">
      <label>新素材库名称<NativeTextField aria-label="新素材库名称" value={newLibraryName} maxLength={80} disabled={locked || disabled} onChange={(event) => setNewLibraryName(event.target.value)} /></label>
      <div className="simple-generation-list-heading"><strong>目录</strong><NativeButton className="native-action-button" aria-label="新建" disabled={locked || disabled} onClick={() => { setCreateOpen(true); setCreateKind('category'); setName(''); setCreationError('') }}>＋新建</NativeButton></div>
      <div className="temporary-material-save-tree" inert={locked}>
        <CategoryOutline treeOnly ariaLabel="保存位置" nodes={nodes} selectedKey={selectedKey} onSelect={(key) => {
          setSelectedKey(key); setError('')
          setBranches((current) => new Map(current).set(key, true))
        }} onToggle={(key) => setBranches((current) => new Map(current).set(key, !nodes.find((node) => node.key === key)?.expanded))} />
      </div>
      <NativeCheckbox label="保存时自动去重" checked={autoDeduplicate} disabled={locked || disabled} onChange={(event) => setAutoDeduplicate(event.target.checked)} />
      {session ? <p role="status">{session.attempt.canReset ? `重试将保存当前临时素材到：${session.targetPath}` : `已处理 ${processed} / ${session.attempt.totalCount} 条素材。重试将继续本次保存。`}</p> : null}
      {error ? <p className="simple-generation-error" role="alert">{error}</p> : null}
    </div>
  </NativeDialog>
    {createOpen ? <NativeDialog className="generator-core-dialog simple-generation-edit-dialog" label="新建保存位置" title="新建保存位置" description={`所属目录：${categoryIndex.path(categoryId)}`} closeBehavior="navigate" data-dialog-busy={busy} onClose={() => setCreateOpen(false)} footer={<>
      <NativeButton className="native-action-button" disabled={busy} onClick={() => setCreateOpen(false)}>取消</NativeButton>
      <NativeButton className="native-action-button primary" busy={busy} disabled={disabled || !name.trim()} onClick={() => void createDestination()}>创建</NativeButton>
    </>}>
      <div className="simple-generation-edit-form">
        <NativeSelectField label="新建类型" value={createKind} disabled={busy || disabled} onChange={setCreateKind} options={[{ value: 'category', label: '目录' }, { value: 'parent', label: '一级素材库' }]} />
        <label>新{creationLabel}名称<NativeTextField aria-label={`新${creationLabel}名称`} value={name} maxLength={80} disabled={busy || disabled} onChange={(event) => setName(event.target.value)} /></label>
        {creationError ? <p className="simple-generation-error" role="alert">{creationError}</p> : null}
      </div>
    </NativeDialog> : null}
  </DialogPortal>
}