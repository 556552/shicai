import { pillarsKey } from './pillars'
import { describeBaziResult } from './presentation'
import { formatLunarDate } from './lunar'
import type { CalendarEngineResult } from './types'

function reportInterval(start: string, end: string) {
  const parse = (value: string) => /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?([+-][^[]+)?\[([^\]]+)]$/.exec(value)
  const from = parse(start)
  const to = parse(end)
  if (!from || !to) return `${start} — ${end}`
  const showSeconds = from[6] !== '00' || to[6] !== '00'
  const fromTime = `${from[4]}:${from[5]}${showSeconds ? `:${from[6] ?? '00'}` : ''}`
  const toTime = `${to[4]}:${to[5]}${showSeconds ? `:${to[6] ?? '00'}` : ''}`
  const range = `${from[1]}-${from[2]}-${from[3]} ${fromTime} — ${to[1]}-${to[2]}-${to[3]} ${toTime}`
  return `${range}${from[7] ? `（UTC${from[7]}）` : ''}`
}

export function formatBaziResultText(result: CalendarEngineResult) {
  const explanation = describeBaziResult(result)
  const lunarSource = result.input.dateSource?.calendar === 'lunar' ? result.input.dateSource : null
  const lines = [
    ...(lunarSource ? [`输入日期：农历 ${formatLunarDate(lunarSource)}`] : []),
    `出生日期：${String(result.input.date.year).padStart(4, '0')}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`,
    ...(result.input.birthplace ? [
      `出生地点：${result.input.birthplace.name}${result.input.birthplace.adminArea ? ` · ${result.input.birthplace.adminArea}` : ''}`,
      `地点坐标：${result.input.birthplace.longitude}°${result.input.birthplace.latitude === undefined ? '' : `, ${result.input.birthplace.latitude}°`}`,
    ] : []),
    `时区：${result.input.zoneId}`,
    `规则：${result.rule.label} · 立春换年 · 十二节换月`,
    `候选：${result.candidates.length} 组`,
    '',
    '计算说明：',
    `- ${explanation.timeHandling}`,
    `- ${explanation.candidateReason}`,
    `- ${explanation.ruleHandling}`,
    `- ${explanation.confidence}`,
    '',
  ]
  result.candidates.forEach((candidate, index) => {
    lines.push(`${index + 1}. ${candidate.pillars.hour.branch}时 · ${pillarsKey(candidate.pillars)}`)
    candidate.intervals.forEach((interval, intervalIndex) => lines.push(
      `   ${candidate.intervals.length > 1 ? `真实时刻 ${intervalIndex + 1}：` : '适用时间：'}${reportInterval(interval.localStart, interval.localEnd)}`,
    ))
  })
  if (result.trueSolarTime) {
    lines.push('', '真太阳时：')
    result.trueSolarTime.ranges.forEach((range) => lines.push(
      `- ${range.solarStart} — ${range.solarEnd}（相对法定时间 ${range.correctionMinutesAtStart >= 0 ? '+' : ''}${range.correctionMinutesAtStart.toFixed(1)} 分钟）`,
    ))
  }
  if (result.warnings.length) lines.push('', '注意：', ...result.warnings.map((warning) => `- ${warning}`))
  lines.push('', '计算档案：', `- 指纹：${result.fingerprint}`, `- 数据版本：${Object.values(result.snapshot).join(' · ')}`)
  return lines.join('\n')
}

export function serializeBaziResult(result: CalendarEngineResult) {
  return JSON.stringify(result, null, 2)
}
