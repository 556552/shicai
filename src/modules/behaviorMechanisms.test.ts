import { describe, expect, it } from 'vitest'
import {
  BEHAVIOR_MECHANISM_DISCIPLINES,
  BEHAVIOR_MECHANISM_COVERAGE,
  BEHAVIOR_MECHANISM_DISTINCTIONS,
  BEHAVIOR_MECHANISM_LIBRARY_VERSION,
  BEHAVIOR_MECHANISM_REGISTRY,
  BEHAVIOR_MECHANISMS,
  behaviorMechanismById,
  buildBehaviorMechanismTrainingDraft,
  createBehaviorMechanismRegistry,
  recommendBehaviorMechanisms,
  resolveBehaviorMechanismContext,
  searchBehaviorMechanisms,
  validateBehaviorMechanismPackage,
  type BehaviorMechanismLibraryPackage,
} from './behaviorMechanisms'
import { feedbackTrainingRecords } from './feedbackTraining'
import type { FeedbackEvent } from './feedbackSystem'

const REQUIRED_MECHANISM_IDS = [
  'psychological-suggestion',
  'feedback',
  'reinforcement',
  'conditioning',
  'observational-learning',
  'priming-effect',
  'framing',
  'anchoring',
  'social-norms',
  'authority-persuasion',
  'goal-setting',
  'implementation-intention',
  'self-efficacy',
  'cognitive-dissonance',
  'attribution',
  'self-fulfilling-prophecy',
  'confirmation-bias',
  'habit-design',
  'emotion-regulation',
  'metacognition',
  'motivation-incentives',
  'choice-architecture',
] as const

