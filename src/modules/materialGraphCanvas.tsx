import { useMemo, useRef, useState } from 'react'
import type { MaterialGraph, MaterialGraphNode } from './materialRelations'
import { nodeLabel } from './materialRelationErrors'
import { materialGraphLayout } from './materialGraphLayout'

function relationLabel(relation: MaterialGraph['edges'][number], itemId: number) {
  if (relation.type.symmetric || relation.sourceItemId === itemId) return relation.type.forwardName
  return relation.type.reverseName
}

type MaterialGraphCanvasProps = {
  graph: MaterialGraph
  rootItemId: number
  highlightIds?: number[]
  /** 工作台使用卡片节点；其他图谱默认保留圆形。 */
  nodeShape?: 'circle' | 'rect'
  onOpen?: (node: MaterialGraphNode) => void
}

export function MaterialGraphCanvas({ graph, rootItemId, highlightIds = [], nodeShape = 'circle', onOpen }: MaterialGraphCanvasProps) {
  const width = nodeShape === 'rect' ? 1068 : 720
  const height = nodeShape === 'rect' ? 280 : 420
  const points = useMemo(() => materialGraphLayout(graph, width, height), [graph, width, height])
  const pointById = useMemo(() => new Map(points.map((point) => [point.id, point])), [points])
  const highlighted = useMemo(() => new Set(highlightIds), [highlightIds])
  const showNodeLabels = points.length <= 24
  const showEdgeLabels = graph.edges.length <= 18
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 })
  const dragRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)

  return (
    <svg
      className="material-graph-canvas"
      data-node-shape={nodeShape}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="素材局部知识图谱"
      onWheel={(event) => {
        event.preventDefault()
        const next = Math.max(0.6, Math.min(2.4, view.scale * (event.deltaY < 0 ? 1.08 : 0.92)))
        setView((current) => ({ ...current, scale: next }))
      }}
      onPointerDown={(event) => {
        dragRef.current = { x: event.clientX, y: event.clientY, originX: view.x, originY: view.y }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current
        if (!drag) return
        setView({
          ...view,
          x: drag.originX + (event.clientX - drag.x),
          y: drag.originY + (event.clientY - drag.y),
        })
      }}
      onPointerUp={() => { dragRef.current = null }}
      onPointerCancel={() => { dragRef.current = null }}
    >
      <g className="material-graph-viewport" transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
        {graph.edges.map((edge) => {
          const source = pointById.get(edge.sourceItemId)
          const target = pointById.get(edge.targetItemId)
          if (!source || !target) return null
          const active = highlighted.has(edge.sourceItemId) && highlighted.has(edge.targetItemId)
          return (
            <g key={`edge-${edge.id}`}>
              <line
                className={active ? 'highlight' : undefined}
                x1={source.x}
                y1={source.y}
                x2={target.x}
                y2={target.y}
                stroke={edge.type.color ?? 'var(--apple-text-secondary)'}
              />
              {showEdgeLabels || active ? (
                <text x={(source.x + target.x) / 2} y={(source.y + target.y) / 2 - 5}>
                  {relationLabel(edge, rootItemId)}
                </text>
              ) : null}
            </g>
          )
        })}
        {points.map((point) => {
          const showLabel = showNodeLabels || point.id === rootItemId || highlighted.has(point.id)
          return (
            <g
              className={[
                'material-graph-node',
                point.id === rootItemId ? 'root' : '',
                highlighted.has(point.id) ? 'highlight' : '',
              ].filter(Boolean).join(' ')}
              key={point.id}
              onClick={() => point.id !== rootItemId && onOpen?.(point)}
            >
              {nodeShape === 'rect' ? (
                <rect x={point.x - 70} y={point.y - 22} width={140} height={44} rx={8} />
              ) : (
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={point.id === rootItemId ? 34 : 28}
                />
              )}
              {showLabel ? (
                <text x={nodeShape === 'rect' ? point.x - 60 : point.x} y={point.y + 4} textAnchor={nodeShape === 'rect' ? 'start' : 'middle'}>
                  {nodeLabel(point).slice(0, 10)}
                </text>
              ) : null}
            </g>
          )
        })}
      </g>
    </svg>
  )
}
