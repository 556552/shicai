import { useEffect, useMemo, useRef, useState } from 'react'
import { CategoryOutline, DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeSelectField, NativeTextField } from '../ui/native'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { errorMessage, type MaterialCategory, type MaterialGroup } from './appSupport'
import { useMaterialBackend } from './backendHooks'
import { materialLibraryOutlineIndex, materialLibraryOutlineNodes } from './materialLibraryOutline'
import type { TemporaryMaterial } from './simpleGeneration'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import { createTemporaryMaterialSaveAttempt, saveTemporaryMaterialAttempt, type TemporaryMaterialSaveState } from './temporaryMaterialSave'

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
  const [saveMode, setSaveMode] = useState<'new' | 'existing'>(session ? 'existing' : 'new')
  const [newLibraryName, setNewLibraryName] = useState('')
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
      setError(''); setProcessed(0); setAutoDeduplicate(false); setSaveMode('new'); setNewLibraryName('')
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
  const outline = useMemo(() => materialLibraryOutlineIndex(allGroups, [], []), [allGroups])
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
  const canCreate = selectedKey === null || Boolean(selectedNode && (!selectedGroup || selectedGroup.contentMode === 'modules'))
  const canCreatePosition = canCreate && !selectedGroup
  const creationLabel = createKind === 'category' ? '目录' : '一级素材库'
  const categoryId = selectedGroup?.categoryId ?? (selectedKey?.startsWith('category:') ? Number(selectedKey.slice(9)) : null)
  const targetGroup = selectedNode && selectedGroup?.contentMode !== 'modules' ? selectedGroup : undefined
  const locked = busy || session !== null
  const canSave = items.length > 0 && (saveMode === 'new' ? canCreate && Boolean(newLibraryName.trim()) : Boolean(targetGroup))

  async function refreshLibrary() {
    // 保存回执已经确认落盘，刷新失败不能把成功写入当成失败再提交。
    try { await onLibrarySaved?.() } catch { /* 目录仍可由服务端变更通知刷新。 */ }
  }

  async function createDestination() {
    if (pending.current || locked || !canCreatePosition || !name.trim() || disabled) return
    const scope = offlineQueueScope()
    pending.current = true; setBusy(true); setError('')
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
      setSelectedKey(key); setName(''); setCreateKind('category')
      await refreshLibrary()
    } catch (cause) { if (scope === offlineQueueScope()) setError(errorMessage(cause)) }
    finally { pending.current = false; setBusy(false) }
  }

  async function save() {
    if (pending.current || disabled || (!session && !canSave)) return
    const scope = offlineQueueScope()
    const creatingLibrary = !session && saveMode === 'new'
    pending.current = true; setBusy(true); setError('')
    let current = session
    try {
      if (!current) {
        let group = targetGroup
        let targetPath = selectedNode?.path ?? selectedNode?.label ?? '未分类'
        if (saveMode === 'new') {
          const result = await backend.createGroup(newLibraryName.trim(), categoryId, '', { contentMode: 'direct', parentGroupId: selectedGroup?.id ?? null })
          if (scope !== offlineQueueScope()) return
          const id = result.groupId ?? result.data.activeGroupId
          group = result.data.groups.find((entry) => entry.id === id)
          if (!group) throw new Error('素材库已创建，请刷新目录后选择')
          // 先记住已创建的库，后续校验或写入失败时重试该库，不重复创建空库。
          setCreatedGroups((previous) => [...previous, group!])
          setBranches((previous) => new Map(previous).set(selectedKey ?? 'unclassified', true))
          setSelectedKey(`library:${group.id}`); setSaveMode('existing')
          targetPath = `${targetPath} › ${group.name}`
        }
        current = { attempt: createTemporaryMaterialSaveAttempt(items, group!.id, autoDeduplicate), targetPath }
        setSession(current)
      }
      const result = await saveTemporaryMaterialAttempt(current.attempt, backend, { onProgress: setProcessed })
      // 旧请求迟到时只清理自己的会话，不能覆盖新工作区已经开始的保存。
      setSession((latest) => latest === current ? null : latest); setProcessed(0)
      await refreshLibrary()
      // 写入已确认后刷新仍可能跨越工作区切换，旧结果不能关闭新工作区弹窗。
      if (current.attempt.scope === offlineQueueScope()) { setSaveMode('new'); setNewLibraryName(''); setSelectedKey(null); onComplete(result) }
    } catch (cause) {
      // 未发出写请求的准备错误可返回修改；响应不明时必须沿用原批次确认。
      if (!current || current.attempt.canReset) { setSession((latest) => latest === current ? null : latest); setProcessed(0) }
      if (scope === offlineQueueScope()) {
        setError(errorMessage(cause))
        if (creatingLibrary) await refreshLibrary()
      }
    } finally { pending.current = false; setBusy(false) }
  }

  if (!open) return null
  return <DialogPortal><NativeDialog className="generator-core-dialog simple-generation-edit-dialog" label="保存临时素材到素材库" title="保存临时素材到素材库" description={session ? `正在确认上次提交的 ${session.attempt.totalCount} 条素材，后续编辑或新添加的内容不包含在本次保存中。` : `将 ${items.length} 条素材永久保存，临时素材仍可继续使用。`} closeBehavior="navigate" data-dialog-busy={busy} onClose={onClose} footer={<>
    <NativeButton className="native-action-button" disabled={busy} onClick={onClose}>取消</NativeButton>
    <NativeButton className="native-action-button primary" busy={busy} disabled={disabled || (!session && !canSave)} onClick={() => void save()}>{session ? '重试保存' : saveMode === 'new' ? '创建并保存' : '永久保存'}</NativeButton>
  </>}>
    <div className="simple-generation-edit-form">
      <NativeSelectField label="保存方式" value={saveMode} disabled={locked || disabled} onChange={setSaveMode} options={[{ value: 'new', label: '新建素材库' }, { value: 'existing', label: '已有素材库' }]} />
      {saveMode === 'new' ? <label>新素材库名称<NativeTextField aria-label="新素材库名称" value={newLibraryName} maxLength={80} disabled={locked || disabled} onChange={(event) => setNewLibraryName(event.target.value)} /></label> : null}
      {saveMode === 'new' ? <NativeButton className="native-action-button" disabled={locked || disabled} aria-pressed={selectedKey === null} onClick={() => { setSelectedKey(null); setError(''); setCreateKind('category') }}>根目录</NativeButton> : null}
      <div className="temporary-material-save-tree" inert={locked}>
        <CategoryOutline treeOnly ariaLabel="保存位置" nodes={nodes} selectedKey={selectedKey} onSelect={(key) => {
          setSelectedKey(key); setError(''); setCreateKind('category')
          setBranches((current) => new Map(current).set(key, true))
        }} onToggle={(key) => setBranches((current) => new Map(current).set(key, !nodes.find((node) => node.key === key)?.expanded))} />
      </div>
      <p>{session ? `保存位置：${session.targetPath}` : selectedNode ? `保存位置：${selectedNode.path ?? selectedNode.label}` : selectedKey === null ? '保存位置：根目录' : '请选择目录、大素材库或小素材库。'}</p>
      {saveMode === 'new' ? <p>{canCreate ? '选择目录或一级素材库，点击“创建并保存”即可创建新素材库并写入临时素材。' : '此素材库直接存放素材，请选择目录或包含小素材库的一级素材库作为新库位置。'}</p> : null}
      {saveMode === 'new' && canCreatePosition ? <>
        <NativeSelectField label="新建类型" value={createKind} disabled={locked || disabled} onChange={setCreateKind} options={[
          { value: 'category', label: '目录' },
          { value: 'parent', label: '一级素材库（包含小素材库）' },
        ]} />
        <label>新{creationLabel}名称<NativeTextField aria-label={`新${creationLabel}名称`} value={name} maxLength={80} disabled={locked || disabled} onChange={(event) => setName(event.target.value)} /></label>
        <NativeButton className="native-action-button" disabled={locked || disabled || !name.trim()} onClick={() => void createDestination()}>保存创建</NativeButton>
      </> : null}
      <NativeCheckbox label="保存时自动去重" checked={autoDeduplicate} disabled={locked || disabled} onChange={(event) => setAutoDeduplicate(event.target.checked)} />
      {session ? <p role="status">已处理 {processed} / {session.attempt.totalCount} 条素材。重试将继续本次保存。</p> : null}
      {error ? <p className="simple-generation-error" role="alert">{error}</p> : null}
    </div>
  </NativeDialog></DialogPortal>
}