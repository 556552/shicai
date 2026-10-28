import { useMemo, useRef, useState } from 'react'
import { COMPETITION_PRESETS, DEFAULT_COMPETITION_INPUT, type CompetitionInput, type CompetitionPopulation, type CompetitionSection } from '../../shared/competition.mjs'
import { COMPETITION_GIVEN_NAMES, COMPETITION_SURNAMES, competitionNamePool } from '../../shared/competitionNames.mjs'
import { NativeButton } from '../ui/NativeButton'
import { NativeCheckbox } from '../ui/NativeCheckbox'
import { NativeSelectField } from '../ui/NativeSelectField'
import { NativeTextArea, NativeTextField } from '../ui/NativeTextField'
import { randomId } from './appSupport'

type InputPanelProps = {
  input: CompetitionInput
  disabled: boolean
  onChange: (input: CompetitionInput) => void
}

function combinedStep(sections: CompetitionSection[]) {
  const gcd = (left: number, right: number): number => right ? gcd(right, left % right) : left
  const units = sections.map((section) => Math.round(section.step * 1000))
  return units.every((value) => Number.isSafeInteger(value) && value > 0)
    ? units.reduce(gcd) / 1000
    : 0.001
}

export function CompetitionNumberField({ label, value, onChange, ...limits }: {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number | 'any'
}) {
  return <label className="competition-field"><span>{label}</span><NativeTextField type="number" value={Number.isFinite(value) ? value : ''} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} {...limits} /></label>
}

function ListField({ label, values, onChange }: { label: string; values: string[]; onChange: (values: string[]) => void }) {
  const committed = values.join('、')
  const [draft, setDraft] = useState({ base: committed, text: committed })
  const text = draft.base === committed ? draft.text : committed
  // 中文注释：输入时保留分隔符；离开字段再提交词条，避免每次按键都破坏姓名或职业编辑。
  return <label className="competition-field"><span>{label}</span><NativeTextArea rows={2} value={text} onChange={(event) => setDraft({ base: committed, text: event.target.value })} onBlur={() => onChange(text.split(/[,，、\n]+/).map((item) => item.trim()).filter(Boolean))} /></label>
}

