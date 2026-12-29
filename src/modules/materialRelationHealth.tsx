import './materialRelationsStyleLoader'
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NativeButton, NativeEmptyState, NativeSelectField } from '../ui/native'
import { useMaterialRelationBackend } from './backendHooks'
import { materialRelationErrorText, nodeLabel } from './materialRelationErrors'
import type { MaterialGraphNode, MaterialRelationHealth as HealthResult, MaterialRelationType } from './materialRelations'

type HealthProps = {
  groupId: number | null
  types: MaterialRelationType[]
  onOpen?: (node: MaterialGraphNode) => void
}
type HealthQuery = { groupId: number | null; kind: 'isolated' | 'missing_prerequisite'; typeKey: string | null; direction: 'outgoing' | 'incoming' }

export function MaterialRelationHealth({ groupId, types, onOpen }: HealthProps) {
  const [expanded, setExpanded] = useState(false)
  const [kind, setKind] = useState<HealthQuery['kind']>('isolated')
  const [typeKey, setTypeKey] = useState('')
  const [direction, setDirection] = useState<HealthQuery['direction']>('outgoing')
  const prerequisiteTypes = types.filter((type) => type.enabled && !type.symmetric)
  const selectedType = prerequisiteTypes.find((type) => type.key === typeKey)
  const query: HealthQuery = { groupId, kind, typeKey: kind === 'isolated' ? null : typeKey || null, direction }
  const queryKey = `${groupId ?? ''}:${kind}:${query.typeKey ?? ''}:${direction}`

  return (
    <details className="material-relation-help" open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary><ChevronDown size={14} aria-hidden="true" /><span>图谱维护</span></summary>
      {expanded ? <div className="material-graph-stack">
        <p>检查范围使用上方选择的素材库，连接判定包含跨库关系，不受图谱深度和关系类型筛选影响。</p>
        <div className="material-relation-filters">
          <NativeSelectField label="检查内容" value={kind} onChange={setKind} options={[
            { value: 'isolated', label: '孤立资料' },
            { value: 'missing_prerequisite', label: '缺少前置关系的节点' },
          ]} />
          {kind === 'missing_prerequisite' ? <>
            <NativeSelectField label="前置关系类型" value={selectedType?.key ?? ''} onChange={setTypeKey} options={[
              { value: '', label: '选择用于表示前置内容的关系类型' },
              ...prerequisiteTypes.map((type) => ({ value: type.key, label: `${type.forwardName} / ${type.reverseName}` })),
            ]} />
            <NativeSelectField label="前置关系方向" value={direction} onChange={setDirection} options={[
              { value: 'outgoing', label: '当前节点 → 前置资料' },
              { value: 'incoming', label: '前置资料 → 当前节点' },
            ]} />
            <p>仅检查是否存在指定类型和方向的有效连接，不判断知识内容是否完整。起始节点可能无需前置资料，请人工确认后再补充关系。</p>
            {selectedType ? <small>{direction === 'outgoing' ? `按“当前节点 ${selectedType.forwardName} 前置资料”检查。` : `按“前置资料 ${selectedType.forwardName} 当前节点”检查。`}</small> : <p>请先选择前置关系类型；对称关系不能表示前置方向。</p>}
          </> : <p>孤立资料没有连接到其他有效资料。打开资料后，可在“素材关系 → 关联建议”中寻找联系。</p>}
        </div>
        {kind === 'isolated' || selectedType ? <HealthResults key={queryKey} query={query} onOpen={onOpen} /> : null}
      </div> : null}
    </details>
  )
}

function HealthResults({ query, onOpen }: { query: HealthQuery; onOpen?: HealthProps['onOpen'] }) {
  const backend = useMaterialRelationBackend()
  const [result, setResult] = useState<HealthResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  const lock = useRef(false)
  const lastCursor = useRef(0)

  async function load(afterId = 0) {
    if (lock.current) return
    lock.current = true
    lastCursor.current = afterId
    setLoading(true)
    setError('')
    try {
      const next = await backend.loadHealth({ ...query, afterId })
      if (!mounted.current) return
      setResult((previous) => {
        // 游标翻页可能与其他人的编辑交错，按 ID 去重，始终保留服务端给出的下一页游标。
        const items = afterId && previous ? [...new Map([...previous.items, ...next.items].map((item) => [item.id, item])).values()] : next.items
        return { ...next, items }
      })
    } catch (reason) {
      if (mounted.current) setError(materialRelationErrorText(reason))
    } finally {
      lock.current = false
      if (mounted.current) setLoading(false)
    }
  }

  useEffect(() => {
    mounted.current = true
    const timer = window.setTimeout(() => void load(), 0)
    return () => { mounted.current = false; window.clearTimeout(timer) }
    // 查询配置改变时由 key 销毁旧实例，旧页结果不会进入新的检查列表。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <section className="material-graph-stack" aria-label="图谱维护结果" aria-busy={loading}>
    <div className="button-row"><NativeButton className="native-action-button" disabled={loading} onClick={() => void load()}>重新检查</NativeButton></div>
    {error ? <div className="material-relations-notice" role="alert">{error}<NativeButton disabled={loading} onClick={() => void load(lastCursor.current)}>重试</NativeButton></div> : null}
    {result?.items.length ? <>
      <small>已列出 {result.items.length} 条待检查资料{result.nextCursor ? '，还有更多结果。' : '。'}</small>
      <div className="material-graph-node-list">
        {result.items.map((node) => <NativeButton className="material-relation-card" key={node.id} disabled={!onOpen} onClick={() => onOpen?.(node)}>
          <span><strong>{nodeLabel(node)}</strong><small>{node.groupName} · #{node.id}</small></span>
        </NativeButton>)}
      </div>
    </> : !loading && !error ? <NativeEmptyState title="当前范围没有待检查节点" /> : null}
    {loading ? <NativeEmptyState title="正在检查图谱..." /> : null}
    {result?.nextCursor ? <NativeButton className="native-action-button" disabled={loading} onClick={() => void load(result.nextCursor ?? 0)}>加载更多</NativeButton> : null}
  </section>
}