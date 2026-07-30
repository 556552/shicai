import type { CalendarEngineResult, TraceBoundaryType } from './types'

const EXPLAINED_BOUNDARIES = [
  ['HOUR', '时辰'],
  ['DAY', '换日'],
  ['SOLAR_TERM', '节气'],
  ['TIMEZONE', '时区跳变'],
] as const satisfies ReadonlyArray<readonly [Exclude<TraceBoundaryType, 'INPUT'>, string]>

export type BaziResultExplanation = {
  timeHandling: string
  candidateReason: string
  confidence: string
  ruleHandling: string
}

/** Turns calculation facts into stable product copy without adding 命理解读 to the engine. */
export function describeBaziResult(result: CalendarEngineResult): BaziResultExplanation {
  const timeHandling = result.input.time.kind === 'unknown'
    ? '已完整覆盖出生地当天的全部真实时间，不假定具体时辰。'
    : result.input.time.kind === 'range'
      ? '只计算输入的大致时间范围；若结束时间早于开始时间，则按跨越午夜处理。'
      : result.input.time.resolution === 'second'
        ? '按记录到秒的出生时间计算。'
        : `按记录到${result.input.time.resolution === 'hour' ? '小时' : '分钟'}的精度展开为真实时间区间。`

  const crossed = new Set(
    result.trace.boundaries.flatMap((boundary) => boundary.types)
      .filter((type) => type !== 'INPUT'),
  )
  const crossedLabels = EXPLAINED_BOUNDARIES
    .filter(([type]) => crossed.has(type))
    .map(([, label]) => label)
  const candidateReason = result.candidates.length === 1
    ? '输入范围内没有跨越会改变四柱的边界，因此得到唯一结果。'
    : `输入范围跨越${crossedLabels.join('、') || '干支'}边界，因此保留 ${result.candidates.length} 组真实可能结果。`

  const confidence = result.certainty.historicalTimezone === 'uncertain'
    ? '计算过程可复现，但历史地区时区可能来自推定资料，建议结合出生记录复核。'
    : result.certainty.inputTime === 'exact'
      ? '出生时间与时区事实明确，当前计算可信度高。'
      : '历法计算本身确定；可信度受出生时间精度限制，候选已完整保留。'

  const boundaryHandling = result.rule.dayBoundary === 'zi_start_next_day'
    ? '当前采用子初换日：23:00 起使用下一日的日柱与有效日干。'
    : '当前采用午夜换日：00:00 起使用下一日的日柱与有效日干。'
  const timeBasisHandling = result.rule.timeBasis === 'true_solar_time'
    ? '时柱与换日先按出生地经度和均时差换算为真太阳时。'
    : '时柱与换日按出生地当时施行的法定时间判定。'
  const ruleHandling = `${timeBasisHandling}${boundaryHandling}`

  return { timeHandling, candidateReason, confidence, ruleHandling }
}
