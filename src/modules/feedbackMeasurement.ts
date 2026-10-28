export type FeedbackEvidenceInterval = {
  high: number
  low: number
  sampleCount: number
  value: number
}

export type FeedbackEvidenceStatus = 'emerging' | 'insufficient' | 'supported'

export type FeedbackProbabilityObservation = {
  achieved: boolean
  confidencePercent: number
}

export type FeedbackWeightedObservation = {
  achieved: boolean
  weight: number
}

function clampRate(value: number) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
}

/** 中文注释：Brier 分数是严格概率评分（越低越好）；无法判定的结果不应传入。 */
export function feedbackBrierScore(confidencePercent: number, achieved: boolean) {
  const probability = clampRate(confidencePercent / 100)
  return clampRate((probability - Number(achieved)) ** 2)
}

export function feedbackBrierAccuracy(confidencePercent: number, achieved: boolean) {
  return 1 - feedbackBrierScore(confidencePercent, achieved)
}

/** 中文注释：多分类 Brier 使用归一化概率并除以 2 映射到 0–1；缺失类别不会被解释为“部分成功”。 */
export function feedbackMulticlassBrierScore(
  probabilities: Readonly<Record<string, number>>,
  observed: string,
) {
  const entries = Object.entries(probabilities).filter(([key, value]) => key && Number.isFinite(value) && value >= 0)
  if (!entries.length || !entries.some(([key]) => key === observed)) return undefined
  const total = entries.reduce((sum, [, value]) => sum + value, 0)
  if (total <= 0) return undefined
  return clampRate(entries.reduce((score, [key, value]) =>
    score + (value / total - Number(key === observed)) ** 2, 0) / 2)
}

export function feedbackWilsonInterval(successes: number, total: number): FeedbackEvidenceInterval {
  if (!total) return { high: 0, low: 0, sampleCount: 0, value: 0 }
  const boundedSuccesses = Math.max(0, Math.min(total, successes))
  const z = 1.96
  const value = boundedSuccesses / total
  const denominator = 1 + z * z / total
  const center = (value + z * z / (2 * total)) / denominator
  const margin = z * Math.sqrt((value * (1 - value) + z * z / (4 * total)) / total) / denominator
  return {
    high: clampRate(center + margin),
    low: clampRate(center - margin),
    sampleCount: total,
    value: clampRate(value),
  }
}

/** 中文注释：证据质量和近期性通过权重进入有效样本量；低质量记录不会与外部验证等权。 */
export function feedbackWeightedEvidenceInterval(
  observations: readonly FeedbackWeightedObservation[],
): FeedbackEvidenceInterval {
  const clean = observations.filter((item) => Number.isFinite(item.weight) && item.weight > 0)
  if (!clean.length) return { high: 0, low: 0, sampleCount: 0, value: 0 }
  const weightTotal = clean.reduce((total, item) => total + item.weight, 0)
  const squaredTotal = clean.reduce((total, item) => total + item.weight ** 2, 0)
  const effectiveSampleCount = Math.max(1, weightTotal ** 2 / squaredTotal)
  const value = clean.reduce((total, item) => total + Number(item.achieved) * item.weight, 0) / weightTotal
  const interval = feedbackWilsonInterval(value * effectiveSampleCount, effectiveSampleCount)
  return { ...interval, sampleCount: clean.length, value }
}

/** 中文注释：校准度比较每个概率分箱的平均预测与真实频率，区间纳入小样本的 Wilson 不确定性。 */
export function feedbackCalibrationInterval(
  observations: readonly FeedbackProbabilityObservation[],
  binCount = 5,
): FeedbackEvidenceInterval {
  const clean = observations.filter((item) => Number.isFinite(item.confidencePercent))
  if (!clean.length) return { high: 0, low: 0, sampleCount: 0, value: 0 }
  const count = Math.max(2, Math.min(10, Math.round(binCount)))
  const bins = new Map<number, Array<{ achieved: boolean; probability: number }>>()
  clean.forEach((item) => {
    const probability = clampRate(item.confidencePercent / 100)
    const index = Math.min(count - 1, Math.floor(probability * count))
    // 分箱数组仅在本次统计内使用，原地追加避免同概率样本反复复制整箱。
    const values = bins.get(index) ?? []
    values.push({ achieved: item.achieved, probability })
    bins.set(index, values)
  })
  let error = 0
  let minimumError = 0
  let maximumError = 0
  bins.forEach((values) => {
    const weight = values.length / clean.length
    const forecast = values.reduce((total, item) => total + item.probability, 0) / values.length
    const successes = values.filter((item) => item.achieved).length
    const outcome = successes / values.length
    const observedInterval = feedbackWilsonInterval(successes, values.length)
    const nearest = forecast < observedInterval.low
      ? observedInterval.low - forecast
      : forecast > observedInterval.high ? forecast - observedInterval.high : 0
    error += weight * Math.abs(forecast - outcome)
    minimumError += weight * nearest
    maximumError += weight * Math.max(
      Math.abs(forecast - observedInterval.low),
      Math.abs(forecast - observedInterval.high),
    )
  })
  return {
    high: clampRate(1 - minimumError),
    low: clampRate(1 - maximumError),
    sampleCount: clean.length,
    value: clampRate(1 - error),
  }
}

/** 中文注释：可靠性由证据量和区间宽度共同决定，不使用一个适用于全部能力的固定样本门槛。 */
export function feedbackEvidenceStatus(interval: FeedbackEvidenceInterval): FeedbackEvidenceStatus {
  if (!interval.sampleCount || interval.high - interval.low > 0.6) return 'insufficient'
  if (interval.high - interval.low > 0.3) return 'emerging'
  return 'supported'
}

export function feedbackMeanInterval(values: readonly number[]): FeedbackEvidenceInterval {
  const clean = values.filter((value) => Number.isFinite(value)).map(clampRate)
  if (!clean.length) return { high: 0, low: 0, sampleCount: 0, value: 0 }
  const value = clean.reduce((total, item) => total + item, 0) / clean.length
  if (clean.length === 1) return { high: 1, low: 0, sampleCount: 1, value }
  const variance = clean.reduce((total, item) => total + (item - value) ** 2, 0) / (clean.length - 1)
  const margin = 1.96 * Math.sqrt(variance / clean.length)
  return {
    high: clampRate(value + margin),
    low: clampRate(value - margin),
    sampleCount: clean.length,
    value: clampRate(value),
  }
}
