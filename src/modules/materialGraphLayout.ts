import type { MaterialGraph, MaterialGraphNode } from './materialRelations'

export type MaterialGraphPoint = MaterialGraphNode & { x: number; y: number }

/** 纯布局计算与 React 组件分离，测试和其他视图可复用且不影响热更新边界。 */
export function materialGraphLayout(graph: MaterialGraph, width = 720, height = 420): MaterialGraphPoint[] {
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
