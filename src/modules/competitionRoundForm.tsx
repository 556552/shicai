import { useState } from 'react'
import type { CompetitionInput } from '../../shared/competition.mjs'
import { DEFAULT_EVOLUTION_CONFIG, normalizeEvolutionConfig, type EvolutionConfig } from '../../shared/competitionEvolution.mjs'
import { NativeButton } from '../ui/NativeButton'
import { NativeSelectField } from '../ui/NativeSelectField'
import { NativeTextField } from '../ui/NativeTextField'
import { CompetitionNumberField } from './competitionInputPanel'
import type { CompetitionRun } from './competitionBackend'

export type CompetitionRoundDraft = { input: CompetitionInput; intervalDays: number; config: EvolutionConfig }

const CONFIG_FIELDS = [
  ['eventProbability', '特殊事件概率（%）', 1], ['positiveRatio', '正向事件比例（%）', 1],
  ['longTermRatio', '持续事件比例（%）', 1], ['minImpactRate', '最小分部影响（%）', 0.15],
  ['maxImpactRate', '最大分部影响（%）', 0.15], ['noiseRate', '普通发挥波动（%）', 0.15],
  ['retention', '长期影响保留率（%）', 1], ['significantRate', '突出提示的变化阈值（%）', 1],
] as const

/** 中文注释：连续轮次只编辑用户成绩，群体与试卷规则沿用报告快照，避免将换人误作进退。 */
export function CompetitionRoundForm({ source, mode, config: pinnedConfig, busy, onSave, onCancel }: {
  source: CompetitionRun
  mode: 'advance' | 'compare'
  config: EvolutionConfig | null
  busy: boolean
  onSave: (draft: CompetitionRoundDraft) => Promise<void>
  onCancel: () => void
}) {
  const [input, setInput] = useState<CompetitionInput>(() => structuredClone(source.report.input))
  const [intervalDays, setIntervalDays] = useState(7)
  const [config, setConfig] = useState<EvolutionConfig>(() => normalizeEvolutionConfig(pinnedConfig ?? DEFAULT_EVOLUTION_CONFIG))
  const [error, setError] = useState('')
  const advance = mode === 'advance'
  const updateConfig = (patch: Partial<EvolutionConfig>) => setConfig((current) => ({ ...current, ...patch }))

  return <form className="competition-card competition-round-form" onSubmit={(event) => {
    event.preventDefault()
    setError('')
    try { void onSave({ input, intervalDays, config: normalizeEvolutionConfig(config) }) } catch (cause) { setError(cause instanceof Error ? cause.message : '配置不正确') }
  }}>
    <header><div><h2>{advance ? '录入下一轮成绩' : '固定对手重新比较'}</h2><p>{advance ? '同一批对手参加下一轮，事件先影响成绩，再生成变化解释。' : '仅修正您的输入并重新计算比较，对手成绩、事件和轮次保持不变。'}</p></div><NativeButton disabled={busy} onClick={onCancel}>取消</NativeButton></header>
    <fieldset disabled={busy} className="competition-input-panel">
      <label className="competition-field"><span>本轮考试名称</span><NativeTextField required maxLength={160} value={input.title} onChange={(event) => setInput({ ...input, title: event.target.value })} /></label>
      <div className="competition-form-grid">{input.sections.map((section) => <CompetitionNumberField key={section.id} label={`${section.name}得分（满分 ${section.maxScore}）`} min={0} max={section.maxScore} step={section.step} value={section.score} onChange={(score) => setInput({ ...input, sections: input.sections.map((item) => item.id === section.id ? { ...item, score } : item) })} />)}</div>
      {advance ? <>
        <CompetitionNumberField label="距上一轮的模拟间隔（天）" value={intervalDays} min={1} max={365} step={1} onChange={setIntervalDays} />
        <details className="competition-advanced"><summary>{pinnedConfig ? '查看已固定的演化规则' : '配置这批对手的演化规则'}</summary>
          <fieldset disabled={Boolean(pinnedConfig)} className="competition-input-panel"><div className="competition-form-grid">
            <NativeSelectField label="竞争环境" value={config.mode} options={[{ value: 'stable', label: '稳定竞争' }, { value: 'growth', label: '共同成长' }]} onChange={(mode) => updateConfig({ mode, positiveRatio: normalizeEvolutionConfig({ mode }).positiveRatio })} />
            {/* 仅清理百分比展示的浮点尾差，保存与规则计算仍使用原值。 */}
            {CONFIG_FIELDS.map(([key, label, maximum]) => <CompetitionNumberField key={key} label={label} value={Number((config[key] * 100).toPrecision(15))} min={0} max={maximum * 100} step="any" onChange={(value) => updateConfig({ [key]: value / 100 })} />)}
          </div></fieldset><p>规则在首次推进后固定。事件概率不会随您的成绩或排名调整；参数属于模拟设定，可新建群体采用不同规则。</p>
        </details>
      </> : null}
      {error ? <p className="competition-error" role="alert">{error}</p> : null}
      <p className="competition-muted">保留原试卷结构、群体人数和对手身份。旧报告不会被改写。</p>
      <NativeButton type="submit" variant="primary" busy={busy} busyLabel="正在计算并保存">{advance ? '生成下一轮并保存' : '保存本轮成绩修正'}</NativeButton>
    </fieldset>
  </form>
}