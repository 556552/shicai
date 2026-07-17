import { pillarsKey } from './pillars'
import { describeBaziResult } from './presentation'
import type { CalendarEngineResult } from './types'

export function formatBaziResultText(result: CalendarEngineResult) {
  const explanation = describeBaziResult(result)
  const lines = [
    `出生日期：${String(result.input.date.year).padStart(4, '0')}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`,
    `时区：${result.input.zoneId}`,
    `规则：${result.rule.label} · 立春换年 · 节气换月`,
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
    lines.push(`${index + 1}. ${pillarsKey(candidate.pillars)}`)
    candidate.intervals.forEach((interval) => lines.push(`   ${interval.localStart} — ${interval.localEnd}`))
  })
  if (result.warnings.length) lines.push('', '注意：', ...result.warnings.map((warning) => `- ${warning}`))
  lines.push('', `计算指纹：${result.fingerprint}`, `数据版本：${Object.values(result.snapshot).join(' · ')}`)
  return lines.join('\n')
}

export function serializeBaziResult(result: CalendarEngineResult) {
  return JSON.stringify(result, null, 2)
}
