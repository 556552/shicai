import { createSeededRandom } from './seededRandom.mjs'
import { COMPETITION_GIVEN_NAMES, COMPETITION_SURNAMES, competitionNamePool } from './competitionNames.mjs'

export const COMPETITION_MODEL_VERSION = 'competition-factor-v2'
// 人数包含用户本人，完整生成最多 5,000 名对手。
export const COMPETITION_EXACT_LIMIT = 5_001
export const COMPETITION_SAMPLE_LIMIT = 4_000

const SCORE_SCALE = 1_000
const SCOPES = new Set(['class', 'school', 'city', 'province', 'national', 'custom'])

// 中文注释：级别仅决定场景规模，默认人群中心保持一致，不假设全国考生一定比班级更强。
export const COMPETITION_PRESETS = [
  { scope: 'class', label: '班级', size: 60, meanRate: 0.65, spread: 0.15, ageMin: 16, ageMax: 18, occupations: ['学生'] },
  { scope: 'school', label: '学校', size: 1_200, meanRate: 0.65, spread: 0.15, ageMin: 16, ageMax: 18, occupations: ['学生'] },
  { scope: 'city', label: '市级', size: 50_000, meanRate: 0.65, spread: 0.15, ageMin: 16, ageMax: 18, occupations: ['学生'] },
  { scope: 'province', label: '省级', size: 500_000, meanRate: 0.65, spread: 0.15, ageMin: 16, ageMax: 18, occupations: ['学生'] },
  { scope: 'national', label: '全国', size: 5_000_000, meanRate: 0.65, spread: 0.15, ageMin: 16, ageMax: 18, occupations: ['学生'] },
  { scope: 'custom', label: '自定义', size: 100, meanRate: 0.65, spread: 0.15, ageMin: 18, ageMax: 60, occupations: ['学生', '教师', '工程师', '医护人员', '职员', '自由职业者'] },
]