describe('behavior mechanism core library', () => {
  it('contains every required mechanism with unique, explicit and ethically bounded entries', () => {
    expect(new Set(BEHAVIOR_MECHANISMS.map((entry) => entry.id)).size).toBe(BEHAVIOR_MECHANISMS.length)
    expect(BEHAVIOR_MECHANISMS.length).toBeGreaterThanOrEqual(REQUIRED_MECHANISM_IDS.length)
    expect(REQUIRED_MECHANISM_IDS.every((id) => behaviorMechanismById(id))).toBe(true)
    expect(BEHAVIOR_MECHANISMS.every((entry) => entry.definition && entry.actionTemplate && entry.ethicalBoundary && entry.cautions.length)).toBe(true)
  })

  it('fully represents psychological suggestion disciplines, pathways, types and limitations', () => {
    const entry = behaviorMechanismById('psychological-suggestion')!
    expect(entry.disciplines).toEqual([
      'social-psychology',
      'cognitive-psychology',
      'clinical-psychology',
      'health-psychology',
      'persuasion-studies',
    ])
    expect(entry.whyItWorks.map((item) => item.label)).toEqual(['预期效应', '选择性注意', '意义解释', '行为中介'])
    expect(entry.classificationAxes.flatMap((axis) => axis.options.map((option) => option.label))).toEqual([
      '他人暗示', '自我暗示', '显性暗示', '隐性暗示', '积极暗示', '消极暗示', '权威暗示', '群体暗示',
    ])
    expect(entry.limitations.join(' ')).toContain('不能替代必要的医疗')
    expect(behaviorMechanismById('transparent-suggestion')).toBe(entry)
  })

  it('fully represents feedback domains, functions, classification axes and control loops', () => {
    const entry = behaviorMechanismById('feedback')!
    expect(entry.disciplines).toHaveLength(7)
    expect(entry.whyItWorks.map((item) => item.label)).toEqual(['定位当前状态', '显示目标差距', '指导下一步调整'])
    expect(entry.classificationAxes.map((axis) => axis.label)).toEqual(['内容', '时间', '来源', '形式', '性质', '作用', '控制论回路'])
    expect(entry.classificationAxes.find((axis) => axis.id === 'system-loop')?.options.map((option) => option.label)).toEqual(['正反馈', '负反馈'])
    expect(entry.examples.map((example) => example.description).join(' ')).toContain('得了70分')
    expect(behaviorMechanismById('timely-feedback')).toBe(entry)
  })

  it('keeps reinforcement quadrants, conditioning types and observation factors complete', () => {
    expect(behaviorMechanismById('reinforcement')?.classificationAxes[0].options.map((option) => option.label)).toEqual(['正强化', '负强化', '正惩罚', '负惩罚'])
    expect(behaviorMechanismById('reinforcement')?.examples[0].description).toContain('安全带')
    expect(behaviorMechanismById('conditioning')?.classificationAxes[0].options.map((option) => option.label)).toEqual(['经典条件作用', '操作性条件作用'])
    expect(behaviorMechanismById('observational-learning')?.factors.map((item) => item.label)).toEqual(['榜样相似性', '榜样威望', '榜样行为后果', '行为可复制性'])
  })

  it('provides the complete discipline taxonomy and required misconception distinctions', () => {
    const disciplineLabels = BEHAVIOR_MECHANISM_DISCIPLINES.map((discipline) => discipline.label)
    expect(disciplineLabels).toEqual(expect.arrayContaining(['认知心理学', '社会心理学', '临床心理学', '健康心理学', '教育心理学', '行为经济学', '组织行为学', '控制论与系统科学', '传播与说服研究', '人工智能训练']))
    const distinctionIds = BEHAVIOR_MECHANISM_DISTINCTIONS.map((item) => item.id)
    expect(distinctionIds).toEqual(expect.arrayContaining(['suggestion-vs-deception', 'feedback-vs-evaluation', 'reinforcement-vs-reward', 'negative-reinforcement-vs-punishment', 'suggestion-vs-prophecy', 'correlation-vs-causation', 'positive-feedback-vs-praise']))
  })

  it('uses auditable frameworks to cover all TDF domains and BCTTv1 techniques', () => {
    expect(BEHAVIOR_MECHANISM_COVERAGE).toMatchObject({ alignedMechanisms: 571, alignedRecords: 952, alignedTechniques: 305, alignedTheories: 76, bctGroups: 16, bctTechniques: 93, tdfDomains: 14 })
    expect(BEHAVIOR_MECHANISM_COVERAGE.frameworkIds.every((id) => behaviorMechanismById(id))).toBe(true)
    expect(BEHAVIOR_MECHANISMS.length).toBeGreaterThanOrEqual(78)
  })

  it('provides traceable research sources for every core mechanism', () => {
    expect(BEHAVIOR_MECHANISMS.every((entry) => entry.references.length > 0)).toBe(true)
    expect(BEHAVIOR_MECHANISMS.flatMap((entry) => entry.references).every((reference) => reference.label && reference.url?.startsWith('https://'))).toBe(true)
  })

  it('covers learning, decision, social, developmental and human-system mechanisms', () => {
    expect([
      'retrieval-practice',
      'prospect-theory',
      'psychological-reactance',
      'responsive-caregiving',
      'co-regulation',
      'joint-attention',
      'statistical-learning',
      'automation-bias',
      'trust-calibration',
    ].every((id) => behaviorMechanismById(id))).toBe(true)
    expect(searchBehaviorMechanisms({ query: '婴儿 发球接球' }).map((entry) => entry.id)).toContain('responsive-caregiving')
    expect(searchBehaviorMechanisms({ query: '执行错误 遗漏错误' }).map((entry) => entry.id)).toContain('automation-bias')
  })

  it('preserves the complete external-information-to-identity change loop', () => {
    const loop = behaviorMechanismById('cognitive-behavior-change-loop')!
    expect(loop.classificationAxes[0].options.map((item) => item.label)).toEqual([
      '外部信息', '注意与解释', '预期与信念', '情绪与动机', '采取行动', '获得结果', '接收反馈', '归因与认知修正', '习惯、能力与身份沉淀',
    ])
    expect(loop.factors.map((item) => item.label)).toContain('发展水平')
  })

  it('represents infant learning through responsive interaction instead of adult-style reasoning', () => {
    const caregiving = behaviorMechanismById('responsive-caregiving')!
    expect(caregiving.whyItWorks.map((item) => item.label)).toEqual(['回应的偶联性', '语言映射', '共同调节'])
    expect(caregiving.relatedMechanismIds).toEqual(expect.arrayContaining(['co-regulation', 'joint-attention', 'statistical-learning', 'attachment-expectations']))
    expect(caregiving.misconceptionIds).toContain('infant-learning-vs-instruction')
  })

  it('keeps BCT identifiers and labels complete inside all 16 taxonomy groups', () => {
    const taxonomy = behaviorMechanismById('behavior-change-technique-taxonomy')!
    const techniques = taxonomy.classificationAxes.flatMap((axis) => axis.options)
    expect(new Set(techniques.map((item) => item.id)).size).toBe(93)
    expect(techniques.map((item) => item.label)).toEqual(expect.arrayContaining(['目标设定（行为）', '自我监测行为', '暴露', '习惯形成', '可信来源', '自我对话', '替代性后果']))
  })

  it('searches definitions, aliases, examples, classifications and linked distinctions', () => {
    expect(searchBehaviorMechanisms({ query: '负强化' }).map((entry) => entry.id)).toContain('reinforcement')
    expect(searchBehaviorMechanisms({ query: '表扬' }).map((entry) => entry.id)).toContain('feedback')
    expect(searchBehaviorMechanisms({ query: '90%成功率' }).map((entry) => entry.id)).toContain('framing')
    expect(searchBehaviorMechanisms({ query: '今天不顺' }).map((entry) => entry.id)).toEqual(expect.arrayContaining(['psychological-suggestion', 'confirmation-bias']))
  })

  it('ranks mechanisms by goal, stage and context while respecting domain filters', () => {
    const matches = recommendBehaviorMechanisms({ context: 'learning', domain: 'self-regulation', goal: 'learn', stage: 'outcome' })
    expect(matches[0].mechanism.id).toBe('metacognition')
    expect(matches.every((match) => match.mechanism.domain === 'self-regulation')).toBe(true)
    expect(matches[0].reasons).toContain('匹配“促进学习”')
  })

  it('resolves directory navigation to a context supported by the mechanism', () => {
    expect(resolveBehaviorMechanismContext(behaviorMechanismById('social-norms')!, 'life')).toBe('work')
    expect(resolveBehaviorMechanismContext(behaviorMechanismById('goal-setting')!, 'life')).toBe('life')
  })

  it('builds an auditable versioned training draft with the selected mechanism and stop rule', () => {
    const entry = behaviorMechanismById('implementation-intention')!
    const draft = buildBehaviorMechanismTrainingDraft(entry, {
      context: 'work',
      obstacle: '下午容易拖延',
      successCriterion: '连续三天在两点前开始十分钟',
      target: '下午两点开始写报告',
    })
    expect(draft).toMatchObject({ context: 'work', mechanismId: 'implementation-intention', mechanismVersion: BEHAVIOR_MECHANISM_LIBRARY_VERSION, signal: '下午容易拖延' })
    expect(draft.prediction).toContain('如果出现可观察情境X')
    expect(draft.stopCondition).toContain('立即停止并复盘')
  })

  it('preserves mechanism identity and package version in derived training records', () => {
    const event: FeedbackEvent = {
      context: 'work',
      createdAt: '2026-08-11T08:00:00.000Z',
      id: 'mechanism-training-event',
      label: '反馈训练 · 行动前预测',
      loopId: 'mechanism-training-loop',
      meta: {
        confidence: 65,
        goal: '验证实施意图',
        mechanismId: 'implementation-intention',
        mechanismVersion: BEHAVIOR_MECHANISM_LIBRARY_VERSION,
        schemaVersion: 2,
        successCriterion: '完成一次',
        training: true,
        trainingStage: 'prediction',
      },
      note: '如果出现情境X，我就执行行为Y',
      phase: 'intent',
      source: 'explicit',
      value: 'predicted',
    }
    expect(feedbackTrainingRecords([event])[0]).toMatchObject({
      mechanismId: 'implementation-intention',
      mechanismVersion: BEHAVIOR_MECHANISM_LIBRARY_VERSION,
    })
  })
})

