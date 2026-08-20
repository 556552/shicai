import { useMemo, useRef, useState } from 'react'
import type { MaterialGraph, MaterialGraphNode } from './materialRelations'
import { nodeLabel } from './materialRelationErrors'

type GraphPoint = MaterialGraphNode & { x: number; y: number }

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

function relationLabel(relation: MaterialGraph['edges'][number], itemId: number) {
  if (relation.type.symmetric || relation.sourceItemId === itemId) return relation.type.forwardName
  return relation.type.reverseName
}

function groupHue(name: string) {
  let hash = 0
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) % 360
  }
  return hash
}

type MaterialGraphCanvasProps = {
  graph: MaterialGraph
  rootItemId: number
  highlightIds?: number[]
  onOpen?: (node: MaterialGraphNode) => void
}

export function MaterialGraphCanvas({ graph, rootItemId, highlightIds = [], onOpen }: MaterialGraphCanvasProps) {
  const points = useMemo(() => materialGraphLayout(graph), [graph])
  const pointById = useMemo(() => new Map(points.map((point) => [point.id, point])), [points])
  const highlighted = useMemo(() => new Set(highlightIds), [highlightIds])
  const showNodeLabels = points.length <= 24
  const showEdgeLabels = graph.edges.length <= 18
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 })
  const dragRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)

  return (
    <svg
      className="material-graph-canvas"
      viewBox="0 0 720 420"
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
              <circle
                cx={point.x}
                cy={point.y}
                r={point.id === rootItemId ? 34 : 28}
                style={{ stroke: `hsl(${groupHue(point.groupName)} 46% 44%)` }}
              />
              {showLabel ? (
                <text x={point.x} y={point.y + 4} textAnchor="middle">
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
