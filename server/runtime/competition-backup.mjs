import { createHash } from 'node:crypto'
import { normalizeCompetitionInput } from '../../shared/competition.mjs'
import { competitionReference, validateCompetitionEvolution } from './competition-evolution-backup.mjs'
import { rebuildCompetitionTrends } from './competition-trend-storage.mjs'

export const COMPETITION_REPORT_MAX_BYTES = 4 * 1024 * 1024
// 中文注释：历史报告按生成时的模型边界校验，不能随当前引擎上限变化而拒绝旧备份。
const COMPETITION_MODEL_LIMITS = new Map([
  ['competition-factor-v1', { exactLimit: 2000, sampleLimit: 4000 }],
  ['competition-factor-v2', { exactLimit: 5001, sampleLimit: 4000 }],
  ['competition-evolution-v1', { exactLimit: 5001, sampleLimit: 4000, inherited: true }],
])

export function competitionRunFromRow(row) {
  const report = JSON.parse(row.report_json)
  return { id: Number(row.id), createdAt: new Date(Number(row.created_at_ms)).toISOString(), report }
}

function finiteNumber(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error(`备份模拟${label}不正确`)
  return value
}

function integerNumber(value, min, max, label) {
  finiteNumber(value, min, max, label)
  if (!Number.isSafeInteger(value)) throw new Error(`备份模拟${label}必须为整数`)
}

function validateRankInterval(interval, rank, populationSize) {
  if (!Array.isArray(interval) || interval.length !== 2 || interval[0] > rank || interval[1] < rank) throw new Error('备份模拟名次区间不正确')
  interval.forEach((value) => integerNumber(value, 1, populationSize, '名次区间'))
}

function validateDiagnostics(report, input) {
  if (!Array.isArray(report.sections) || report.sections.length !== (input.totalOnly ? 0 : input.sections.length)) throw new Error('备份模拟分部诊断结构不正确')
  report.sections.forEach((diagnostic, index) => {
    const section = input.sections[index]
    if (!diagnostic || diagnostic.id !== section.id || diagnostic.name !== section.name
      || diagnostic.score !== section.score || diagnostic.maxScore !== section.maxScore
      || typeof diagnostic.suggestion !== 'string' || diagnostic.suggestion.length > 2000) throw new Error('备份模拟分部诊断不正确')
    integerNumber(diagnostic.rank, 1, report.populationSize, '分部名次')
    validateRankInterval(diagnostic.rankInterval, diagnostic.rank, report.populationSize)
    finiteNumber(diagnostic.percentile, 0, 100, '分部超越比例')
    for (const key of ['mean', 'median', 'peerMean', 'recoverableScore']) finiteNumber(diagnostic[key], 0, section.maxScore, '分部诊断统计')
    finiteNumber(diagnostic.gapToPeers, -section.maxScore, section.maxScore, '分部差距')
  })
}

function validateReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) throw new Error('备份模拟结果格式不正确')
  const limits = COMPETITION_MODEL_LIMITS.get(report.modelVersion)
  if (!limits) throw new Error('备份模拟模型版本不支持，请使用支持该版本的程序恢复')
  const maxStoredOpponents = Math.max(limits.exactLimit - 1, limits.sampleLimit)
  const input = normalizeCompetitionInput(report.input)
  // 中文注释：与引擎一样按整数毫分合计，避免 0.1 + 0.2 误拒绝合法小数快照。
  const total = input.sections.reduce((sum, section) => sum + Math.round(section.score * 1000), 0) / 1000
  const maximum = input.sections.reduce((sum, section) => sum + Math.round(section.maxScore * 1000), 0) / 1000
  if (Math.abs(report.userTotal - total) > 0.000001 || Math.abs(report.maxTotal - maximum) > 0.000001
    || report.populationSize !== input.population.size || typeof report.exact !== 'boolean'
    || typeof report.modelVersion !== 'string' || !report.modelVersion || report.modelVersion.length > 80
    || (!limits.inherited && report.exact !== (input.population.size <= limits.exactLimit))
    || (report.exact && input.population.size > limits.exactLimit)
    || report.rankBasis !== (report.exact ? 'population' : 'sample')
    || !Array.isArray(report.opponents) || report.opponents.length > maxStoredOpponents
    || report.sampleSize !== report.opponents.length || report.sampleSize < 1
    || report.sampleSize !== Math.min(report.populationSize - 1, report.exact ? limits.exactLimit - 1 : limits.sampleLimit)) throw new Error('备份模拟快照结构不正确')
  finiteNumber(report.userTotal, 0, maximum, '总分')
  finiteNumber(report.maxTotal, maximum, maximum, '满分')
  integerNumber(report.populationSize, 2, 100_000_000, '人群数量')
  integerNumber(report.sampleSize, 1, maxStoredOpponents, '样本数量')
  integerNumber(report.userRank, 1, report.populationSize, '名次')
  integerNumber(report.ties, 0, report.populationSize - 1, '同分人数')
  finiteNumber(report.percentile, 0, 100, '超越比例')
  finiteNumber(report.meanTotal, 0, maximum, '平均分')
  finiteNumber(report.medianTotal, 0, maximum, '中位数')
  validateRankInterval(report.rankInterval, report.userRank, report.populationSize)
  validateDiagnostics(report, input)
  const opponentIds = new Set()
  for (const opponent of report.opponents) {
    if (!opponent || typeof opponent !== 'object' || typeof opponent.id !== 'string' || !opponent.id
      || opponentIds.has(opponent.id) || typeof opponent.name !== 'string' || !opponent.name || opponent.name.length > 160
      || !['男', '女'].includes(opponent.gender)
      || typeof opponent.occupation !== 'string' || opponent.occupation.length > 120
      || !opponent.sectionScores || typeof opponent.sectionScores !== 'object' || Array.isArray(opponent.sectionScores)) throw new Error('备份模拟对手资料不正确')
    opponentIds.add(opponent.id)
    integerNumber(opponent.age, input.population.ageMin, input.population.ageMax, '年龄')
    integerNumber(opponent.rank, 1, report.exact ? report.populationSize : report.sampleSize + 1, '对手名次')
    let sum = 0
    for (const section of input.sections) {
      const score = finiteNumber(opponent.sectionScores[section.id], 0, section.maxScore, '分部成绩')
      if (Math.abs(score / section.step - Math.round(score / section.step)) > 0.000001) throw new Error('备份模拟分部成绩不符合计分步长')
      sum += score
    }
    finiteNumber(opponent.total, 0, maximum, '对手总分')
    if (Math.abs(opponent.total - sum) > 0.000001) throw new Error('备份模拟对手总分不一致')
  }
  if (limits.inherited) validateCompetitionEvolution(report, input)
  else if (report.evolution !== undefined) throw new Error('备份模拟静态报告不能包含演化状态')
  if (report.comparison !== undefined && (!report.comparison || !competitionReference(report.comparison.sourceRequestId))) throw new Error('备份模拟比较来源不正确')
  return input
}

function receiptHash(report, input) {
  let receipt = input
  if (report.comparison) receipt = { operation: 'compare', sourceRequestId: report.comparison.sourceRequestId, input }
  else if (report.evolution) receipt = {
    operation: 'advance', previousRequestId: report.evolution.previousRequestId, input,
    intervalDays: report.evolution.intervalDays, config: report.evolution.config,
  }
  return createHash('sha256').update(JSON.stringify(receipt)).digest('hex')
}

export async function loadBackupCompetitionRuns(conn) {
  const [rows] = await conn.query(`SELECT request_id, request_hash, report_json, created_at_ms
    FROM competition_runs WHERE deleted_at_ms IS NULL ORDER BY id ASC`)
  return rows.map((row) => ({
    requestId: row.request_id, requestHash: row.request_hash,
    createdAt: new Date(Number(row.created_at_ms)).toISOString(), report: JSON.parse(row.report_json),
  }))
}

