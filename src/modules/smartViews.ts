export type SmartViewMatchMode = 'all' | 'any'
export type SmartViewField =
  | 'created_at'
  | 'last_used_at'
  | 'miss_rounds'
  | 'weight'
  | 'tags'
  | 'ocr_review'
  | 'favorite'
  | 'reviewed'
  | 'reading_status'
  | 'learning_score'
  | 'learning_attempts'
  | 'learning_error'
  | 'learning_last_at'
  | 'source'
  | 'item_type'
  | 'relation'
export type SmartViewOperator =
  | 'within_days'
  | 'older_than_days'
  | 'unused_days'
  | 'used_within_days'
  | 'never'
  | 'gte'
  | 'gt'
  | 'lte'
  | 'lt'
  | 'eq'
  | 'contains_any'
  | 'contains_all'
  | 'excludes'
  | 'is'
  | 'contains'
  | 'in'
  | 'exists'
  | 'type_is'
  | 'related_to'

export type SmartViewCondition = {
  field: SmartViewField
  operator: SmartViewOperator
  value: number | boolean | string | string[]
}

export type SmartViewRule = {
  version: 1
  match: SmartViewMatchMode
  groupIds: number[]
  conditions: SmartViewCondition[]
}

export type SmartView = {
  id: number
  name: string
  description: string
  rule: SmartViewRule
  itemCount: number
  createdAt: string
  updatedAt: string
}

export type SmartViewDraft = Pick<SmartView, 'name' | 'description' | 'rule'> & { id?: number | null }

export type SmartViewPreviewItem = {
  id: number
  groupId: number
  groupName: string
  itemType: string
  title: string | null
  value: string
  weight: number
  hitCount: number
  missRounds: number
  lastUsedAt: string | null
  createdAt: string
}

export type SmartViewPreview = {
  total: number
  samples: SmartViewPreviewItem[]
}

export const SMART_VIEW_FIELD_OPTIONS: Array<{ value: SmartViewField; label: string }> = [
  { value: 'created_at', label: '加入时间' },
  { value: 'last_used_at', label: '最近使用' },
  { value: 'miss_rounds', label: '连续未抽中' },
  { value: 'weight', label: '权重' },
  { value: 'tags', label: '标签' },
  { value: 'ocr_review', label: 'OCR 校对' },
  { value: 'favorite', label: '收藏状态' },
  { value: 'reviewed', label: '复习状态' },
  { value: 'reading_status', label: '阅读状态' },
  { value: 'learning_score', label: '学习表现' },
  { value: 'learning_attempts', label: '学习次数' },
  { value: 'learning_error', label: '学习错因' },
  { value: 'learning_last_at', label: '最近学习' },
  { value: 'source', label: '文件或网址来源' },
  { value: 'item_type', label: '素材类型' },
  { value: 'relation', label: '素材关系' },
]

const OPERATOR_OPTIONS: Record<SmartViewField, Array<{ value: SmartViewOperator; label: string }>> = {
  created_at: [
    { value: 'within_days', label: '最近 N 天' },
    { value: 'older_than_days', label: '早于 N 天' },
  ],
  last_used_at: [
    { value: 'unused_days', label: '超过 N 天未使用' },
    { value: 'used_within_days', label: '最近 N 天使用过' },
    { value: 'never', label: '从未使用' },
  ],
  miss_rounds: [
    { value: 'gte', label: '大于等于' },
    { value: 'lte', label: '小于等于' },
  ],
  weight: [
    { value: 'gt', label: '大于' },
    { value: 'gte', label: '大于等于' },
    { value: 'eq', label: '等于' },
    { value: 'lte', label: '小于等于' },
    { value: 'lt', label: '小于' },
  ],
  tags: [
    { value: 'contains_any', label: '包含任一' },
    { value: 'contains_all', label: '包含全部' },
    { value: 'excludes', label: '不包含' },
  ],
  ocr_review: [{ value: 'is', label: '状态为' }],
  favorite: [{ value: 'is', label: '状态为' }],
  reviewed: [{ value: 'is', label: '状态为' }],
  reading_status: [{ value: 'is', label: '状态为' }],
  learning_score: [
    { value: 'gte', label: '大于等于' },
    { value: 'lte', label: '小于等于' },
  ],
  learning_attempts: [
    { value: 'gte', label: '大于等于' },
    { value: 'lte', label: '小于等于' },
  ],
  learning_error: [{ value: 'is', label: '错因为' }],
  learning_last_at: [
    { value: 'unused_days', label: '超过 N 天未学习' },
    { value: 'used_within_days', label: '最近 N 天学习过' },
    { value: 'never', label: '从未学习' },
  ],
  source: [{ value: 'contains', label: '包含' }],
  item_type: [{ value: 'in', label: '类型属于' }],
  relation: [
    { value: 'exists', label: '是否已建立关系' },
    { value: 'type_is', label: '包含关系类型' },
    { value: 'related_to', label: '关联到素材 ID' },
  ],
}

