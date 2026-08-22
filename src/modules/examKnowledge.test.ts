import { describe, expect, it } from 'vitest'
import {
  EXAM_CATEGORIES,
  EXAM_PUBLICATIONS,
  EXAM_STRATEGIES,
  examEvidenceFor,
  examStrategySearchText,
} from './examKnowledge'

describe('exam encyclopedia knowledge pack', () => {
  it('covers every declared knowledge domain with a substantial, unique strategy catalog', () => {
    expect(EXAM_CATEGORIES).toHaveLength(21)
    expect(EXAM_STRATEGIES.length).toBeGreaterThanOrEqual(100)
    expect(new Set(EXAM_CATEGORIES.map((item) => item.id)).size).toBe(EXAM_CATEGORIES.length)
    expect(new Set(EXAM_STRATEGIES.map((item) => item.id)).size).toBe(EXAM_STRATEGIES.length)
    for (const category of EXAM_CATEGORIES) {
      expect(EXAM_STRATEGIES.filter((item) => item.categoryId === category.id).length).toBeGreaterThanOrEqual(5)
    }
  })

  it('includes the classic methods and myths users are likely to search by name', () => {
    const catalog = EXAM_STRATEGIES.flatMap((item) => [item.title, ...item.aliases]).join(' ').toLocaleLowerCase('zh-CN')
    for (const term of [
      '主动回忆', 'blurting', 'flashcards', 'leitner', 'spaced repetition', '艾宾浩斯', 'interleaving',
      '费曼', 'pomodoro', '康奈尔', 'sq3r', '思维导图', '记忆宫殿', '错题本', '真题', '模考',
      '先易后难', '排除法', 'peel', '箱式呼吸', 'exam wrapper', '第一直觉', '学习风格',
      '倒排计划', '两轮作答', '卡题止损', '延迟重测', '停止做清单', '同时间模考',
      'woop', '合意困难', '精细追问', '双重编码', 'icap', '公式计分', '成长心态',
      '速读', '莫扎特', '一万小时', '脑倾倒', '实施意图', '超纠正',
    ]) expect(catalog).toContain(term.toLocaleLowerCase('zh-CN'))
  })

  it('keeps every strategy actionable, bounded and linked to real source metadata', () => {
    const categoryIds = new Set(EXAM_CATEGORIES.map((item) => item.id))
    const publicationIds = new Set(EXAM_PUBLICATIONS.map((item) => item.id))
    expect(EXAM_PUBLICATIONS.length).toBeGreaterThanOrEqual(30)
    expect(publicationIds.size).toBe(EXAM_PUBLICATIONS.length)
    for (const publication of EXAM_PUBLICATIONS) {
      expect(publication.url).toMatch(/^https:\/\//)
      expect(publication.identifier).toMatch(/^(DOI|PMID)/)
      expect(publication.finding.length).toBeGreaterThan(15)
      expect(publication.limitation.length).toBeGreaterThan(10)
    }
    for (const item of EXAM_STRATEGIES) {
      expect(categoryIds.has(item.categoryId)).toBe(true)
      expect(item.steps.length).toBeGreaterThanOrEqual(3)
      expect(item.boundary.length, item.id).toBeGreaterThan(12)
      expect(item.evidenceIds.length).toBeGreaterThan(0)
      expect(item.evidenceIds.every((id) => publicationIds.has(id))).toBe(true)
      expect(examEvidenceFor(item.id)).toHaveLength(item.evidenceIds.length)
      expect(examStrategySearchText(item)).toContain(item.title.toLocaleLowerCase('zh-CN'))
    }
  })
})
