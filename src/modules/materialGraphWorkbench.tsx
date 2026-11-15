import './materialRelationsStyleLoader'
import { Network } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState, NativeSelectField, NativeTextField } from '../ui/native'
import type { MaterialGroup } from './appSupport'
import { useMaterialRelationBackend } from './backendHooks'
import { MaterialGraphCanvas } from './materialGraphCanvas'
import { materialRelationErrorText, nodeLabel } from './materialRelationErrors'
import type { MaterialGraph, MaterialGraphNode, MaterialRelationType } from './materialRelations'

const MaterialRelationHealth = lazy(() => import('./materialRelationHealth').then((module) => ({ default: module.MaterialRelationHealth })))

type MaterialGraphWorkbenchProps = {
  groups: Array<Pick<MaterialGroup, 'id' | 'name'>>
  initialGroupId?: number | null
  initialRootId?: number | null
  onClose: () => void
  onOpenMaterial?: (node: MaterialGraphNode) => void
  onOpenLibrary?: () => void
}

export function MaterialGraphWorkbench({
  groups,
  initialGroupId = null,
  initialRootId = null,
  onClose,
  onOpenMaterial,
  onOpenLibrary = onClose,
}: MaterialGraphWorkbenchProps) {
  const backend = useMaterialRelationBackend()
  const [groupId, setGroupId] = useState(initialGroupId ? `${initialGroupId}` : (groups[0] ? `${groups[0].id}` : ''))
  const [rootId, setRootId] = useState(initialRootId ? `${initialRootId}` : '')
  const [depth, setDepth] = useState('2')
  const [typeKey, setTypeKey] = useState('')
  const [types, setTypes] = useState<MaterialRelationType[]>([])
  const [graph, setGraph] = useState<MaterialGraph | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const loadSequence = useRef(0)

  async function reload() {
    // 筛选刷新可与初次加载交错，沿用关系面板的代次守卫，只接收最后一次请求。
    const sequence = ++loadSequence.current
    setLoading(true)
    setError('')
    try {
      const nextTypes = types.length ? types : await backend.listTypes()
      if (sequence !== loadSequence.current) return
      setTypes(nextTypes)
      const next = await backend.loadGroupGraph({
        rootItemId: rootId ? Number(rootId) : null,
        groupId: groupId ? Number(groupId) : null,
        depth: Number(depth) || 2,
        typeKeys: typeKey ? [typeKey] : [],
      })
      if (sequence === loadSequence.current) setGraph(next)
    } catch (reason) {
      if (sequence === loadSequence.current) setError(materialRelationErrorText(reason))
    } finally {
      if (sequence === loadSequence.current) setLoading(false)
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0)
    return () => { loadSequence.current += 1; window.clearTimeout(timer) }
    // 工作台只在打开时拉一次；筛选变化由按钮显式刷新。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <DialogPortal>
      {/* 统一弹层负责焦点约束和逐层 Escape，避免键盘操作落到父详情页。 */}
      <NativeDialog
        className="material-graph-workbench-dialog"
        overlayClassName="material-graph-workbench"
        label="图谱工作台"
        title="图谱工作台"
        onClose={onClose}
        footer={(
          <div className="material-graph-workbench-footer">
            {graph && graph.nodes.length ? (
              <div className="material-graph-meta">
                <span><Network size={15} /> 查询引擎：{graph.engine === 'neo4j' ? 'Neo4j' : 'SQL'} · {graph.nodes.length} 个节点</span>
              </div>
            ) : null}
            <NativeButton className="native-action-button" onClick={onClose}>关闭</NativeButton>
          </div>
        )}
      >
        <div className="material-graph-stack">
          <div className="material-relation-filters material-graph-workbench-filters">
            <NativeSelectField
              label="素材库"
              value={groupId}
              onChange={setGroupId}
              options={[
                { value: '', label: '全部素材库' },
                ...groups.map((group) => ({ value: `${group.id}`, label: group.name })),
              ]}
            />
            <NativeSelectField
              label="关系类型"
              value={typeKey}
              onChange={setTypeKey}
              options={[
                { value: '', label: '全部类型' },
                ...types.map((type) => ({ value: type.key, label: type.forwardName })),
              ]}
            />
            <NativeSelectField
              label="深度"
              value={depth}
              onChange={setDepth}
              options={[
                { value: '1', label: '1 层' },
                { value: '2', label: '2 层' },
                { value: '3', label: '3 层' },
              ]}
            />
            <label className="material-relation-search">
              <span>起点素材 ID</span>
              <NativeTextField value={rootId} placeholder="可留空，仅按素材库浏览" onChange={(event) => setRootId(event.target.value)} />
            </label>
          </div>
          <NativeButton className="native-action-button primary material-graph-workbench-refresh" onClick={() => void reload()}>刷新图谱</NativeButton>
          {error ? <div className="material-relations-notice" role="alert">{error}</div> : null}
          <Suspense fallback={null}><MaterialRelationHealth groupId={groupId ? Number(groupId) : null} types={types} onOpen={onOpenMaterial} /></Suspense>
          {loading ? <NativeEmptyState title="正在读取图谱..." /> : graph && graph.nodes.length ? (
            <>
              <MaterialGraphCanvas
                graph={graph}
                nodeShape="rect"
                rootItemId={graph.rootItemId || graph.nodes[0]?.id || 0}
                onOpen={onOpenMaterial}
              />
              <div className="material-graph-node-list">
                {graph.nodes.map((node) => (
                  <NativeButton className="material-relation-card" key={node.id} onClick={() => onOpenMaterial?.(node)}>
                    <span><strong>{nodeLabel(node)}</strong><small>{node.groupName}</small></span>
                  </NativeButton>
                ))}
              </div>
            </>
          ) : <NativeEmptyState title="还没有可展示的图谱" description="可展开图谱维护查找孤立资料，或前往素材库建立关系。" action={<NativeButton className="native-action-button" onClick={onOpenLibrary}>前往素材库</NativeButton>} />}
        </div>
      </NativeDialog>
    </DialogPortal>
  )
}
