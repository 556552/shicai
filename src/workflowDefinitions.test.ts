import { describe, expect, it } from 'vitest'
import { BUILT_IN_SCENE_TEMPLATE_PACKAGES } from './modules/sceneTemplatePackages'
import {
  WORKFLOW_DEFINITIONS,
  parseWorkflowContent,
  workflowDefinition,
  workflowSampleItems,
} from './modules/workflowDefinitions'

describe('workflow definitions', () => {
  it('fronts every built-in scene package without duplicating business configuration', () => {
    expect(WORKFLOW_DEFINITIONS.map((definition) => definition.id))
      .toEqual(BUILT_IN_SCENE_TEMPLATE_PACKAGES.map((scene) => scene.id))
    for (const definition of WORKFLOW_DEFINITIONS) {
      const scene = BUILT_IN_SCENE_TEMPLATE_PACKAGES.find((entry) => entry.id === definition.id)
      expect(definition.config).toBe(scene?.config)
      expect(definition.promise).not.toHaveLength(0)
      expect(definition.nextAction).toMatch(/^(generator|import|memory|materials)$/)
    }
  })

  it('turns line and block input into bounded workflow material items', () => {
    const rollCall = workflowDefinition('roll-call')
    const questions = workflowDefinition('question-practice')
    expect(rollCall && parseWorkflowContent(rollCall, '李明\n\n王芳')).toEqual([
      { title: '李明', text: '李明', tags: ['点名'] },
      { title: '王芳', text: '王芳', tags: ['点名'] },
    ])
    expect(questions && parseWorkflowContent(questions, '第一题\n答案 A\n\n第二题\n答案 B')).toEqual([
      { title: '第一题', text: '第一题\n答案 A', tags: ['题库练习'] },
      { title: '第二题', text: '第二题\n答案 B', tags: ['题库练习'] },
    ])
  })

  it('uses scene samples as immutable install drafts and keeps automation as suggestions', () => {
    const reading = workflowDefinition('daily-reading')
    expect(reading).not.toBeNull()
    const samples = workflowSampleItems(reading!)
    expect(samples).toEqual(reading!.config.material.seedItems)
    expect(samples).not.toBe(reading!.config.material.seedItems)
    expect(reading!.config.automation[0]?.kind).toBe('generate')
  })
})
