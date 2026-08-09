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
    bins.set(index, [...(bins.get(index) ?? []), { achieved: item.achieved, probability }])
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
  if (interval.sampleCount < 3) return 'insufficient'
  if (interval.sampleCount < 8 || interval.high - interval.low > 0.5) return 'emerging'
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
