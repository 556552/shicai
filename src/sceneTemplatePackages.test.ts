import { describe, expect, it } from 'vitest'
import {
  BUILT_IN_SCENE_TEMPLATE_PACKAGES,
  nextSceneGroupName,
  normalizeSceneTemplatePackage,
} from './modules/sceneTemplatePackages'

describe('scene template packages', () => {
  it('provides the nine configurable workflow scenes', () => {
    expect(BUILT_IN_SCENE_TEMPLATE_PACKAGES.map((scene) => scene.name)).toEqual([
      '抽签',
      '点名',
      '题库练习',
      '每日阅读',
      '会议议题',
      '菜单选择',
      '内容灵感',
      '记忆卡片',
      '图片灵感墙',
    ])
    for (const scene of BUILT_IN_SCENE_TEMPLATE_PACKAGES) {
      const config = normalizeSceneTemplatePackage(scene.config)
      expect(config?.material.groupName).toBeTruthy()
      expect(config?.random).toBeTypeOf('object')
      expect(config?.display.defaultMode).toBeTruthy()
      expect(config?.import.splitOptions).toBeTypeOf('object')
    }
  })

  it('normalizes imported package content and keeps automation disabled unless explicitly configured', () => {
    const config = normalizeSceneTemplatePackage({
      sceneId: 'portable-scene',
      material: {
        groupName: '  团队灵感  ',
        recommendedItemTypes: ['text', 'invalid'],
        seedItems: [{ title: '选题', text: '内容', tags: ['灵感', '灵感'] }],
      },
      random: { countRequested: 2 },
      display: { presetId: 'knowledge', defaultMode: 'card' },
      import: { splitOptions: { mode: 'heading' } },
      automation: [{ kind: 'generate', patch: { intervalMinutes: 1, generationCount: 20000 } }],
    })

    expect(config?.material.groupName).toBe('团队灵感')
    expect(config?.material.recommendedItemTypes).toEqual(['text'])
    expect(config?.material.seedItems[0].tags).toEqual(['灵感'])
    expect(config?.automation[0]).toEqual({
      kind: 'generate',
      patch: { intervalMinutes: 1, generationCount: 10000 },
    })
    expect(config?.automation[0].patch.enabled).toBeUndefined()
  })

  it('creates a non-conflicting material group name without hard-coded suffixes', () => {
    expect(nextSceneGroupName('点名名单', [{ name: '点名名单' }, { name: '点名名单 2' }])).toBe('点名名单 3')
    expect(nextSceneGroupName('每日阅读', [])).toBe('每日阅读')
  })
})
