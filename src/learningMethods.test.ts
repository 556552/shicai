import { describe, expect, it } from 'vitest'
import {
  BUILT_IN_LEARNING_METHODS,
  learningMethodNameKey,
  learningMethodFromTemplate,
  recommendLearningMethod,
} from './modules/learningMethods'
import {
  LEARNING_METHOD_CATALOG,
  LEARNING_METHOD_CATALOG_NAMES,
} from './modules/learningMethodCatalog'
import type { ConfigTemplate } from './modules/configTemplateTypes'

describe('learning methods', () => {
  it('keeps every built-in method executable and uniquely addressable', () => {
    const ids = BUILT_IN_LEARNING_METHODS.map((method) => method.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(BUILT_IN_LEARNING_METHODS.length).toBeGreaterThanOrEqual(238)
    for (const method of BUILT_IN_LEARNING_METHODS) {
      expect(method.steps.length).toBeGreaterThanOrEqual(3)
      expect(new Set(method.steps.map((step) => step.key)).size).toBe(method.steps.length)
      expect(method.defaultMinutes).toBeGreaterThan(0)
    }
  })

  it('keeps the complete useful-method catalog executable and discoverable without duplicate cards', () => {
    expect(LEARNING_METHOD_CATALOG).toHaveLength(238)
    expect(LEARNING_METHOD_CATALOG_NAMES).toEqual(expect.arrayContaining([
      '记忆宫殿／地点法',
      '同伴教学 Peer Instruction',
      '跟读 Shadowing',
      '橡皮鸭调试',
      '番茄工作法',
    ]))
    expect(LEARNING_METHOD_CATALOG.some((method) => method.evidence === 'conditional')).toBe(true)
    expect(LEARNING_METHOD_CATALOG.every((method) => method.steps.length >= 3)).toBe(true)
    const visibleKeys = BUILT_IN_LEARNING_METHODS.map((method) => learningMethodNameKey(method.name))
    expect(new Set(visibleKeys).size).toBe(visibleKeys.length)
  })

  it('loads portable learning templates without trusting malformed steps', () => {
    const template: ConfigTemplate = {
      id: 8,
      templateType: 'learning',
      name: '我的解释法',
      description: '先解释，再比较。',
      config: {
        id: 'my-explanation',
        category: 'understanding',
        defaultGoal: 'understand',
        defaultMinutes: 12,
        steps: [
          { key: 'explain', action: 'explain', title: '先解释', prompt: '用自己的话说明。' },
          { key: 'compare', action: 'compare', title: '再比较', prompt: '与来源对照。' },
          { key: 'invalid', action: 'unknown', title: '无效步骤' },
        ],
      },
      sourceGroupId: null,
      createdAt: null,
      updatedAt: null,
    }
    expect(learningMethodFromTemplate(template)).toMatchObject({
      id: 'my-explanation',
      name: '我的解释法',
      defaultMinutes: 12,
      steps: [
        { key: 'explain', action: 'explain' },
        { key: 'compare', action: 'compare' },
      ],
    })
  })

  it('recommends an explainable method from content and goal', () => {
    expect(recommendLearningMethod({
      goal: 'understand',
      sourceType: 'reading',
      sourceTitle: '经济学章节',
    })).toMatchObject({ methodId: 'sq3r' })
    expect(recommendLearningMethod({
      goal: 'solve',
      sourceType: 'material',
      sourceTitle: '二次函数错题',
      hasWeakErrors: true,
    })).toMatchObject({ methodId: 'error-review' })
    expect(recommendLearningMethod({
      goal: 'create',
      sourceType: 'manual',
      sourceTitle: '设计一个作品',
    })).toMatchObject({ methodId: 'project-based' })
  })
})