export function CompetitionInputPanel({ input, disabled, onChange }: InputPanelProps) {
  const previousSections = useRef<CompetitionSection[] | null>(null)
  const population = input.population
  const nameCapacity = useMemo(() => competitionNamePool({ surnames: population.surnames, givenNames: population.givenNames }).length, [population.surnames, population.givenNames])
  const updatePopulation = (patch: Partial<CompetitionPopulation>) => onChange({ ...input, population: { ...population, ...patch } })
  const updateSection = (id: string, patch: Partial<CompetitionSection>) => onChange({ ...input, sections: input.sections.map((section) => section.id === id ? { ...section, ...patch } : section) })
  const total = input.sections.reduce((sum, section) => sum + section.score, 0)
  const maximum = input.sections.reduce((sum, section) => sum + section.maxScore, 0)

  function changeTotalOnly(totalOnly: boolean) {
    if (totalOnly) {
      previousSections.current = input.sections
      onChange({ ...input, totalOnly, sections: [{ id: 'total', name: '总分', maxScore: Number(maximum.toFixed(3)), score: Number(total.toFixed(3)), step: combinedStep(input.sections) }] })
    } else {
      onChange({ ...input, totalOnly, sections: previousSections.current ?? DEFAULT_COMPETITION_INPUT.sections.map((section) => ({ ...section })) })
    }
  }

  return <fieldset className="competition-input-panel" disabled={disabled}>
    <section className="competition-card">
      <header><div><h2>我的成绩</h2><p>输入已经取得的成绩。对手使用独立人群基准。</p></div><span className="competition-score-total">{Number.isFinite(total) ? Number(total.toFixed(4)) : '—'} / {Number.isFinite(maximum) ? Number(maximum.toFixed(4)) : '—'}</span></header>
      <label className="competition-field"><span>试卷或考试名称</span><NativeTextField value={input.title} maxLength={120} onChange={(event) => onChange({ ...input, title: event.target.value })} /></label>
      <NativeCheckbox label="只有总分，不生成分部诊断" checked={input.totalOnly} onChange={(event) => changeTotalOnly(event.target.checked)} />
      <div className="competition-section-inputs">
        {input.sections.map((section, index) => <div className="competition-section-editor" key={section.id}>
          <div className="competition-section-heading"><label className="competition-field"><span>{input.totalOnly ? '成绩名称' : `第 ${index + 1} 部分名称`}</span><NativeTextField value={section.name} maxLength={80} onChange={(event) => updateSection(section.id, { name: event.target.value })} /></label>{!input.totalOnly ? <NativeButton className="native-button native-button-secondary competition-section-remove" aria-label={`删除第 ${index + 1} 部分`} disabled={input.sections.length <= 1} onClick={() => onChange({ ...input, sections: input.sections.filter((item) => item.id !== section.id) })}>删除</NativeButton> : null}</div>
          <div className="competition-form-grid">
            <CompetitionNumberField label="满分" value={section.maxScore} min={0.01} max={1_000_000} step="any" onChange={(maxScore) => updateSection(section.id, { maxScore })} />
            <CompetitionNumberField label="我的得分" value={section.score} min={0} max={section.maxScore} step={section.step} onChange={(score) => updateSection(section.id, { score })} />
            <CompetitionNumberField label="计分步长" value={section.step} min={0.001} max={section.maxScore} step="any" onChange={(step) => updateSection(section.id, { step })} />
            <label className="competition-field"><span>人群中心得分率（%）</span><NativeTextField type="number" min={0} max={100} step="any" placeholder={`沿用整体 ${population.meanRate * 100}%`} value={section.meanRate === undefined ? '' : section.meanRate * 100} onChange={(event) => updateSection(section.id, { meanRate: event.currentTarget.value === '' ? undefined : event.currentTarget.valueAsNumber / 100 })} /></label>
          </div>
        </div>)}
      </div>
      {!input.totalOnly ? <NativeButton className="native-button native-button-secondary competition-section-add" disabled={input.sections.length >= 16} onClick={() => onChange({ ...input, sections: [...input.sections, { id: randomId(), name: `第 ${input.sections.length + 1} 部分`, maxScore: 20, score: 0, step: 1 }] })}>＋ 添加部分（{input.sections.length}/16）</NativeButton> : null}
    </section>

    <section className="competition-card">
      <header><div><h2>模拟人群</h2><p>各级榜是独立假设场景，人数包含您本人；规模更大不自动代表更强。</p></div></header>
      <div className="competition-form-grid">
        <NativeSelectField label="榜单场景" value={population.scope} options={COMPETITION_PRESETS.map((preset) => ({ value: preset.scope, label: preset.label }))} onChange={(scope) => {
          const preset = COMPETITION_PRESETS.find((item) => item.scope === scope)
          updatePopulation(preset ? { ...preset, scope, occupations: [...preset.occupations] } : { scope })
        }} />
        <CompetitionNumberField label="总人数（含本人）" value={population.size} min={2} max={100_000_000} step={1} onChange={(size) => updatePopulation({ size })} />
        <CompetitionNumberField label="整体中心得分率（%）" value={population.meanRate * 100} min={0} max={100} step="any" onChange={(value) => updatePopulation({ meanRate: value / 100 })} />
        <CompetitionNumberField label="能力离散程度（%）" value={population.spread * 100} min={0} max={100} step="any" onChange={(value) => updatePopulation({ spread: value / 100 })} />
      </div>
      <details className="competition-advanced"><summary>能力关联与考试波动</summary><div className="competition-form-grid">
        <CompetitionNumberField label="分部公共能力关联（%）" value={population.correlation * 100} min={0} max={100} step="any" onChange={(value) => updatePopulation({ correlation: value / 100 })} />
        <CompetitionNumberField label="当次发挥波动（%）" value={population.volatility * 100} min={0} max={100} step="any" onChange={(value) => updatePopulation({ volatility: value / 100 })} />
      </div><p>各部分同时受整体能力、个人分部特点和当次发挥影响。中心得分率是模型参数，生成后的平均分以报告为准。</p></details>
    </section>

    <section className="competition-card">
      <header><div><h2>虚拟个人资料</h2><p>姓名、性别、年龄和职业用于展示，不影响成绩。</p></div></header>
      <div className="competition-form-grid">
        <CompetitionNumberField label="最小年龄" value={population.ageMin} min={1} max={120} step={1} onChange={(ageMin) => updatePopulation({ ageMin })} />
        <CompetitionNumberField label="最大年龄" value={population.ageMax} min={1} max={120} step={1} onChange={(ageMax) => updatePopulation({ ageMax })} />
        <CompetitionNumberField label="女性比例（%）" value={population.femaleRatio * 100} min={0} max={100} step="any" onChange={(value) => updatePopulation({ femaleRatio: value / 100 })} />
      </div>
      <ListField label="职业词条（逗号、顿号或换行分隔，等概率抽取）" values={population.occupations} onChange={(occupations) => updatePopulation({ occupations })} />
      <details className="competition-advanced"><summary>姓名库与固定种子</summary>
        <p>当前 {population.surnames.length} 个姓氏、{population.givenNames.length} 个名字，可组合 {nameCapacity.toLocaleString('zh-CN')} 个不同姓名。姓名池足够时本批不重名；自定义词条不足时才会复用。</p>
        <NativeButton onClick={() => updatePopulation({ surnames: [...COMPETITION_SURNAMES], givenNames: [...COMPETITION_GIVEN_NAMES] })}>使用扩展姓名库</NativeButton>
        <ListField label="姓氏词条" values={population.surnames} onChange={(surnames) => updatePopulation({ surnames })} />
        <ListField label="名字词条" values={population.givenNames} onChange={(givenNames) => updatePopulation({ givenNames })} />
        <label className="competition-field"><span>固定种子</span><NativeTextField value={input.seed} maxLength={128} onChange={(event) => onChange({ ...input, seed: event.target.value })} /></label>
        <p>保留种子并只修改自己的得分，可比较同一批对手；“换一批对手”才更换种子。</p>
      </details>
    </section>
  </fieldset>
}