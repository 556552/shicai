import './materialRelationsStyleLoader'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import relationEmptyAsset from '../assets/states/file-text.svg'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Link2,
  Network,
  Pencil,
  Trash2,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  DialogPortal,
  NativeButton,
  NativeDialog,
  NativeCheckbox,
  NativeEmptyState,
  NativeSegmentedControl,
  NativeSelectField,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import type { MaterialGroup, MaterialItem } from './appSupport'
import { useLearningBackend, useMaterialBackend, useMaterialRelationBackend } from './backendHooks'
import { MaterialGraphCanvas } from './materialGraphCanvas'
import { materialRelationErrorText, nodeLabel, relationRequestId } from './materialRelationErrors'
import type {
  GraphProjectionStatus,
  MaterialGraph,
  MaterialGraphNode,
  MaterialRelation,
  MaterialRelationLearningPlan,
  MaterialRelationPath,
  MaterialRelationType,
} from './materialRelations'
import { FEATURED_LEARNING_METHODS } from './learningMethods'
import type { LearningStep } from './learningTypes'

const MaterialRelationSuggestions = lazy(() => import('./materialRelationSuggestions').then((module) => ({ default: module.MaterialRelationSuggestions })))

type RelationsView = 'links' | 'graph' | 'suggestions'
type RelationDirection = 'outgoing' | 'incoming'
type PendingRelationDelete = { kind: 'relation'; value: MaterialRelation } | { kind: 'type'; value: MaterialRelationType }

type MaterialRelationsPanelProps = {
  item: MaterialItem
  groups: Array<Pick<MaterialGroup, 'id' | 'name'>>
  onOpenMaterial: (item: MaterialItem) => void
  onOpenLearningWorkspace?: () => void
  onOpenGraphWorkbench?: () => void
}

const EMPTY_TYPE_DRAFT: MaterialRelationType = {
  key: '',
  forwardName: '',
  reverseName: '',
  symmetric: false,
  color: null,
  enabled: true,
  sortOrder: 100,
  learningRole: 'none',
}

function relationLabel(relation: MaterialRelation, itemId: number) {
  if (relation.type.symmetric || relation.sourceItemId === itemId) return relation.type.forwardName
  return relation.type.reverseName
}

function settledValue<T>(result: PromiseSettledResult<T>, fallback: T): T {
  return result.status === 'fulfilled' ? result.value : fallback
}