describe('behavior mechanism package extensibility', () => {
  const core = BEHAVIOR_MECHANISM_REGISTRY.packages[0]
  const extension: BehaviorMechanismLibraryPackage = {
    id: 'organization.example',
    namespace: 'organization',
    name: '组织扩展示例',
    description: '验证扩展包可以复用核心学科并增加机制。',
    locale: 'zh-CN',
    version: '1.0.0',
    updatedAt: '2026-08-11',
    disciplines: [],
    distinctions: [],
    mechanisms: [{
      ...behaviorMechanismById('goal-setting')!,
      id: 'organization:team-goal-review',
      label: '团队目标复核',
      aliases: [],
      legacyIds: [],
      misconceptionIds: [],
      references: [],
      relatedMechanismIds: ['goal-setting', 'feedback'],
    }],
  }

  it('loads namespaced extensions without changing the core package', () => {
    const registry = createBehaviorMechanismRegistry([core, extension])
    expect(registry.mechanisms).toHaveLength(BEHAVIOR_MECHANISMS.length + 1)
    expect(registry.mechanismById.get('organization:team-goal-review')?.label).toBe('团队目标复核')
    expect(registry.mechanismById.get('goal-setting')?.label).toBe('目标设定')
  })

  it('preserves the extension package version in generated training drafts', () => {
    const registry = createBehaviorMechanismRegistry([core, extension])
    const entry = registry.mechanismById.get('organization:team-goal-review')!
    const draft = buildBehaviorMechanismTrainingDraft(entry, {
      context: 'work',
      successCriterion: '完成一次复核',
      target: '复核团队目标',
    }, registry)
    expect(draft.mechanismVersion).toBe('1.0.0')
  })

  it('rejects extensions that do not use their namespace', () => {
    const invalid = { ...extension, mechanisms: [{ ...extension.mechanisms[0], id: 'team-goal-review' }] }
    expect(validateBehaviorMechanismPackage(invalid, new Set(BEHAVIOR_MECHANISM_DISCIPLINES.map((item) => item.id)))).toMatchObject({ valid: false })
  })

  it('requires extension disciplines and legacy aliases to remain namespaced', () => {
    const discipline = { description: '团队协作扩展领域。', group: 'management' as const, id: 'team-dynamics', label: '团队动力' }
    const invalid = {
      ...extension,
      disciplines: [discipline],
      mechanisms: [{ ...extension.mechanisms[0], disciplines: [discipline.id], legacyIds: ['legacy-team-goal-review'] }],
    }
    const result = validateBehaviorMechanismPackage(invalid, new Set(BEHAVIOR_MECHANISM_DISCIPLINES.map((item) => item.id)))
    expect(result.valid).toBe(false)
    expect(result.errors.join(' ')).toContain('扩展学科必须使用命名空间')
    expect(result.errors.join(' ')).toContain('扩展机制历史 ID 必须使用命名空间')
  })

  it('rejects duplicate classification option IDs before rendering unstable keys', () => {
    const invalid = {
      ...extension,
      mechanisms: [{
        ...extension.mechanisms[0],
        classificationAxes: [{
          id: 'review-mode',
          label: '复核方式',
          options: [
            { detail: '个人复核。', id: 'individual', label: '个人' },
            { detail: '同伴复核。', id: 'individual', label: '同伴' },
          ],
        }],
      }],
    }
    const result = validateBehaviorMechanismPackage(invalid, new Set(BEHAVIOR_MECHANISM_DISCIPLINES.map((item) => item.id)))
    expect(result.valid).toBe(false)
    expect(result.errors.join(' ')).toContain('机制分类选项重复')
  })
})
