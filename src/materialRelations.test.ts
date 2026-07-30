import { describe, expect, it } from 'vitest'
import { materialGraphLayout } from './modules/materialRelationsPanel'
import type { MaterialGraph } from './modules/materialRelations'

describe('material graph layout', () => {
  it('keeps the selected material at the center and distributes neighbors', () => {
    const graph: MaterialGraph = {
      rootItemId: 1,
      engine: 'sql',
      configuredEngine: 'sql',
      fallbackReason: null,
      nodes: [
        { id: 1, groupId: 1, groupName: 'A', itemType: 'text', title: 'root', valuePreview: '' },
        { id: 2, groupId: 1, groupName: 'A', itemType: 'text', title: 'left', valuePreview: '' },
        { id: 3, groupId: 1, groupName: 'A', itemType: 'text', title: 'right', valuePreview: '' },
      ],
      edges: [],
    }
    const points = materialGraphLayout(graph, 600, 400)

    expect(points[0]).toMatchObject({ id: 1, x: 300, y: 200 })
    expect(new Set(points.slice(1).map(({ x, y }) => `${x}:${y}`)).size).toBe(2)
  })
})
