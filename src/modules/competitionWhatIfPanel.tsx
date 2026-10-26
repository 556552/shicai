import { useId, useState } from 'react'
import type { CompetitionReport } from '../../shared/competition.mjs'
import { NativeTextField } from '../ui/NativeTextField'
import { formatCompetitionNumber as format } from './competitionDisplay'

/** 固定当前报告的对手，只在本地合并各分部目标，不改成绩或生成新的模拟记录。 */
export function CompetitionWhatIfPanel({ report }: { report: CompetitionReport }) {
  const [targets, setTargets] = useState<Record<string, number>>(() => Object.fromEntries(report.input.sections.map((section) => [section.id, section.score])))
  const statusId = useId()
  const invalid = report.input.sections.map((section) => {
    const target = targets[section.id]
    return !Number.isFinite(target) || target < section.score || target > section.maxScore
      || Math.abs(target / section.step - Math.round(target / section.step)) >= 0.00001
  })
  const valid = invalid.every((value) => !value)
  const total = Number(report.input.sections.reduce((sum, section) => sum + targets[section.id], 0).toFixed(3))
  const rank = valid ? 1 + report.opponents.filter((opponent) => opponent.total > total).length : null

  return <details className="competition-what-if">
    <summary>提分假设：保持这批对手不变</summary>
    <div className="competition-form-grid">
      {report.input.sections.map((section, index) => <label className="competition-field" key={section.id}>
        <span>{section.name}目标得分</span>
        <NativeTextField
          type="number"
          min={section.score}
          max={section.maxScore}
          step={section.step}
          value={Number.isFinite(targets[section.id]) ? targets[section.id] : ''}
          aria-invalid={invalid[index] || undefined}
          aria-describedby={statusId}
          onChange={(event) => {
            const target = event.currentTarget.valueAsNumber
            setTargets((current) => ({ ...current, [section.id]: target }))
          }}
        />
      </label>)}
    </div>
    <p className="competition-assumption" data-invalid={rank === null || undefined} id={statusId} role="status">{rank === null
      ? '请输入不低于原成绩、不高于满分且符合计分步长的得分。'
      : `假设总分 ${format(total)}，${report.exact ? '本次模拟名次' : '代表样本内名次'}为第 ${format(rank)} / ${format(report.sampleSize + 1)}。`}</p>
    <p>这是固定对手下的假设，不会修改已输入的成绩或写入真实学习记录。大榜的样本名次不代表全国名次。</p>
  </details>
}