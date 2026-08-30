import './materialRelationsStyleLoader'
import { Network, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NativeButton, NativeEmptyState, NativeSelectField, NativeTextField } from '../ui/native'
import type { MaterialGroup } from './appSupport'
import { useMaterialRelationBackend } from './backendHooks'
import { MaterialGraphCanvas } from './materialGraphCanvas'
import { materialRelationErrorText, nodeLabel } from './materialRelationErrors'
import type { MaterialGraph, MaterialGraphNode, MaterialRelationType } from './materialRelations'

type MaterialGraphWorkbenchProps = {
  groups: Array<Pick<MaterialGroup, 'id' | 'name'>>
  initialGroupId?: number | null
  initialRootId?: number | null
  onClose: () => void
  onOpenMaterial?: (node: MaterialGraphNode) => void
}

export function MaterialGraphWorkbench({
  groups,
  initialGroupId = null,
  initialRootId = null,
  onClose,
  onOpenMaterial,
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

  async function reload() {
    setLoading(true)
    setError('')
    try {
      const nextTypes = types.length ? types : await backend.listTypes()
      setTypes(nextTypes)
      const next = await backend.loadGroupGraph({
        rootItemId: rootId ? Number(rootId) : null,
        groupId: groupId ? Number(groupId) : null,
        depth: Number(depth) || 2,
        typeKeys: typeKey ? [typeKey] : [],
      })
      setGraph(next)
    } catch (reason) {
      setError(materialRelationErrorText(reason))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0)
    return () => window.clearTimeout(timer)
    // 工作台只在打开时拉一次；筛选变化由按钮显式刷新。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="material-graph-workbench" role="dialog" aria-label="图谱工作台">
      <section className="material-graph-workbench-dialog">
        <header>
          <div>
            <strong>图谱工作台</strong>
            <small>按素材库或起点探索关系</small>
          </div>
          <NativeButton className="native-icon-action" title="关闭" onClick={onClose}><X size={16} /></NativeButton>
        </header>
        <div className="material-graph-stack">
          <div className="material-relation-filters">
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
            <NativeButton className="native-action-button primary" onClick={() => void reload()}>刷新图谱</NativeButton>
          </div>
          {error ? <div className="material-relations-notice" role="alert">{error}</div> : null}
          {loading ? <NativeEmptyState title="正在读取图谱..." /> : graph && graph.nodes.length ? (
            <>
              <div className="material-graph-meta">
                <span><Network size={15} /> 查询引擎：{graph.engine === 'neo4j' ? 'Neo4j' : 'SQL'} · {graph.nodes.length} 个节点</span>
              </div>
              <MaterialGraphCanvas
                graph={graph}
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
          ) : <NativeEmptyState title="还没有可展示的图谱" description="先选择素材库或输入起点素材。" />}
        </div>
      </section>
    </div>
  )
}
