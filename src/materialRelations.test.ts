import { describe, expect, it } from 'vitest'
import canvasSource from './modules/materialGraphCanvas.tsx?raw'
import customFieldEditorSource from './modules/customFieldValuesEditor.tsx?raw'
import fieldEditorSource from './modules/materialRelationFieldEditor.tsx?raw'
import loaderSource from './modules/materialRelationsStyleLoader.ts?raw'
import { materialGraphLayout } from './modules/materialRelationsPanel'
import type { MaterialGraph } from './modules/materialRelations'
import panelSource from './modules/materialRelationsPanel.tsx?raw'
import summarySource from './modules/materialRelationSummary.tsx?raw'
import workbenchSource from './modules/materialGraphWorkbench.tsx?raw'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const appleSystemStyles = readFileSync(new URL('./styles/apple-system.css', import.meta.url), 'utf8')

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

describe('material relations UI wiring', () => {
  it('loads the stylesheet from a single lazy style loader', () => {
    expect(loaderSource.includes('apple-material-relations.css')).toBe(true)
    expect(loaderSource.startsWith('import ')).toBe(true)
    expect(appleSystemStyles).not.toContain('apple-material-relations.css')

    for (const source of [workbenchSource, fieldEditorSource, summarySource, panelSource]) {
      expect(source).toContain("import './materialRelationsStyleLoader'")
      expect(source).not.toContain('apple-material-relations.css')
    }
  })

  it('keeps graph node colors on design tokens instead of literal recipes', () => {
    expect(canvasSource).not.toMatch(/hsl\(|hsla\(|rgba?\(|#[0-9a-fA-F]{3,8}\b/)
    expect(canvasSource).toContain("stroke={edge.type.color ?? 'var(--apple-text-secondary)'}")
  })

  it('keeps the relation field editor off the authenticated shell static graph', () => {
    expect(customFieldEditorSource).toContain("import('./materialRelationFieldEditor')")
    expect(customFieldEditorSource).not.toMatch(/import\s+\{[^}]*MaterialRelationFieldEditor/)
  })
})
