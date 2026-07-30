import {
  ArrowDownLeft,
  ArrowUpRight,
  Link2,
  Network,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  NativeButton,
  NativeCheckbox,
  NativeEmptyState,
  NativeSegmentedControl,
  NativeSelectField,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import type { MaterialGroup, MaterialItem } from './appSupport'
import { useMaterialBackend, useMaterialRelationBackend } from './backendHooks'
import type {
  GraphProjectionStatus,
  MaterialGraph,
  MaterialGraphNode,
  MaterialRelation,
  MaterialRelationType,
} from './materialRelations'

type RelationsView = 'links' | 'graph'
type RelationDirection = 'outgoing' | 'incoming'

type MaterialRelationsPanelProps = {
  item: MaterialItem
  groups: Array<Pick<MaterialGroup, 'id' | 'name'>>
  onOpenMaterial: (item: MaterialItem) => void
}

type GraphPoint = MaterialGraphNode & { x: number; y: number }

const EMPTY_TYPE_DRAFT: MaterialRelationType = {
  key: '',
  forwardName: '',
  reverseName: '',
  symmetric: false,
  color: null,
  enabled: true,
  sortOrder: 100,
}

// eslint-disable-next-line react-refresh/only-export-components -- 纯布局算法需要独立单测。
export function materialGraphLayout(graph: MaterialGraph, width = 720, height = 420): GraphPoint[] {
  const root = graph.nodes.find((node) => node.id === graph.rootItemId)
  const others = graph.nodes.filter((node) => node.id !== graph.rootItemId)
  const center = { x: width / 2, y: height / 2 }
  const radiusX = Math.max(100, width * 0.37)
  const radiusY = Math.max(80, height * 0.34)
  const points = others.map((node, index) => {
    const angle = (Math.PI * 2 * index / Math.max(1, others.length)) - Math.PI / 2
    return {
      ...node,
      x: center.x + Math.cos(angle) * radiusX,
      y: center.y + Math.sin(angle) * radiusY,
    }
  })
  return root ? [{ ...root, ...center }, ...points] : points
}

function nodeLabel(node: MaterialGraphNode) {
  return node.title?.trim() || node.valuePreview.trim() || `素材 #${node.id}`
}

function relationLabel(relation: MaterialRelation, itemId: number) {
  if (relation.type.symmetric || relation.sourceItemId === itemId) return relation.type.forwardName
  return relation.type.reverseName
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : '操作失败'
}

function requestId() {
  const suffix = typeof crypto?.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `relation-${suffix}`.slice(0, 80)
}

export function MaterialRelationsPanel({ item, groups, onOpenMaterial }: MaterialRelationsPanelProps) {
  const backend = useMaterialRelationBackend()
  const materialBackend = useMaterialBackend()
  const [view, setView] = useState<RelationsView>('links')
  const [relations, setRelations] = useState<MaterialRelation[]>([])
  const [types, setTypes] = useState<MaterialRelationType[]>([])
  const [graph, setGraph] = useState<MaterialGraph | null>(null)
  const [projection, setProjection] = useState<GraphProjectionStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [direction, setDirection] = useState<RelationDirection>('outgoing')
  const [typeKey, setTypeKey] = useState('')
  const [groupId, setGroupId] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [targets, setTargets] = useState<MaterialGraphNode[]>([])
  const [targetId, setTargetId] = useState<number | null>(null)
  const [context, setContext] = useState('')
  const [typeDraft, setTypeDraft] = useState<MaterialRelationType>(EMPTY_TYPE_DRAFT)

  const reload = useCallback(async () => {
    setLoading(true)
    setNotice('')
    try {
      const [nextRelations, nextTypes, nextGraph, nextProjection] = await Promise.all([
        backend.loadRelations(item.id),
        backend.listTypes(true),
        backend.loadGraph(item.id),
        backend.loadProjectionStatus(),
      ])
      setRelations(nextRelations)
      setTypes(nextTypes)
      setGraph(nextGraph)
      setProjection(nextProjection)
      setTypeKey((current) => current || nextTypes.find((type) => type.enabled)?.key || '')
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setLoading(false)
    }
  }, [backend, item.id])

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0)
    return () => window.clearTimeout(timer)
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
        if (!cancelled) setTargets(rows)
      }).catch((error) => {
        if (!cancelled) setNotice(errorText(error))
      })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [backend, formOpen, groupId, item.id, searchTerm])

  const outgoing = relations.filter((relation) =>
    relation.sourceItemId === item.id || relation.type.symmetric)
  const incoming = relations.filter((relation) =>
    !relation.type.symmetric && relation.targetItemId === item.id)
  const graphPoints = useMemo(() => graph ? materialGraphLayout(graph) : [], [graph])
  const graphPointById = new Map(graphPoints.map((point) => [point.id, point]))

  async function openRelated(node: MaterialGraphNode) {
    setBusy(true)
    setNotice('')
    try {
      const detail = await materialBackend.getMaterialDetail(node.id)
      onOpenMaterial(detail.item)
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setBusy(false)
    }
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
        sourceItemId: direction === 'outgoing' ? item.id : targetId,
        targetItemId: direction === 'outgoing' ? targetId : item.id,
        typeKey,
        context,
        requestId: requestId(),
      })
      setFormOpen(false)
      setTargetId(null)
      setSearchTerm('')
      setContext('')
      await reload()
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function deleteRelation(relation: MaterialRelation) {
    setBusy(true)
    setNotice('')
    try {
      await backend.deleteRelation(relation.id, relation.revision)
      await reload()
    } catch (error) {
      setNotice(errorText(error))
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
      await reload()
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function deleteType(type: MaterialRelationType) {
    setBusy(true)
    setNotice('')
    try {
      await backend.deleteType(type.key)
      if (typeDraft.key === type.key) setTypeDraft(EMPTY_TYPE_DRAFT)
      await reload()
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function rebuildProjection() {
    setBusy(true)
    setNotice('')
    try {
      const result = await backend.rebuildProjection()
      setNotice(result.message)
      setProjection(await backend.loadProjectionStatus())
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="material-relations-panel native-dialog-body" aria-busy={loading || busy}>
      <header className="material-relations-toolbar">
        <div>
          <strong>素材关系</strong>
          <small>{relations.length} 条双向可见关系</small>
        </div>
        <div className="button-row">
          <NativeSegmentedControl<RelationsView>
            label="关系视图"
            value={view}
            onChange={setView}
            options={[
              { value: 'links', label: '链接' },
              { value: 'graph', label: '图谱' },
            ]}
          />
          <NativeButton
            className="native-action-button"
            leadingIcon={<RefreshCw size={15} />}
            onClick={() => void reload()}
          >
            刷新
          </NativeButton>
          <NativeButton
            className="native-action-button primary"
            leadingIcon={<Plus size={15} />}
            onClick={() => setFormOpen((current) => !current)}
          >
            建立关系
          </NativeButton>
        </div>
      </header>

      {notice ? <div className="material-relations-notice" role="status">{notice}</div> : null}

      {formOpen ? (
        <div className="material-relation-editor">
          <NativeSegmentedControl<RelationDirection>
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
            onChange={setGroupId}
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
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </label>
          <div className="material-relation-targets" role="listbox" aria-label="目标素材">
            {targets.map((target) => (
              <NativeButton
                className={targetId === target.id ? 'material-relation-target selected' : 'material-relation-target'}
                key={target.id}
                role="option"
                aria-selected={targetId === target.id}
                onClick={() => setTargetId(target.id)}
              >
                <strong>{nodeLabel(target)}</strong>
                <small>{target.groupName} · #{target.id}</small>
              </NativeButton>
            ))}
          </div>
          <label className="material-relation-context">
            <span>关系说明（可选）</span>
            <NativeTextArea
              value={context}
              maxLength={1000}
              placeholder="记录引用位置、判断依据或关系语境"
              onChange={(event) => setContext(event.target.value)}
            />
          </label>
          <div className="button-row">
            <NativeButton className="native-action-button" onClick={() => setFormOpen(false)}>取消</NativeButton>
            <NativeButton
              className="native-action-button primary"
              busy={busy}
              disabled={!targetId || !typeKey}
              onClick={() => void saveRelation()}
            >
              保存关系
            </NativeButton>
          </div>
        </div>
      ) : null}

      {loading ? (
        <NativeEmptyState title="正在读取素材关系..." />
      ) : view === 'graph' ? (
        <div className="material-graph-stack">
          <div className="material-graph-meta">
            <span><Network size={15} /> 查询引擎：{graph?.engine === 'neo4j' ? 'Neo4j' : 'SQL'}</span>
            {graph?.fallbackReason ? <small title={graph.fallbackReason}>Neo4j 不可用，已自动回退 SQL</small> : null}
          </div>
          {graph && graph.nodes.length > 1 ? (
            <svg className="material-graph-canvas" viewBox="0 0 720 420" role="img" aria-label="素材局部知识图谱">
              {graph.edges.map((edge) => {
                const source = graphPointById.get(edge.sourceItemId)
                const target = graphPointById.get(edge.targetItemId)
                if (!source || !target) return null
                return (
                  <g key={`edge-${edge.id}`}>
                    <line
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                      stroke={edge.type.color ?? 'var(--apple-text-secondary)'}
                    />
                    <text x={(source.x + target.x) / 2} y={(source.y + target.y) / 2 - 5}>
                      {edge.type.forwardName}
                    </text>
                  </g>
                )
              })}
              {graphPoints.map((point) => (
                <g
                  className={point.id === item.id ? 'material-graph-node root' : 'material-graph-node'}
                  key={point.id}
                  onClick={() => point.id !== item.id && void openRelated(point)}
                >
                  <circle cx={point.x} cy={point.y} r={point.id === item.id ? 34 : 28} />
                  <text x={point.x} y={point.y + 4} textAnchor="middle">
                    {nodeLabel(point).slice(0, 10)}
                  </text>
                </g>
              ))}
            </svg>
          ) : (
            <NativeEmptyState title="还没有可展示的图谱" description="先为当前素材建立一条关系。" />
          )}
          <div className="material-graph-node-list">
            {graph?.nodes.filter((node) => node.id !== item.id).map((node) => (
              <NativeButton className="material-relation-card" key={node.id} onClick={() => void openRelated(node)}>
                <Network size={15} />
                <span><strong>{nodeLabel(node)}</strong><small>{node.groupName}</small></span>
              </NativeButton>
            ))}
          </div>
        </div>
      ) : relations.length ? (
        <div className="material-relation-columns">
          <RelationList
            title="当前素材指向"
            icon={<ArrowUpRight size={16} />}
            itemId={item.id}
            relations={outgoing}
            onDelete={(relation) => { void deleteRelation(relation) }}
            onOpen={(node) => { void openRelated(node) }}
          />
          <RelationList
            title="其他素材指向当前"
            icon={<ArrowDownLeft size={16} />}
            itemId={item.id}
            relations={incoming}
            onDelete={(relation) => { void deleteRelation(relation) }}
            onOpen={(node) => { void openRelated(node) }}
          />
        </div>
      ) : (
        <NativeEmptyState title="尚未建立素材关系" description="建立引用、支持、矛盾或派生关系后，两端都会立即显示。" />
      )}

      <details className="material-relation-settings">
        <summary><Settings2 size={15} /> 关系类型与图引擎</summary>
        <div className="material-relation-type-list">
          {types.map((type) => (
            <div className="material-relation-type-row" key={type.key}>
              <span className="material-relation-color" style={{ backgroundColor: type.color ?? 'var(--apple-text-secondary)' }} />
              <NativeButton className="material-relation-type-edit" onClick={() => setTypeDraft(type)}>
                <strong>{type.forwardName}</strong>
                <small>{type.symmetric ? '对称关系' : `反向：${type.reverseName}`} · {type.key}{type.enabled ? '' : ' · 已停用'}</small>
              </NativeButton>
              <NativeButton
                className="native-icon-action"
                title="删除关系类型"
                onClick={() => void deleteType(type)}
              >
                <Trash2 size={15} />
              </NativeButton>
            </div>
          ))}
        </div>
        <div className="material-relation-type-editor">
          <label><span>类型标识</span><NativeTextField value={typeDraft.key} placeholder="例如 cites" onChange={(event) => setTypeDraft({ ...typeDraft, key: event.target.value.toLowerCase() })} /></label>
          <label><span>正向名称</span><NativeTextField value={typeDraft.forwardName} placeholder="引用" onChange={(event) => setTypeDraft({ ...typeDraft, forwardName: event.target.value })} /></label>
          <label><span>反向名称</span><NativeTextField value={typeDraft.reverseName} placeholder="被引用" onChange={(event) => setTypeDraft({ ...typeDraft, reverseName: event.target.value })} /></label>
          <label><span>颜色</span><NativeTextField value={typeDraft.color ?? ''} placeholder="可选十六进制颜色" onChange={(event) => setTypeDraft({ ...typeDraft, color: event.target.value })} /></label>
          <NativeCheckbox label="对称关系" checked={typeDraft.symmetric} onChange={(event) => setTypeDraft({ ...typeDraft, symmetric: event.target.checked })} />
          <NativeButton className="native-action-button" disabled={!typeDraft.key || !typeDraft.forwardName || !typeDraft.reverseName} onClick={() => void saveType()}>
            保存类型
          </NativeButton>
        </div>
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
    </section>
  )
}

type RelationListProps = {
  title: string
  icon: ReactNode
  itemId: number
  relations: MaterialRelation[]
  onDelete: (relation: MaterialRelation) => void
  onOpen: (node: MaterialGraphNode) => void
}

function RelationList({ title, icon, itemId, relations, onDelete, onOpen }: RelationListProps) {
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
            <NativeButton className="native-icon-action" title="删除关系" onClick={() => onDelete(relation)}>
              <Trash2 size={15} />
            </NativeButton>
          </article>
        )
      }) : <NativeEmptyState title="暂无" />}
    </section>
  )
}
