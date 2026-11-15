import { canContainMaterialGroups } from '../../shared/materialHierarchy.mjs'
import { MaterialLibraryModeDialog } from './MaterialLibraryModeDialog'
import { newMaterialLibraryMode, type MaterialLibraryModeChange } from './materialLibraryModes'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CategoryOutline, DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeTextField } from '../ui/native'
import { NativeRadio } from '../ui/NativeRadio'
import { expandCategoryOutlinePath } from '../ui/categoryOutlineModel'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { errorMessage, randomId, type MaterialCategory, type MaterialGroup } from './appSupport'
import { useMaterialBackend } from './backendHooks'
import { materialLibraryOutlineIndex, materialLibraryOutlineNodes } from './materialLibraryOutline'
import { reconcileTemporaryMaterialModeReceipts, type TemporaryMaterialModeReceipt } from './temporaryMaterialModeReceipts'
import { reconcileTemporaryMaterialCreationReceipts, type TemporaryMaterialCreationReceipt } from './temporaryMaterialCreationReceipts'
import type { TemporaryMaterial } from './simpleGeneration'
import { MaterialCategoryIcon, MaterialLibraryIcon } from './materialOutlineIcons'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import { createTemporaryMaterialSaveAttempt, saveTemporaryMaterialAttempt, temporaryMaterialRequestRejected, validateTemporaryMaterialSaveItems, type TemporaryMaterialSaveState } from './temporaryMaterialSave'

type TemporaryMaterialSaveDialogProps = {
  open: boolean
  saveState: TemporaryMaterialSaveState
  items: TemporaryMaterial[]
  groups: MaterialGroup[]
  /** 服务端原始目录快照；显示排序变化不代表刷新。 */
  catalogGroups?: MaterialGroup[]
  categories: MaterialCategory[]
  disabled: boolean
  onClose: () => void
  onComplete: (result: { savedCount: number; skippedCount: number }) => void
  onLibrarySaved?: () => void | Promise<unknown>
}

const POSITION_CREATION_TYPES = [
  { value: 'category', label: '目录', description: '整理目录与素材库', icon: MaterialCategoryIcon },
  { value: 'parent', label: '素材库', description: '可继续创建任意层级的子素材库', icon: MaterialLibraryIcon },
] as const