// 中文注释：在完整恢复开始删除旧数据之前验证全部快照；保留原结果，不用新算法重算历史。
export function prepareCompetitionRestore(backup) {
  if (backup.competitionRuns !== undefined && !Array.isArray(backup.competitionRuns)) throw new Error('备份模拟记录集合格式不正确')
  const seen = new Set()
  const prepared = (backup.competitionRuns ?? []).map((source) => {
    if (!source || typeof source.requestId !== 'string' || !source.requestId.trim() || source.requestId !== source.requestId.trim() || source.requestId.length > 120
      || seen.has(source.requestId) || !/^[a-f0-9]{64}$/.test(source.requestHash ?? '')) throw new Error('备份模拟请求标识不正确')
    seen.add(source.requestId)
    const rawReportJson = JSON.stringify(source.report)
    if (!rawReportJson || Buffer.byteLength(rawReportJson, 'utf8') > COMPETITION_REPORT_MAX_BYTES) throw new Error('备份模拟快照超过容量限制')
    const input = validateReport(source.report)
    const hash = receiptHash(source.report, input)
    if (hash !== source.requestHash) throw new Error('备份模拟输入校验失败')
    const createdAtMs = typeof source.createdAt === 'string' ? Date.parse(source.createdAt) : NaN
    if (!Number.isFinite(createdAtMs) || createdAtMs < 0) throw new Error('备份模拟创建时间不正确')
    // 仅规范输入字段，确保旧备份缺失的可选默认值完整；对手与统计结果保持原样。
    const reportJson = JSON.stringify({ ...source.report, input })
    if (Buffer.byteLength(reportJson, 'utf8') > COMPETITION_REPORT_MAX_BYTES) throw new Error('备份模拟快照超过容量限制')
    return [source.requestId, hash, input.title, source.report.populationSize, source.report.userTotal,
      source.report.maxTotal, source.report.userRank, source.report.exact ? 1 : 0, reportJson, createdAtMs]
  })
  return orderCompetitionRestoreRows(prepared)
}

function orderCompetitionRestoreRows(rows) {
  const known = new Set(rows.map((row) => row[0]))
  const blocked = new Set()
  const children = new Map()
  for (const row of rows) {
    const report = JSON.parse(row[8])
    const parent = report.comparison?.sourceRequestId ?? report.evolution?.previousRequestId
    if (!known.has(parent)) continue
    blocked.add(row[0])
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(row)
  }
  // 中文注释：即使备份数组重排，也先恢复已保存的来源，再恢复新轮次/修正；缺失的已删来源允许跳过。
  const ordered = rows.filter((row) => !blocked.has(row[0]))
  for (let index = 0; index < ordered.length; index += 1) ordered.push(...(children.get(ordered[index][0]) ?? []))
  if (ordered.length !== rows.length) throw new Error('备份模拟来源存在循环引用')
  return ordered
}

export async function restoreBackupCompetitionRuns(conn, preparedRows) {
  // 旧版备份缺失此集合时恢复为空，符合完整恢复替换目标数据集的既有语义。
  await conn.query('DELETE FROM competition_trend_runs')
  await conn.query('DELETE FROM competition_runs')
  let batch = []
  let bytes = 0
  const flush = async () => {
    if (!batch.length) return
    await conn.query(`INSERT INTO competition_runs
      (request_id, request_hash, title, population_size, user_total, max_total, user_rank,
       is_exact, report_json, created_at_ms) VALUES ?`, [batch])
    batch = []
    bytes = 0
  }
  for (const row of preparedRows) {
    const size = Buffer.byteLength(row[8], 'utf8')
    if (batch.length && (bytes + size > COMPETITION_REPORT_MAX_BYTES || batch.length >= 100)) await flush()
    batch.push(row)
    bytes += size
  }
  await flush()
  await rebuildCompetitionTrends(conn)
}