import { describe, expect, it } from 'vitest'
import { normalizeCustomExamKnowledge } from './examKnowledgeStore'

describe('custom exam knowledge store', () => {
  it('keeps valid user knowledge safe and searchable while rejecting malformed entries', () => {
    const items = normalizeCustomExamKnowledge({
      version: 1,
      items: [
        {
          id: 'custom-note-1',
          title: '  我的考场检查表  ',
          summary: '进入考场前核对必要物品和流程。',
          categoryId: 'simulation',
          steps: [' 核对证件 ', '核对证件', '检查时间'],
          aliases: ['个人清单'],
          keywords: ['考场'],
          formats: ['通用', '无效形式'],
          sourceNote: '学校考务通知',
          createdAt: '2026-08-11T00:00:00.000Z',
          updatedAt: '2026-08-11T01:00:00.000Z',
        },
        { id: 'custom-invalid', title: '', categoryId: 'unknown', steps: [] },
      ],
    })

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      evidenceIds: [],
      evidenceLevel: 'limited',
      formats: ['通用'],
      origin: 'custom',
      sourceNote: '学校考务通知',
      steps: ['核对证件', '检查时间'],
      title: '我的考场检查表',
    })
  })
})