export function smartViewOperatorOptions(field: SmartViewField) {
  return OPERATOR_OPTIONS[field]
}

export function defaultSmartViewCondition(field: SmartViewField = 'created_at'): SmartViewCondition {
  const defaults: Record<SmartViewField, SmartViewCondition['value']> = {
    created_at: 7,
    last_used_at: 30,
    miss_rounds: 10,
    weight: 5,
    tags: [],
    ocr_review: true,
    favorite: true,
    reviewed: false,
    reading_status: 'unread',
    learning_score: 60,
    learning_attempts: 3,
    learning_error: 'concept',
    learning_last_at: 7,
    source: '',
    item_type: ['text'],
    relation: true,
  }
  return { field, operator: OPERATOR_OPTIONS[field][0].value, value: defaults[field] }
}

export function emptySmartViewDraft(): SmartViewDraft {
  return {
    name: '',
    description: '',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [defaultSmartViewCondition()] },
  }
}

export const SMART_VIEW_RECIPES: Array<{ name: string; description: string; rule: SmartViewRule }> = [
  {
    name: '待读长文',
    description: '自动包含尚未开始阅读的长文素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'reading_status', operator: 'is', value: 'unread' }] },
  },
  {
    name: '继续阅读',
    description: '自动包含已有阅读进度但尚未完成的素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'reading_status', operator: 'is', value: 'reading' }] },
  },
  {
    name: '已读资料',
    description: '自动包含已经完成阅读的素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'reading_status', operator: 'is', value: 'read' }] },
  },
  {
    name: '最近七天加入',
    description: '自动包含最近 7 天新增的可用素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'created_at', operator: 'within_days', value: 7 }] },
  },
  {
    name: '未使用超过三十天',
    description: '包含最近一次使用距今超过 30 天，或加入已超过 30 天但从未使用的素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'last_used_at', operator: 'unused_days', value: 30 }] },
  },
  {
    name: '权重大于 5',
    description: '自动跟踪高权重素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'weight', operator: 'gt', value: 5 }] },
  },
  {
    name: 'OCR 待校对',
    description: '包含 OCR 元数据或正式标签标记为待校对的素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'ocr_review', operator: 'is', value: true }] },
  },
  {
    name: '长期未抽中',
    description: '连续 10 轮未抽中的素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'miss_rounds', operator: 'gte', value: 10 }] },
  },
  {
    name: '收藏但未复习',
    description: '收藏且最近一次生成结果尚未完成复习的素材',
    rule: {
      version: 1,
      match: 'all',
      groupIds: [],
      conditions: [
        { field: 'favorite', operator: 'is', value: true },
        { field: 'reviewed', operator: 'is', value: false },
      ],
    },
  },
  {
    name: '学习薄弱项',
    description: '学习平均表现低于 60% 且已经尝试过的素材',
    rule: {
      version: 1,
      match: 'all',
      groupIds: [],
      conditions: [
        { field: 'learning_attempts', operator: 'gte', value: 1 },
        { field: 'learning_score', operator: 'lte', value: 60 },
      ],
    },
  },
  {
    name: '长期未学习',
    description: '超过 30 天未学习，或从未进入学习会话的素材',
    rule: { version: 1, match: 'all', groupIds: [], conditions: [{ field: 'learning_last_at', operator: 'unused_days', value: 30 }] },
  },
]

export function cloneSmartViewDraft(source: SmartViewDraft): SmartViewDraft {
  return {
    ...source,
    rule: {
      ...source.rule,
      groupIds: [...source.rule.groupIds],
      conditions: source.rule.conditions.map((condition) => ({
        ...condition,
        value: Array.isArray(condition.value) ? [...condition.value] : condition.value,
      })),
    },
  }
}