export const DEFAULT_COMPETITION_INPUT = {
  title: '我的模拟考试',
  seed: 'competition-default',
  totalOnly: false,
  sections: [
    { id: 'section-1', name: '第一部分', maxScore: 30, score: 24, step: 1 },
    { id: 'section-2', name: '第二部分', maxScore: 30, score: 18, step: 1 },
    { id: 'section-3', name: '第三部分', maxScore: 40, score: 28, step: 1 },
  ],
  population: {
    ...COMPETITION_PRESETS[0], correlation: 0.6, volatility: 0.04, femaleRatio: 0.5,
    surnames: COMPETITION_SURNAMES, givenNames: COMPETITION_GIVEN_NAMES,
  },
}

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}格式不正确`)
  return value
}

function text(value, label, maxLength, fallback) {
  const candidate = value === undefined && fallback !== undefined ? fallback : value
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.length > maxLength) {
    throw new Error(`${label}须为 1–${maxLength} 个字符`)
  }
  return candidate.trim()
}

function number(value, label, min, max, fallback) {
  const candidate = value === undefined ? fallback : value
  if ((typeof candidate !== 'number' && typeof candidate !== 'string')
    || (typeof candidate === 'string' && !candidate.trim())) throw new Error(`${label}必须是有效数字`)
  const result = Number(candidate)
  if (!Number.isFinite(result) || result < min || result > max) throw new Error(`${label}须在 ${min}–${max} 之间`)
  return result
}

function integer(value, label, min, max, fallback) {
  const result = number(value, label, min, max, fallback)
  if (!Number.isInteger(result)) throw new Error(`${label}必须是整数`)
  return result
}

function scoreUnits(value, label, min = 0) {
  const result = number(value, label, min, 1_000_000)
  const units = Math.round(result * SCORE_SCALE)
  if (Math.abs(result * SCORE_SCALE - units) > 0.000001) throw new Error(`${label}最多支持三位小数`)
  return units
}

function words(value, label, fallback, maxLength = 40) {
  const list = value === undefined ? fallback : value
  if (!Array.isArray(list) || !list.length || list.length > 200) throw new Error(`${label}须包含 1–200 项`)
  return [...new Set(list.map((item) => text(item, label, maxLength)))].sort()
}

export function normalizeCompetitionInput(raw = DEFAULT_COMPETITION_INPUT) {
  const source = record(raw, '模拟输入')
  const sections = source.sections
  if (!Array.isArray(sections) || !sections.length || sections.length > 16) throw new Error('成绩须包含 1–16 个部分')
  if (source.totalOnly !== undefined && typeof source.totalOnly !== 'boolean') throw new Error('仅总分模式必须是布尔值')
  const totalOnly = source.totalOnly ?? false
  if (totalOnly && sections.length !== 1) throw new Error('仅总分模式须且只能包含一个总分项目')
  const ids = new Set()
  const normalizedSections = sections.map((item, index) => {
    const section = record(item, '分部成绩')
    const id = text(section.id, '分部标识', 64)
    // 中文注释：结果按稳定 ID 索引，禁止可污染对象原型的键与重复标识。
    if (['__proto__', 'constructor', 'prototype'].includes(id) || ids.has(id)) throw new Error('分部标识重复或不可用')
    ids.add(id)
    const maxUnits = scoreUnits(section.maxScore, '分部满分', 0.001)
    const units = scoreUnits(section.score, '分部得分')
    const stepUnits = scoreUnits(section.step, '计分步长', 0.001)
    if (units > maxUnits || maxUnits % stepUnits || units % stepUnits) throw new Error('得分不能超过满分，且得分与满分必须符合计分步长')
    return {
      id, name: text(section.name, '分部名称', 80, `第 ${index + 1} 部分`),
      maxScore: maxUnits / SCORE_SCALE, score: units / SCORE_SCALE, step: stepUnits / SCORE_SCALE,
      ...(section.meanRate === undefined ? {} : { meanRate: number(section.meanRate, '分部基准得分率', 0, 1) }),
    }
  })
  const population = record(source.population ?? {}, '群体配置')
  const scope = population.scope ?? 'class'
  if (!SCOPES.has(scope)) throw new Error('模拟榜单级别不正确')
  const preset = COMPETITION_PRESETS.find((item) => item.scope === scope)
  const ageMin = integer(population.ageMin, '最小年龄', 0, 120, preset.ageMin)
  const ageMax = integer(population.ageMax, '最大年龄', 0, 120, preset.ageMax)
  if (ageMin > ageMax) throw new Error('最小年龄不能超过最大年龄')
  return {
    title: text(source.title, '考试名称', 160, DEFAULT_COMPETITION_INPUT.title),
    seed: text(source.seed, '随机种子', 160, DEFAULT_COMPETITION_INPUT.seed),
    totalOnly, sections: normalizedSections,
    population: {
      scope, size: integer(population.size, '群体总人数', 2, 100_000_000, preset.size),
      meanRate: number(population.meanRate, '群体基准得分率', 0, 1, preset.meanRate),
      spread: number(population.spread, '群体离散度', 0, 1, preset.spread),
      correlation: number(population.correlation, '分部关联度', 0, 1, 0.6),
      volatility: number(population.volatility, '考试波动', 0, 1, 0.04),
      ageMin, ageMax, femaleRatio: number(population.femaleRatio, '女性比例', 0, 1, 0.5),
      occupations: words(population.occupations, '职业列表', preset.occupations, 80),
      surnames: words(population.surnames, '姓氏列表', COMPETITION_SURNAMES, 16),
      givenNames: words(population.givenNames, '名字列表', COMPETITION_GIVEN_NAMES, 24),
    },
  }
}

function normal(random) {
  // 中文注释：避免 log(0)，不同身份字段和成绩采用独立随机流，新增资料不扰动分数。
  return Math.sqrt(-2 * Math.log(Math.max(random(), 1 / 0x100000000))) * Math.cos(2 * Math.PI * random())
}

function round(value, places = 3) {
  const scale = 10 ** places
  return Math.round(value * scale) / scale
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function rankSummary(values, score, populationSize, exact) {
  let greater = 0
  let lower = 0
  let tied = 0
  for (const value of values) {
    if (value > score) greater += 1
    else if (value < score) lower += 1
    else tied += 1
  }
  const opponents = populationSize - 1
  const rank = 1 + (exact ? greater : Math.round(greater / values.length * opponents))
  let interval = [rank, rank]
  if (!exact) {
    // 中文注释：95% Wilson 区间仅描述代表样本的抽样误差，不代表模型符合真实地区人群。
    const probability = greater / values.length
    const squaredZ = 1.959963984540054 ** 2
    const denominator = 1 + squaredZ / values.length
    const center = (probability + squaredZ / (2 * values.length)) / denominator
    const margin = Math.sqrt(probability * (1 - probability) / values.length + squaredZ / (4 * values.length ** 2))
      * Math.sqrt(squaredZ) / denominator
    interval = [Math.max(1, 1 + Math.floor((center - margin) * opponents)), Math.min(populationSize, 1 + Math.ceil((center + margin) * opponents))]
  }
  return {
    rank, interval, ties: exact ? tied : Math.round(tied / values.length * opponents),
    percentile: round(lower / values.length * 100, 2),
  }
}

function createOpponent(input, index, name) {
  const { population, seed } = input
  const identity = (field) => createSeededRandom(`${seed}:identity:${index}:${field}`)
  const choose = (items, field) => items[Math.floor(identity(field)() * items.length)]
  const performance = createSeededRandom(`${seed}:performance:${index}`)
  const general = normal(performance)
  const day = normal(performance)
  const sectionScores = Object.create(null)
  let totalUnits = 0
  for (const section of input.sections) {
    const sectionRandom = createSeededRandom(`${seed}:performance:${index}:section:${section.id}`)
    const ability = Math.sqrt(population.correlation) * general + Math.sqrt(1 - population.correlation) * normal(sectionRandom)
    const fluctuation = (day + normal(sectionRandom)) / Math.SQRT2
    const rate = Math.max(0, Math.min(1, (section.meanRate ?? population.meanRate)
      + population.spread * ability + population.volatility * fluctuation))
    const maxUnits = Math.round(section.maxScore * SCORE_SCALE)
    const stepUnits = Math.round(section.step * SCORE_SCALE)
    const units = Math.round(rate * (maxUnits / stepUnits)) * stepUnits
    sectionScores[section.id] = units / SCORE_SCALE
    totalUnits += units
  }
  return {
    id: `opponent-${index + 1}`, name,
    gender: identity('gender')() < population.femaleRatio ? '女' : '男',
    age: population.ageMin + Math.floor(identity('age')() * (population.ageMax - population.ageMin + 1)),
    occupation: choose(population.occupations, 'occupation'), total: totalUnits / SCORE_SCALE,
    rank: 0, sectionScores,
  }
}

export function generateCompetition(raw) {
  const input = normalizeCompetitionInput(raw)
  const exact = input.population.size <= COMPETITION_EXACT_LIMIT
  const sampleSize = exact ? input.population.size - 1 : Math.min(COMPETITION_SAMPLE_LIMIT, input.population.size - 1)
  const names = competitionNamePool(input.population)
  const nameRandom = createSeededRandom(`${input.seed}:identity:names`)
  const opponents = Array.from({ length: sampleSize }, (_, index) => {
    // 中文注释：姓名池足够时使用部分洗牌无放回抽取，避免仅扩充词条仍随机撞名。
    // 自定义姓名池耗尽后才复用；姓名随机流与成绩、性别、年龄和职业完全独立。
    const offset = index % names.length
    const selected = offset + Math.floor(nameRandom() * (names.length - offset))
    const name = names[selected]
    names[selected] = names[offset]
    names[offset] = name
    return createOpponent(input, index, name)
  })
  return summarizeCompetition(input, opponents)
}

// 中文注释：排名与诊断复用同一份纯计算，连续轮次只替换成绩，不重新生成人物。
export function summarizeCompetition(raw, candidates, { exact = raw.population.size <= COMPETITION_EXACT_LIMIT, modelVersion = COMPETITION_MODEL_VERSION } = {}) {
  const input = normalizeCompetitionInput(raw)
  const opponents = candidates.map((opponent) => ({ ...opponent, sectionScores: { ...opponent.sectionScores } }))
    .sort((left, right) => right.total - left.total || left.id.localeCompare(right.id, 'en'))
  const sampleSize = opponents.length
  const userTotal = input.sections.reduce((sum, section) => sum + Math.round(section.score * SCORE_SCALE), 0) / SCORE_SCALE
  const maxTotal = input.sections.reduce((sum, section) => sum + Math.round(section.maxScore * SCORE_SCALE), 0) / SCORE_SCALE
  let tiedRank = 1
  for (let index = 0; index < opponents.length; index += 1) {
    if (!index || opponents[index].total !== opponents[index - 1].total) tiedRank = index + 1
    opponents[index].rank = tiedRank + (userTotal > opponents[index].total ? 1 : 0)
  }
  const totals = opponents.map((opponent) => opponent.total)
  const summary = rankSummary(totals, userTotal, input.population.size, exact)
  const peers = [...opponents].sort((left, right) => Math.abs(left.total - userTotal) - Math.abs(right.total - userTotal))
    .slice(0, Math.min(30, opponents.length))
  const sections = input.totalOnly ? [] : input.sections.map((section) => {
    const values = opponents.map((opponent) => opponent.sectionScores[section.id])
    const sectionSummary = rankSummary(values, section.score, input.population.size, exact)
    const peerMean = round(mean(peers.map((opponent) => opponent.sectionScores[section.id])))
    const gapToPeers = round(peerMean - section.score)
    const recoverableScore = round(Math.max(0, Math.min(section.maxScore - section.score, gapToPeers)))
    return {
      id: section.id, name: section.name, score: section.score, maxScore: section.maxScore,
      rank: sectionSummary.rank, rankInterval: sectionSummary.interval,
      mean: round(mean(values)), median: round(median(values)), percentile: sectionSummary.percentile,
      peerMean, gapToPeers, recoverableScore,
      suggestion: gapToPeers > section.step / 2
        ? `本次该部分低于相近总分对手均值 ${round(gapToPeers)} 分，可优先复盘失分原因；具体知识点需结合题目记录判断。`
        : gapToPeers < -section.step / 2
          ? `本次该部分高于相近总分对手均值 ${round(-gapToPeers)} 分，可在后续可比练习中观察是否稳定。`
          : '本次该部分与相近总分对手表现接近，可结合真实错题确定下一步练习内容。',
    }
  })
  return {
    input, modelVersion, exact, rankBasis: exact ? 'population' : 'sample',
    populationSize: input.population.size, sampleSize, userTotal, maxTotal, userRank: summary.rank,
    rankInterval: summary.interval, ties: summary.ties, percentile: summary.percentile,
    meanTotal: round(mean(totals)), medianTotal: round(median(totals)), opponents, sections,
  }
}