/** 沿用素材库的分类/父子库树；关闭后保留未确认批次，重开仍可安全重试。 */
export function TemporaryMaterialSaveDialog({ open, saveState, items, groups, catalogGroups = groups, categories, disabled, onClose, onComplete, onLibrarySaved }: TemporaryMaterialSaveDialogProps) {
  const backend = useMaterialBackend()
  const creationTypeId = useId()
  const { session, onChange: setSession, positionCreation, onPositionCreationChange: setPositionCreation } = saveState
  const [selectedKey, setSelectedKey] = useState<string | null>(() => session?.attempt ? `library:${session.attempt.groupId}` : null)
  const [revealKey, setRevealKey] = useState<string | null>(null)
  const [branches, setBranches] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const [createdGroups, setCreatedGroups] = useState<readonly TemporaryMaterialCreationReceipt<MaterialGroup>[]>([])
  const [createdCategories, setCreatedCategories] = useState<readonly TemporaryMaterialCreationReceipt<MaterialCategory>[]>([])
  const [createOpen, setCreateOpen] = useState(false)
  const [modeGroup, setModeGroup] = useState<MaterialGroup | null>(null)
  const [modeReceipts, setModeReceipts] = useState<ReadonlyMap<number, TemporaryMaterialModeReceipt>>(new Map())
  const [creationError, setCreationError] = useState('')
  const [newLibraryName, setNewLibraryName] = useState(() => session?.targetName ?? positionCreation?.targetName ?? groups.find((group) => group.id === session?.attempt?.groupId)?.name ?? '')
  const [createKind, setCreateKind] = useState<'category' | 'parent'>('category')
  const [name, setName] = useState('')
  const [autoDeduplicate, setAutoDeduplicate] = useState(session?.attempt?.autoDeduplicate ?? session?.creation?.autoDeduplicate ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [processed, setProcessed] = useState(session?.attempt?.processedCount ?? 0)
  const pending = useRef(false)
  // 显示顺序变化不是服务端刷新，回执以原始目录快照作为接管依据。
  const currentGroups = useRef(catalogGroups)
  const currentCategories = useRef(categories)
  useLayoutEffect(() => { currentGroups.current = catalogGroups; currentCategories.current = categories }, [catalogGroups, categories])
  useEffect(() => {
    const resetTarget = () => {
      // 不同数据集可能复用同一个库 ID；切换后必须重新明确选择保存位置。
      setSelectedKey(null); setRevealKey(null); setModeGroup(null); setModeReceipts(new Map()); setCreatedGroups([]); setCreatedCategories([]); setBranches(new Map()); setName(''); setCreateKind('category')
      setError(''); setProcessed(0); setAutoDeduplicate(false); setCreateOpen(false); setCreationError(''); setPositionCreation(null); setNewLibraryName('')
    }
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, resetTarget)
    return () => window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, resetTarget)
  }, [setPositionCreation])
  const resolvedModes = useMemo(() => reconcileTemporaryMaterialModeReceipts(groups, modeReceipts, catalogGroups), [groups, modeReceipts, catalogGroups])
  if (resolvedModes.receipts !== modeReceipts) setModeReceipts(resolvedModes.receipts)
  const resolvedCreations = useMemo(() => reconcileTemporaryMaterialCreationReceipts(groups, createdGroups, catalogGroups), [groups, createdGroups, catalogGroups])
  if (resolvedCreations.receipts !== createdGroups) setCreatedGroups(resolvedCreations.receipts)
  const allGroups = useMemo(() => [...resolvedModes.groups, ...resolvedCreations.receipts.map(({ record }) => record)], [resolvedModes.groups, resolvedCreations.receipts])
  const resolvedCategories = useMemo(() => reconcileTemporaryMaterialCreationReceipts(categories, createdCategories), [categories, createdCategories])
  if (resolvedCategories.receipts !== createdCategories) setCreatedCategories(resolvedCategories.receipts)
  const allCategories = resolvedCategories.records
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
  const creationLabel = createKind === 'category' ? '目录' : '素材库'
  const categoryId = (selectedGroup ? outline.hierarchy.categoryIdOf(selectedGroup.id) : null) ?? (selectedKey?.startsWith('category:') ? Number(selectedKey.slice(9)) : null)
  const needsChildren = Boolean(selectedGroup && !canContainMaterialGroups(selectedGroup))
  const positionAvailable = selectedKey === null || Boolean(selectedNode)
  const positionLocked = busy || disabled || Boolean(positionCreation && !positionCreation.canReset)
  const canReselect = session?.attempt ? session.attempt.canReset && session.attempt.completedBatches === 0 : session?.creation?.canReset
  const locked = busy || session !== null
  const canSave = items.length > 0 && Boolean(selectedNode && !needsChildren && newLibraryName.trim())

  async function refreshLibrary() {
    // 保存回执已经确认落盘，刷新失败不能把成功写入当成失败再提交。
    try { await onLibrarySaved?.() } catch { /* 目录仍可由服务端变更通知刷新。 */ }
  }

  const changeMode: MaterialLibraryModeChange = async (id, mode, expectedMode, requestId) => {
    const scope = offlineQueueScope()
    const result = await backend.setGroupContentMode(id, mode, requestId, expectedMode)
    if (scope !== offlineQueueScope()) return false
    const group = result.data.groups.find((entry) => entry.id === id)
    if (!group) throw new Error('素材库已不可用，请重新选择位置')
    const sourceGroups = currentGroups.current
    setModeReceipts((current) => new Map(current).set(id, { group, sourceGroups }))
    setCreatedGroups((current) => current.map((entry) => entry.record.id === id ? { ...entry, record: group } : entry))
    await refreshLibrary()
    return true
  }

  function closeCreation() {
    setCreateOpen(false)
    if (positionCreation?.canReset) setPositionCreation(null)
  }

  async function createDestination() {
    if (pending.current || locked || !createOpen || !name.trim() || disabled || (!positionCreation && (!positionAvailable || needsChildren || createKind === 'category' && Boolean(selectedGroup)))) return
    const scope = offlineQueueScope()
    let request = positionCreation ?? { requestId: randomId(), scope, kind: createKind, name: name.trim(), categoryId, parentGroupId: selectedGroup?.id ?? null, contentMode: newMaterialLibraryMode('children'),
      path: selectedNode?.path ?? categoryIndex.path(categoryId), targetName: newLibraryName, hasRequested: false, canReset: false }
    if (request.scope !== scope) return
    const firstRequest = !request.hasRequested || request.canReset
    request = { ...request, hasRequested: true, canReset: false }
    setPositionCreation(request)
    pending.current = true; setBusy(true); setCreationError('')
    let confirmed = false
    try {
      let key: string
      if (request.kind === 'category') {
        const result = await backend.createMaterialCategory(request.name, request.categoryId, request.requestId)
        if (scope !== offlineQueueScope()) return
        if (!Number.isSafeInteger(result.createdCategoryId) || (result.createdCategoryId ?? 0) <= 0) throw new Error('创建回执不完整，请重试确认')
        confirmed = true
        const created = result.data.categories?.find((category) => category.id === result.createdCategoryId)
        if (!created) throw new Error('已创建的目录已失效，请取消后重新选择位置')
        const sourceRecords = currentCategories.current
        setCreatedCategories((current) => [...current, { record: created, sourceRecords }])
        key = `category:${created.id}`
      } else {
        const result = await backend.createGroup(request.name, request.categoryId, '', { contentMode: request.contentMode, parentGroupId: request.parentGroupId, requestId: request.requestId })
        if (scope !== offlineQueueScope()) return
        if (!Number.isSafeInteger(result.groupId) || (result.groupId ?? 0) <= 0) throw new Error('创建回执不完整，请重试确认')
        confirmed = true
        const created = result.data.groups.find((group) => group.id === result.groupId)
        if (!created) throw new Error('已创建的素材库已失效，请取消后重新选择位置')
        const sourceRecords = currentGroups.current
        setCreatedGroups((current) => [...current, { record: created, sourceRecords }])
        key = `library:${created.id}`
      }
      setBranches((current) => {
        const parentKey = request.parentGroupId !== null ? `library:${request.parentGroupId}` : request.categoryId !== null ? `category:${request.categoryId}` : 'unclassified'
        return expandCategoryOutlinePath(nodes, current, parentKey).set(key, true)
      })
      // 创建位置只更新目录；最终归属必须由用户再次点击树明确选择。
      setSelectedKey(null); setRevealKey(key); setName(''); setCreateOpen(false); setPositionCreation(null)
      await refreshLibrary()
    } catch (cause) {
      if (scope === offlineQueueScope()) {
        setPositionCreation((latest) => latest === request ? { ...request, canReset: confirmed || (firstRequest && temporaryMaterialRequestRejected(cause)) } : latest)
        setCreationError(errorMessage(cause)); await refreshLibrary()
      }
    } finally { pending.current = false; setBusy(false) }
  }

  async function save() {
    if (pending.current || disabled || (!session && !canSave)) return
    const scope = offlineQueueScope()
    const creatingLibrary = !session?.attempt
    pending.current = true; setBusy(true); setError('')
    let current = session
    try {
      if (current && (current.attempt?.scope ?? current.creation?.scope) !== scope) throw new Error('工作区已更换，请在原工作区确认保存结果')
      if (!current) {
        validateTemporaryMaterialSaveItems(items)
        // 创建请求也属于共享保存会话；回执丢失或外层关闭后仍使用原参数和素材快照。
        current = { attempt: null, targetPath: selectedNode!.path ?? selectedNode!.label, targetName: newLibraryName.trim(), creation: {
          requestId: randomId(), scope, name: newLibraryName.trim(), contentMode: newMaterialLibraryMode('items'), categoryId, parentGroupId: selectedGroup?.id ?? null,
          items: items.map((item) => ({ ...item, images: [...item.images] })), autoDeduplicate, hasRequested: false, canReset: false,
        } }
        setSession(current)
      }
      if (current.creation) {
        const creation = current.creation
        const firstRequest = !creation.hasRequested || creation.canReset
        creation.hasRequested = true; creation.canReset = false
        const result = await backend.createGroup(creation.name, creation.categoryId, '', { contentMode: creation.contentMode ?? 'direct', parentGroupId: creation.parentGroupId, requestId: creation.requestId })
          .catch((cause) => { creation.canReset = firstRequest && temporaryMaterialRequestRejected(cause); throw cause })
        if (scope !== offlineQueueScope()) return
        if (!Number.isSafeInteger(result.groupId) || (result.groupId ?? 0) <= 0) throw new Error('创建回执不完整，请重试确认')
        const group = result.data.groups.find((entry) => entry.id === result.groupId)
        if (!group) { creation.canReset = true; throw new Error('已创建的素材库已失效，请重新选择位置') }
        const sourceRecords = currentGroups.current
        setCreatedGroups((previous) => [...previous, { record: group, sourceRecords }])
        current = { attempt: createTemporaryMaterialSaveAttempt(creation.items, group.id, creation.autoDeduplicate), targetPath: `${current.targetPath} › ${group.name}`, targetName: group.name }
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
  return <DialogPortal><NativeDialog className="generator-core-dialog simple-generation-edit-dialog" label="保存临时素材到素材库" title="保存临时素材到素材库" inert={createOpen || Boolean(modeGroup) || undefined} description={session?.creation ? '正在确认新素材库的创建结果，将继续保存当时提交的临时素材。' : session?.attempt?.canReset ? '素材库已创建，请检查临时素材后重试保存。' : session ? `正在确认上次提交的 ${session.attempt.totalCount} 条素材，后续编辑或新添加的内容不包含在本次保存中。` : `将 ${items.length} 条素材永久保存，临时素材仍可继续使用。`} closeBehavior="navigate" data-dialog-busy={busy} onClose={onClose} footer={<>
    <NativeButton className="native-action-button" disabled={busy} onClick={onClose}>取消</NativeButton>
    <NativeButton className="native-action-button primary" busy={busy} disabled={disabled || (!session && !canSave)} onClick={() => void save()}>{session ? '重试保存' : '保存'}</NativeButton>
  </>}>
    <div className="simple-generation-edit-form">
      <label>新素材库名称<NativeTextField aria-label="新素材库名称" value={newLibraryName} maxLength={80} disabled={locked || disabled} onChange={(event) => setNewLibraryName(event.target.value)} /></label>
      <div className="simple-generation-list-heading"><strong>目录</strong><NativeButton className="native-action-button" aria-label="新建" disabled={locked || disabled || needsChildren} onClick={() => { setCreateOpen(true); setCreateKind(positionCreation?.kind ?? (selectedGroup ? 'parent' : 'category')); setName(positionCreation?.name ?? ''); setCreationError('') }}>＋新建</NativeButton></div>
      <div className="temporary-material-save-tree" inert={locked}>
        <CategoryOutline treeOnly ariaLabel="保存位置" nodes={nodes} selectedKey={selectedKey} revealKey={revealKey} onSelect={(key) => {
          setSelectedKey(key); setRevealKey(null); setError('')
          setBranches((current) => new Map(current).set(key, true))
        }} onToggle={(key) => setBranches((current) => new Map(current).set(key, !nodes.find((node) => node.key === key)?.expanded))} />
      </div>
      {needsChildren && selectedGroup ? <div className="helper-text"><p>此库目前仅保存素材。启用子库后可在这里创建新素材库，现有素材保持原位。</p><NativeButton disabled={locked || disabled} onClick={() => setModeGroup(selectedGroup)}>启用子库</NativeButton></div> : null}
      <NativeCheckbox label="保存时自动去重" checked={autoDeduplicate} disabled={locked || disabled} onChange={(event) => setAutoDeduplicate(event.target.checked)} />
      {session?.attempt ? <p role="status">{session.attempt.canReset ? `重试将保存当前临时素材到：${session.targetPath}` : `已处理 ${processed} / ${session.attempt.totalCount} 条素材。重试将继续本次保存。`}</p> : null}
      {error ? <p className="simple-generation-error" role="alert">{error}</p> : null}
      {canReselect ? <NativeButton className="native-action-button" disabled={busy || disabled} onClick={() => {
        if (pending.current || !canReselect) return
        setSession(null); setSelectedKey(null); setProcessed(0); setError('')
      }}>重新选择位置</NativeButton> : null}
    </div>
  </NativeDialog>
    {createOpen ? <NativeDialog className="generator-core-dialog simple-generation-edit-dialog temporary-material-create-dialog" data-dialog-layout="compact" label="新建保存位置" title="新建保存位置" aria-describedby={`${creationTypeId}-path`} closeBehavior="navigate" data-dialog-busy={busy} onClose={closeCreation} footer={<>
      <NativeButton className="native-action-button" disabled={busy} onClick={closeCreation}>取消</NativeButton>
      <NativeButton className="native-action-button primary" busy={busy} disabled={disabled || !name.trim() || (!positionCreation && (!positionAvailable || needsChildren || createKind === 'category' && Boolean(selectedGroup)))} onClick={() => void createDestination()}>创建</NativeButton>
    </>}>
      <div className="temporary-material-create-form">
        <fieldset className="temporary-material-kind-picker">
          <legend>新建类型</legend>
          <div className="temporary-material-kind-options">
            {POSITION_CREATION_TYPES.map(({ value, label, description, icon: Icon }) => <label className="temporary-material-kind-option" key={value}>
              <Icon size={24} aria-hidden="true" />
              <NativeRadio name={creationTypeId} value={value} aria-label={label} aria-describedby={`${creationTypeId}-${value}`} checked={createKind === value} tabIndex={createKind === value ? 0 : -1} disabled={positionLocked || value === 'category' && Boolean(selectedGroup)} onChange={() => { setCreateKind(value); setPositionCreation(null) }} />
              <strong>{label}</strong><small id={`${creationTypeId}-${value}`}>{description}</small>
            </label>)}
          </div>
        </fieldset>
        <label className="temporary-material-create-name">新{creationLabel}名称<NativeTextField aria-label={`新${creationLabel}名称`} placeholder={`输入${creationLabel}名称`} data-dialog-autofocus value={name} maxLength={80} disabled={positionLocked} onChange={(event) => { setName(event.target.value); setPositionCreation(null) }} /></label>
        {/* 完整路径随正文滚动，深层名称不能挤占固定头部与提交按钮。 */}
        <div id={`${creationTypeId}-path`} className="temporary-material-create-path helper-text"><MaterialCategoryIcon size={16} aria-hidden="true" /><span>所属位置：{positionCreation?.path ?? selectedNode?.path ?? categoryIndex.path(categoryId)}</span></div>
        {!positionCreation && !positionAvailable ? <p className="simple-generation-error" role="alert">原保存位置已失效，请取消后重新选择</p> : null}
        {creationError ? <p className="simple-generation-error" role="alert">{creationError}</p> : null}
      </div>
    </NativeDialog> : null}
    {modeGroup ? <MaterialLibraryModeDialog group={modeGroup} initialMode="mixed" disabled={disabled} onChange={changeMode} onClose={() => setModeGroup(null)} /> : null}
  </DialogPortal>
}