export function MaterialRelationsPanel({
  item,
  groups,
  onOpenMaterial,
  onOpenLearningWorkspace,
  onOpenGraphWorkbench,
}: MaterialRelationsPanelProps) {
  const backend = useMaterialRelationBackend()
  const materialBackend = useMaterialBackend()
  const learningBackend = useLearningBackend()
  const [view, setView] = useState<RelationsView>('links')
  const [relations, setRelations] = useState<MaterialRelation[]>([])
  const [types, setTypes] = useState<MaterialRelationType[]>([])
  const [graph, setGraph] = useState<MaterialGraph | null>(null)
  const [projection, setProjection] = useState<GraphProjectionStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [pendingDelete, setPendingDelete] = useState<PendingRelationDelete | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const panelRef = useRef<HTMLElement>(null)
  const loadSequence = useRef(0)
  const deleteOpenerRef = useRef<HTMLElement | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [typesOpen, setTypesOpen] = useState(false)
  const [editing, setEditing] = useState<MaterialRelation | null>(null)
  const [direction, setDirection] = useState<RelationDirection>('outgoing')
  const [typeKey, setTypeKey] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [groupId, setGroupId] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [targets, setTargets] = useState<MaterialGraphNode[]>([])
  const [loadedTargetSearchKey, setLoadedTargetSearchKey] = useState('')
  const [targetId, setTargetId] = useState<number | null>(null)
  const [context, setContext] = useState('')
  const [typeDraft, setTypeDraft] = useState<MaterialRelationType>(EMPTY_TYPE_DRAFT)
  const [depth, setDepth] = useState('2')
  const [graphGroupId, setGraphGroupId] = useState('')
  const [pathTargetId, setPathTargetId] = useState('')
  const [pathResult, setPathResult] = useState<MaterialRelationPath | null>(null)
  const targetSearchKey = `${item.id}\u0000${groupId}\u0000${searchTerm}`
  const targetsLoading = formOpen && loadedTargetSearchKey !== targetSearchKey

  const reload = useCallback(async () => {
    const sequence = ++loadSequence.current
    setLoading(true)
    setLoadError('')
    const [nextRelations, nextTypes, nextGraph, nextProjection] = await Promise.allSettled([
      backend.loadRelations(item.id),
      backend.listTypes(true),
      backend.loadGraph(item.id, Number(depth) || 2, 160, {
        groupId: graphGroupId ? Number(graphGroupId) : null,
        typeKeys: typeFilter ? [typeFilter] : [],
      }),
      backend.loadProjectionStatus(),
    ])
    // 保存建议后会刷新整张图；切换素材或筛选时丢弃上一轮迟到结果。
    if (sequence !== loadSequence.current) return
    if (nextRelations.status === 'fulfilled') setRelations(nextRelations.value)
    if (nextTypes.status === 'fulfilled') {
      setTypes(nextTypes.value)
      setTypeKey((current) => current || nextTypes.value.find((type) => type.enabled)?.key || '')
    }
    if (nextGraph.status === 'fulfilled') setGraph(nextGraph.value)
    if (nextProjection.status === 'fulfilled') setProjection(nextProjection.value)
    const firstError = [nextRelations, nextTypes, nextGraph, nextProjection].find((entry) => entry.status === 'rejected')
    if (firstError && firstError.status === 'rejected') {
      setLoadError(materialRelationErrorText(firstError.reason))
    }
    if (nextRelations.status === 'rejected' && nextGraph.status === 'rejected') {
      setRelations([])
      setGraph(null)
    }
    setLoading(false)
    return {
      relations: settledValue(nextRelations, [] as MaterialRelation[]),
      types: settledValue(nextTypes, [] as MaterialRelationType[]),
    }
  }, [backend, depth, graphGroupId, item.id, typeFilter])

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0)
    return () => { loadSequence.current += 1; window.clearTimeout(timer) }
  }, [reload])

  useEffect(() => {
    if (!formOpen) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      void backend.searchTargets(
        item.id,
        searchTerm,
        groupId ? Number(groupId) : null,
      ).then((rows) => {
        if (cancelled) return
        setTargets(rows)
        setLoadedTargetSearchKey(targetSearchKey)
      }).catch((error) => {
        if (cancelled) return
        setTargets([])
        setNotice(materialRelationErrorText(error))
        setLoadedTargetSearchKey(targetSearchKey)
      })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [backend, formOpen, groupId, item.id, searchTerm, targetSearchKey])

  // 子页真正替换内容；返回时保留表单草稿，并把焦点和滚动位置带回当前页标题。
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.closest<HTMLElement>('.material-detail-body')?.scrollTo({ top: 0 })
      panelRef.current?.querySelector<HTMLElement>('[data-relations-heading]')?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [typesOpen, formOpen])

  const visibleRelations = typeFilter
    ? relations.filter((relation) => relation.typeKey === typeFilter)
    : relations
  const outgoing = visibleRelations.filter((relation) =>
    relation.sourceItemId === item.id || relation.type.symmetric)
  const incoming = visibleRelations.filter((relation) =>
    !relation.type.symmetric && relation.targetItemId === item.id)

  async function openRelated(node: MaterialGraphNode) {
    setBusy(true)
    setNotice('')
    try {
      const detail = await materialBackend.getMaterialDetail(node.id)
      onOpenMaterial(detail.item)
    } catch (error) {
      setNotice(materialRelationErrorText(error))
    } finally {
      setBusy(false)
    }
  }

  function openTypes() {
    setTypeDraft(types.find((type) => type.key === (formOpen ? typeKey : typeFilter))
      ?? types.find((type) => type.enabled) ?? types[0] ?? EMPTY_TYPE_DRAFT)
    setTypesOpen(true)
  }

  function openEditor(relation?: MaterialRelation) {
    setFormOpen(true)
    setEditing(relation ?? null)
    if (!relation) {
      setTargetId(null)
      setSearchTerm('')
      setContext('')
      setDirection('outgoing')
      return
    }
    const outgoingRelation = relation.sourceItemId === item.id
    setDirection(outgoingRelation ? 'outgoing' : 'incoming')
    setTypeKey(relation.typeKey)
    setTargetId(outgoingRelation ? relation.targetItemId : relation.sourceItemId)
    setSearchTerm(nodeLabel(outgoingRelation ? relation.target : relation.source))
    setContext(relation.context)
  }

  async function saveRelation() {
    if (!targetId || !typeKey) {
      setNotice('请选择关系类型和目标素材')
      return
    }
    setBusy(true)
    setNotice('')
    try {
      await backend.saveRelation({
        id: editing?.id,
        sourceItemId: direction === 'outgoing' ? item.id : targetId,
        targetItemId: direction === 'outgoing' ? targetId : item.id,
        typeKey,
        context,
        expectedRevision: editing?.revision,
        requestId: relationRequestId(),
      })
      setFormOpen(false)
      setEditing(null)
      setTargetId(null)
      setSearchTerm('')
      setContext('')
      setNotice(editing ? '关系已更新' : '关系已保存')
      await reload()
    } catch (error) {
      setNotice(materialRelationErrorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function saveType() {
    setBusy(true)
    setNotice('')
    try {
      await backend.saveType(typeDraft)
      setTypeDraft(EMPTY_TYPE_DRAFT)
      setNotice('关系类型已保存')
      await reload()
    } catch (error) {
      setNotice(materialRelationErrorText(error))
    } finally {
      setBusy(false)
    }
  }

  function requestDelete(pending: PendingRelationDelete) {
    if (busy) return
    deleteOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDeleteError('')
    setPendingDelete(pending)
  }

  async function confirmDelete() {
    if (!pendingDelete || busy) return
    setBusy(true)
    setDeleteError('')
    try {
      if (pendingDelete.kind === 'relation') {
        await backend.deleteRelation(pendingDelete.value.id, pendingDelete.value.revision)
      } else {
        await backend.deleteType(pendingDelete.value.key)
        if (typeDraft.key === pendingDelete.value.key) setTypeDraft(EMPTY_TYPE_DRAFT)
      }
      setNotice(pendingDelete.kind === 'relation' ? '关系已删除' : '关系类型已删除')
      await reload()
      setPendingDelete(null)
    } catch (error) {
      setDeleteError(materialRelationErrorText(error))
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (pendingDelete || !deleteOpenerRef.current) return
    // 取消返回原入口；删除后入口已卸载，则返回当前关系工具栏。
    const opener = deleteOpenerRef.current
    const frame = window.requestAnimationFrame(() => {
      const target = opener.isConnected ? opener : panelRef.current?.querySelector<HTMLButtonElement>('button')
      target?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [pendingDelete])

  async function rebuildProjection() {
    setBusy(true)
    setNotice('')
    try {
      const result = await backend.rebuildProjection()
      setNotice(result.message)
      setProjection(await backend.loadProjectionStatus())
    } catch (error) {
      setNotice(materialRelationErrorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function findPath() {
    const target = Number(pathTargetId)
    if (!Number.isSafeInteger(target) || target <= 0) {
      setNotice('请输入要查找路径的目标素材 ID')
      return
    }
    setBusy(true)
    setNotice('')
    try {
      const result = await backend.findPath(item.id, target)
      setPathResult(result)
      setNotice(result.found ? `已找到 ${result.itemIds.length - 1} 步路径` : '这两条素材之间没有找到路径')
    } catch (error) {
      setNotice(materialRelationErrorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function startRelationLearning(strategy: 'path' | 'contradiction') {
    setBusy(true)
    setNotice('')
    try {
      const plan = await backend.loadLearningPlan(item.id, strategy)
      if (!plan.pairs.length) {
        setNotice(strategy === 'contradiction' ? '还没有可复习的矛盾关系' : '还没有可用于学习路径的关系')
        return
      }
      const method = FEATURED_LEARNING_METHODS.find((entry) => entry.id === (strategy === 'contradiction' ? 'comparison-matrix' : 'concept-map'))
        ?? FEATURED_LEARNING_METHODS[0]
      await learningBackend.startSession({
        sourceType: 'material',
        sourceId: item.id,
        sourceTitle: `${nodeLabel({ id: item.id, title: item.title, valuePreview: item.value })} · ${strategy === 'contradiction' ? '矛盾复习' : '沿关系学习'}`,
        methodId: method.id,
        methodVersion: method.version,
        goal: method.defaultGoal,
        durationMinutes: method.defaultMinutes,
        steps: buildLearningSteps(method.steps, plan),
      })
      onOpenLearningWorkspace?.()
    } catch (error) {
      setNotice(materialRelationErrorText(error))
    } finally {
      setBusy(false)
    }
  }

  const learningActions = (
    <div className="button-row">
      <NativeButton className="native-action-button" disabled={busy} onClick={() => void startRelationLearning('path')}>
        沿关系学习
      </NativeButton>
      <NativeButton className="native-action-button" disabled={busy} onClick={() => void startRelationLearning('contradiction')}>
        矛盾复习
      </NativeButton>
    </div>
  )

  return (
    <section className="material-relations-panel material-relations-subview native-dialog-body" data-subview={typesOpen ? 'types' : formOpen ? 'editor' : 'overview'} aria-busy={loading || busy} ref={panelRef}>
      {loadError ? (
        <div className="material-relations-notice" role="alert">
          <span>{loadError}</span>
          <NativeButton className="native-action-button" onClick={() => void reload()}>重试</NativeButton>
        </div>
      ) : null}
      {notice ? <div className="material-relations-notice" role="status">{notice}</div> : null}

      {typesOpen ? (
        <div className="material-relation-types-page">
          <RelationSubviewHeader
            title="关系类型"
            description="编辑正向、反向名称及学习角色"
            onBack={() => setTypesOpen(false)}
            backLabel={formOpen ? (editing ? '返回编辑关系' : '返回建立关系') : '返回关系'}
            disabled={busy}
          />
          <div className="material-relation-type-editor">
            <label><span>类型键</span><NativeTextField value={typeDraft.key} placeholder="输入类型标识" onChange={(event) => setTypeDraft({ ...typeDraft, key: event.target.value.toLowerCase() })} /></label>
            <label><span>正向名称</span><NativeTextField value={typeDraft.forwardName} placeholder="输入正向名称" onChange={(event) => setTypeDraft({ ...typeDraft, forwardName: event.target.value })} /></label>
            <label><span>反向名称</span><NativeTextField value={typeDraft.reverseName} placeholder="输入反向名称" onChange={(event) => setTypeDraft({ ...typeDraft, reverseName: event.target.value })} /></label>
            <NativeSelectField
              label="学习角色"
              value={typeDraft.learningRole}
              onChange={(value) => setTypeDraft({ ...typeDraft, learningRole: value })}
              options={[
                { value: 'none', label: '不参与学习' },
                { value: 'path', label: '学习路径' },
                { value: 'contradiction', label: '矛盾复习' },
              ]}
            />
            <NativeCheckbox label="对称关系" checked={typeDraft.symmetric} onChange={(event) => setTypeDraft({ ...typeDraft, symmetric: event.target.checked })} />
            <NativeButton
              className="native-action-button primary"
              busy={busy}
              disabled={!typeDraft.key.trim() || !typeDraft.forwardName.trim() || !typeDraft.reverseName.trim()}
              onClick={() => void saveType()}
            >
              保存类型
            </NativeButton>
          </div>
          <details className="material-relation-type-options">
            <summary>其他类型与图引擎</summary>
            <div className="button-row">
              <NativeButton className="native-action-button" disabled={busy} onClick={() => setTypeDraft(EMPTY_TYPE_DRAFT)}>新增类型</NativeButton>
            </div>
            <div className="material-relation-type-list">
              {types.map((type) => (
                <div className="material-relation-type-row" key={type.key}>
                  <span className="material-relation-color" style={{ backgroundColor: type.color ?? 'var(--apple-text-secondary)' }} />
                  <NativeButton className="material-relation-type-edit" onClick={() => setTypeDraft(type)}>
                    <strong>{type.forwardName}</strong>
                    <small>{type.symmetric ? '对称关系' : `反向：${type.reverseName}`} · {type.key} · 学习 {learningRoleLabel(type.learningRole)}{type.enabled ? '' : ' · 已停用'}</small>
                  </NativeButton>
                  <NativeButton className="native-icon-action" title="删除关系类型" disabled={busy} onClick={(event) => { event.currentTarget.focus(); requestDelete({ kind: 'type', value: type }) }}>
                    <Trash2 size={15} />
                  </NativeButton>
                </div>
              ))}
            </div>
            <label className="material-relation-type-color-field">
              <span>颜色</span>
              <NativeTextField value={typeDraft.color ?? ''} placeholder="可选十六进制颜色" onChange={(event) => setTypeDraft({ ...typeDraft, color: event.target.value })} />
            </label>
            <div className="material-projection-status">
              <div>
                <strong>{projection?.enabled ? 'Neo4j 投影' : 'SQL 内置图引擎'}</strong>
                <small>
                  {projection?.enabled
                    ? `状态 ${projection.status} · 待处理 ${projection.pendingCount} · 失败 ${projection.failedCount}`
                    : '默认模式，无外部服务依赖'}
                </small>
              </div>
              <NativeButton className="native-action-button" disabled={!projection?.enabled} onClick={() => void rebuildProjection()}>
                重建投影
              </NativeButton>
            </div>
          </details>
        </div>
      ) : formOpen ? (
        <div className="material-relation-editor">
          <RelationSubviewHeader
            title={editing ? '编辑关系' : '建立关系'}
            description={`当前素材：${nodeLabel({ id: item.id, title: item.title, valuePreview: item.value })}`}
            onBack={() => { setFormOpen(false); setEditing(null) }}
            disabled={busy}
          />
          <NativeSegmentedControl<RelationDirection>
            className="material-relation-switch"
            label="关系方向"
            value={direction}
            onChange={setDirection}
            options={[
              { value: 'outgoing', label: '当前素材 → 目标' },
              { value: 'incoming', label: '目标 → 当前素材' },
            ]}
          />
          <NativeSelectField
            label="关系类型"
            value={typeKey}
            onChange={setTypeKey}
            options={types.filter((type) => type.enabled).map((type) => ({ value: type.key, label: type.forwardName }))}
          />
          <NativeSelectField
            label="目标素材库"
            value={groupId}
            onChange={(value) => { setGroupId(value); setTargetId(null) }}
            options={[
              { value: '', label: '全部素材库' },
              ...groups.map((group) => ({ value: `${group.id}`, label: group.name })),
            ]}
          />
          <label className="material-relation-search">
            <span>搜索目标素材</span>
            <NativeTextField
              value={searchTerm}
              placeholder="输入标题或正文，也可留空浏览最近素材"
              onChange={(event) => { setSearchTerm(event.target.value); setTargetId(null) }}
            />
          </label>
          <div className="material-relation-targets" role="listbox" aria-label="目标素材">
            {targetsLoading ? <NativeEmptyState title="正在搜索目标素材..." /> : null}
            {!targetsLoading && !targets.length ? <NativeEmptyState title="未找到素材" description="换个关键词，或改到其他素材库。" /> : null}
            {!targetsLoading ? targets.map((target) => (
              <NativeButton
                className={targetId === target.id ? 'material-relation-target selected' : 'material-relation-target'}
                key={target.id}
                role="option"
                aria-selected={targetId === target.id}
                onClick={() => setTargetId(target.id)}
              >
                <strong>{nodeLabel(target)}</strong>
                <small>{target.groupName}</small>
              </NativeButton>
            )) : null}
          </div>
          <details className="material-relation-context-options">
            <summary>关系说明（可选）</summary>
            <NativeTextArea
              aria-label="关系说明"
              value={context}
              maxLength={1000}
              placeholder="记录引用位置、判断依据或关系语境"
              onChange={(event) => setContext(event.target.value)}
            />
          </details>
          <div className="button-row material-relation-editor-tools">
            <NativeButton className="native-action-button" disabled={busy} onClick={openTypes}>关系类型设置</NativeButton>
            <div className="button-row">
              <NativeButton className="native-action-button" disabled={busy} onClick={() => { setFormOpen(false); setEditing(null) }}>取消</NativeButton>
              <NativeButton
                className="native-action-button primary"
                busy={busy}
                disabled={targetsLoading || !targetId || !typeKey}
                onClick={() => void saveRelation()}
              >
                {editing ? '更新关系' : '保存关系'}
              </NativeButton>
            </div>
          </div>
        </div>
      ) : (
        <div className="material-relations-overview">
          <header className="material-relations-toolbar">
            <div>
              <h3 data-relations-heading tabIndex={-1}>素材关系</h3>
              <small>{visibleRelations.length} 条双向可见关系</small>
            </div>
            <div className="button-row">
              <NativeSegmentedControl<RelationsView>
                className="material-relation-switch"
                label="关系视图"
                value={view}
                onChange={setView}
                options={[
                  { value: 'links', label: '链接' },
                  { value: 'graph', label: '图谱' },
                  { value: 'suggestions', label: '关联建议' },
                ]}
              />
              <NativeButton className="native-action-button" disabled={loading || busy} onClick={() => void reload()}>刷新</NativeButton>
              <NativeButton className="native-action-button primary" disabled={busy} onClick={() => openEditor()}>建立关系</NativeButton>
              <NativeButton className="native-action-button material-relation-types-trigger" disabled={busy} onClick={openTypes}>关系类型</NativeButton>
            </div>
          </header>
          {view !== 'suggestions' && (relations.length || typeFilter) ? (
            <div className="material-relation-filters material-relation-overview-filters">
              <NativeSelectField
                label="按类型筛选"
                value={typeFilter}
                onChange={setTypeFilter}
                options={[
                  { value: '', label: '全部类型' },
                  ...types.map((type) => ({ value: type.key, label: type.forwardName })),
                ]}
              />
              {learningActions}
            </div>
          ) : null}
          {view === 'suggestions' ? (
        <Suspense fallback={<NativeEmptyState title="正在加载关联建议..." />}>
          <MaterialRelationSuggestions itemId={item.id} groups={groups} types={types} onOpen={(node) => { void openRelated(node) }} onSaved={reload} onManageTypes={openTypes} />
        </Suspense>
      ) : loading ? (
        <NativeEmptyState title="正在读取素材关系..." />
      ) : view === 'graph' ? (
        <div className="material-graph-stack">
          <div className="material-graph-meta">
            <span><Network size={15} /> 查询引擎：{graph?.engine === 'neo4j' ? 'Neo4j' : 'SQL'}</span>
            {graph?.fallbackReason ? <small title={graph.fallbackReason}>Neo4j 不可用，已自动回退 SQL</small> : null}
          </div>
          <div className="material-relation-filters">
            <NativeSelectField
              label="图谱深度"
              value={depth}
              onChange={setDepth}
              options={[
                { value: '1', label: '1 层' },
                { value: '2', label: '2 层' },
                { value: '3', label: '3 层' },
              ]}
            />
            <NativeSelectField
              label="限定素材库"
              value={graphGroupId}
              onChange={setGraphGroupId}
              options={[
                { value: '', label: '不限素材库' },
                ...groups.map((group) => ({ value: `${group.id}`, label: group.name })),
              ]}
            />
            {onOpenGraphWorkbench ? (
              <NativeButton className="native-action-button" onClick={onOpenGraphWorkbench}>打开图谱工作台</NativeButton>
            ) : null}
          </div>
          {graph && graph.nodes.length > 1 ? (
            <MaterialGraphCanvas
              graph={graph}
              rootItemId={item.id}
              highlightIds={pathResult?.itemIds ?? []}
              onOpen={(node) => void openRelated(node)}
            />
          ) : (
            <NativeEmptyState title="还没有可展示的图谱" description="先为当前素材建立一条关系。" />
          )}
          <div className="material-relation-path">
            <label className="material-relation-search">
              <span>查找最短路径</span>
              <NativeTextField
                value={pathTargetId}
                placeholder="输入目标素材 ID"
                onChange={(event) => setPathTargetId(event.target.value)}
              />
            </label>
            <NativeButton className="native-action-button" disabled={busy} onClick={() => void findPath()}>查找路径</NativeButton>
            {pathResult?.found ? (
              <ol>
                {pathResult.nodes.map((node) => (
                  <li key={node.id}>
                    <NativeButton className="material-relation-card" onClick={() => void openRelated(node)}>
                      {nodeLabel(node)}
                    </NativeButton>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
          <div className="material-graph-node-list">
            {graph?.nodes.filter((node) => node.id !== item.id).map((node) => (
              <NativeButton className="material-relation-card" key={node.id} onClick={() => void openRelated(node)}>
                <Network size={15} />
                <span><strong>{nodeLabel(node)}</strong><small>{node.groupName}</small></span>
              </NativeButton>
            ))}
          </div>
        </div>
      ) : visibleRelations.length ? (
        <div className="material-relation-columns">
          <RelationList
            title="当前素材指向"
            icon={<ArrowUpRight size={16} />}
            itemId={item.id}
            relations={outgoing}
            onDelete={(relation) => requestDelete({ kind: 'relation', value: relation })}
            onEdit={(relation) => openEditor(relation)}
            onOpen={(node) => { void openRelated(node) }}
          />
          <RelationList
            title="其他素材指向当前"
            icon={<ArrowDownLeft size={16} />}
            itemId={item.id}
            relations={incoming}
            onDelete={(relation) => requestDelete({ kind: 'relation', value: relation })}
            onEdit={(relation) => openEditor(relation)}
            onOpen={(node) => { void openRelated(node) }}
          />
        </div>
      ) : (
        <NativeEmptyState
          className="material-relation-empty"
          icon={<NativeAssetIcon asset={relationEmptyAsset} size={24} />}
          title="尚未建立素材关系"
          description="建立引用、支持、矛盾或派生关系后，两端都会立即显示。"
          action={<NativeButton className="native-action-button primary" disabled={busy} onClick={() => openEditor()}>建立关系</NativeButton>}
        />
      )}
          <details className="material-relation-help">
            <summary><ChevronDown size={14} aria-hidden="true" /><span>关系如何使用</span></summary>
            <p>关系是双向可见的：在任一端打开详情都能看到。学习角色可在类型里配置。</p>
            {!relations.length && !typeFilter ? learningActions : null}
          </details>
        </div>
      )}
      {pendingDelete ? <DialogPortal><NativeDialog
        className="confirm-dialog"
        label={pendingDelete.kind === 'relation' ? '删除素材关系' : '删除关系类型'}
        title={pendingDelete.kind === 'relation' ? '删除素材关系' : '删除关系类型'}
        description={pendingDelete.kind === 'relation' ? '删除后，两端素材都不再显示此关系。素材内容不受影响。' : '仍被使用的关系类型无法删除。'}
        onClose={busy ? undefined : () => setPendingDelete(null)}
        footer={<>
          <NativeButton data-dialog-autofocus disabled={busy} onClick={() => setPendingDelete(null)}>取消</NativeButton>
          <NativeButton variant="danger" busy={busy} onClick={confirmDelete}>删除</NativeButton>
        </>}
      >
        <p>{pendingDelete.kind === 'relation'
          ? nodeLabel(pendingDelete.value.sourceItemId === item.id ? pendingDelete.value.target : pendingDelete.value.source)
          : pendingDelete.value.forwardName}</p>
        {deleteError ? <p role="alert">{deleteError}</p> : null}
      </NativeDialog></DialogPortal> : null}
    </section>
  )
}

function RelationSubviewHeader({
  title,
  description,
  onBack,
  backLabel = '返回关系',
  disabled,
}: {
  title: string
  description: ReactNode
  onBack: () => void
  backLabel?: string
  disabled: boolean
}) {
  return (
    <header className="material-relation-subview-header">
      <div>
        <h3 data-relations-heading tabIndex={-1}>{title}</h3>
        <p>{description}</p>
      </div>
      <NativeButton className="native-action-button" disabled={disabled} onClick={onBack}>{backLabel}</NativeButton>
    </header>
  )
}

function learningRoleLabel(role: MaterialRelationType['learningRole']) {
  if (role === 'path') return '路径'
  if (role === 'contradiction') return '矛盾'
  return '无'
}

function buildLearningSteps(
  steps: LearningStep[],
  plan: MaterialRelationLearningPlan,
) {
  const related = plan.pairs.map((pair) => `${pair.typeName}：${nodeLabel(pair.item)}`).join('\n')
  return steps.map((step, index) => (
    index === 0
      ? { ...step, prompt: `${step.prompt}\n\n关联素材：\n${related}` }
      : step
  ))
}

type RelationListProps = {
  title: string
  icon: ReactNode
  itemId: number
  relations: MaterialRelation[]
  onDelete: (relation: MaterialRelation) => void
  onEdit: (relation: MaterialRelation) => void
  onOpen: (node: MaterialGraphNode) => void
}

function RelationList({ title, icon, itemId, relations, onDelete, onEdit, onOpen }: RelationListProps) {
  return (
    <section className="material-relation-list">
      <header>{icon}<strong>{title}</strong><small>{relations.length}</small></header>
      {relations.length ? relations.map((relation) => {
        const related = relation.sourceItemId === itemId ? relation.target : relation.source
        return (
          <article className="material-relation-card" key={relation.id}>
            <NativeButton className="material-relation-open" onClick={() => onOpen(related)}>
              <Link2 size={15} style={{ color: relation.type.color ?? undefined }} />
              <span>
                <strong>{nodeLabel(related)}</strong>
                <small>{relationLabel(relation, itemId)} · {related.groupName}</small>
                {relation.context ? <em>{relation.context}</em> : null}
              </span>
            </NativeButton>
            <NativeButton className="native-icon-action" title="编辑关系" onClick={() => onEdit(relation)}>
              <Pencil size={15} />
            </NativeButton>
            <NativeButton className="native-icon-action" title="删除关系" onClick={(event) => { event.currentTarget.focus(); onDelete(relation) }}>
              <Trash2 size={15} />
            </NativeButton>
          </article>
        )
      }) : <NativeEmptyState title="暂无" />}
    </section>
  )
}