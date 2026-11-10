import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { generateRandomSelection, RANDOM_ENGINE_VERSION } from '../server/random-engine.mjs'
import { executeReliableDraw, initialReliableState, RELIABLE_RANDOM_ALGORITHM } from '../server/runtime/reliable-random-algorithms.mjs'

const DEFAULT_SAMPLES = 12000
const FAMILY_ALPHA = 0.000001
const DEFAULT_SEED = 'fairness-regression-v1'
const candidates = (weights) => weights.map((weight, id) => ({ id: String(id), value: String(id), uniqueKey: String(id), weight }))
const permutations = (items) => items.length ? items.flatMap((item, index) => permutations(items.filter((_, position) => position !== index)).map(rest => [item, ...rest])) : [[]]

/** 预先固定样本族和联合显著性预算；测试失败不可换种子碰运气。此报告不是随机性或第三方公证证明。 */
export function runRandomFairnessAudit({ samples = DEFAULT_SAMPLES, seed = DEFAULT_SEED } = {}) {
  if (!Number.isSafeInteger(samples) || samples < 1000 || samples > 1_000_000 || typeof seed !== 'string' || !seed || seed.length > 200) throw new Error('样本数须为1000至1000000，种子须为1至200字符')
  const started = performance.now(), cases = []
  const seedFor = (name, round) => createHash('sha256').update(JSON.stringify([seed, name, round])).digest('hex')
  function ordinary(weights, count, repeat, name, round) {
    return generateRandomSelection({ count, allowRepeat: repeat, seed: seedFor(name, round) }, candidates(weights)).values
  }
  function strict(weights, count, repeat, name, round) {
    return executeReliableDraw({ candidates: candidates(weights), count, allowRepeat: repeat, maxWinsPerKey: 0 }, initialReliableState(), seedFor(name, round)).values
  }
  function observe(name, expected, draw, unit = '一次独立抽取') {
    const counts = Object.fromEntries(Object.keys(expected).map(key => [key, 0]))
    for (let round = 0; round < samples; round += 1) {
      const key = draw(round)
      assert.ok(Object.hasOwn(counts, key), `${name}: 出现不可能的结果 ${key}`)
      counts[key] += 1
    }
    cases.push({ name, unit, expected, counts })
  }
  for (const [engine, sample] of [['ordinary', ordinary], ['strict', strict]]) {
    observe(`${engine}-equal`, { 0: 1 / 3, 1: 1 / 3, 2: 1 / 3 }, round => sample([1, 1, 1], 1, true, `${engine}-equal`, round)[0])
    observe(`${engine}-weighted`, { 0: 0.1, 1: 0.3, 2: 0.6 }, round => sample([1, 3, 6, 0], 1, true, `${engine}-weighted`, round)[0])
    const orders = Object.fromEntries(permutations(['0', '1', '2', '3']).map(order => [order.join(','), 1 / 24]))
    observe(`${engine}-permutation`, orders, round => sample([1, 1, 1, 1], 4, false, `${engine}-permutation`, round).join(','), '一轮完整排列')
    const sets = Object.fromEntries(Array.from({ length: 5 }, (_, first) => Array.from({ length: 4 - first }, (_, offset) => [`${first},${first + offset + 1}`, 0.1])).flat())
    observe(`${engine}-subset`, sets, round => sample([1, 1, 1, 1, 1], 2, false, `${engine}-subset`, round).sort().join(','), '一轮无序二元集合')
    // 独立解析式：顺序概率 wi/W * wj/(W-wi)，不把不放回的每个位置错误当作相同分布。
    const weights = [1, 2, 3], pairRates = {}
    for (let first = 0; first < weights.length; first += 1) for (let second = 0; second < weights.length; second += 1) {
      if (first !== second) pairRates[`${first},${second}`] = weights[first] / 6 * weights[second] / (6 - weights[first])
    }
    observe(`${engine}-weighted-pair`, pairRates, round => sample(weights, 2, false, `${engine}-weighted-pair`, round).join(','), '一轮有序二元集合')
  }
  observe('strict-subnormal-equal', { 0: 0.5, 1: 0.5 }, round => strict([Number.MIN_VALUE, Number.MIN_VALUE], 1, true, 'subnormal', round)[0])
  observe('strict-forced-target', { 0: 0.25, 1: 0.75 }, round => executeReliableDraw({
    candidates: candidates([1, 3, 100]), count: 1, maxWinsPerKey: 0,
    guarantee: { enabled: true, afterMisses: 1, targetKeys: ['0', '1'] },
  }, initialReliableState(), seedFor('target', round)).values[0], '必中条件下的目标单抽')

  const comparisons = cases.reduce((sum, item) => sum + Object.keys(item.expected).length, 0)
  // Hoeffding 双侧界加 union bound：若抽样独立且期望模型正确，整组误报上界为 FAMILY_ALPHA。
  const deviationBound = Math.sqrt(Math.log(2 * comparisons / FAMILY_ALPHA) / (2 * samples))
  const results = cases.map(({ name, unit, expected, counts }) => ({ name, unit, samples,
    rows: Object.entries(expected).map(([key, probability]) => ({ key, probability, hits: counts[key],
      observed: counts[key] / samples, deviation: Math.abs(counts[key] / samples - probability) })),
  }))
  const failures = results.flatMap(item => item.rows.filter(row => row.deviation > deviationBound).map(row => `${item.name}:${row.key}`))
  return { passed: failures.length === 0, algorithms: { ordinary: RANDOM_ENGINE_VERSION, strict: RELIABLE_RANDOM_ALGORITHM },
    seed, samplesPerCase: samples, familyAlpha: FAMILY_ALPHA, comparisons, deviationBound, failures, cases: results,
    elapsedMs: Math.round(performance.now() - started),
    interpretation: '仅表示在声明的样本和模型下未发现超过阈值的偏差；不等同密码学认证、公证或对所有业务约束的均匀性证明。' }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = {}
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--samples=')) options.samples = Number(arg.slice(10))
    else if (arg.startsWith('--seed=')) options.seed = arg.slice(7)
    else throw new Error('用法：node scripts/check-random-fairness.mjs [--samples=12000] [--seed=固定种子]')
  }
  const report = runRandomFairnessAudit(options)
  console.log(JSON.stringify(report, null, 2))
  if (!report.passed) process.exitCode = 1
}