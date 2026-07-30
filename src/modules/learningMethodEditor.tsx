import { Plus, Save, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import {
  NativeButton,
  NativeSelectField,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import type { ConfigTemplate } from './configTemplateTypes'
import {
  LEARNING_GOAL_LABELS,
  LEARNING_METHOD_CATEGORY_LABELS,
  learningMethodFromTemplate,
} from './learningMethods'
import type {
  LearningAction,
  LearningGoal,
  LearningMethodCategory,
  LearningStep,
} from './learningTypes'

type LearningMethodEditorProps = {
  template: ConfigTemplate | null
  busy: boolean
  onCancel: () => void
  onSave: (input: {
    name: string
    description: string
    config: Record<string, unknown>
  }) => Promise<void>
}

const actionOptions: Array<{ value: LearningAction; label: string }> = [
  { value: 'read', label: '阅读观察' },
  { value: 'recall', label: '主动回忆' },
  { value: 'answer', label: '回答问题' },
  { value: 'explain', label: '解释说明' },
  { value: 'compare', label: '比较对照' },
  { value: 'solve', label: '解题操作' },
  { value: 'create', label: '创造产出' },
  { value: 'reflect', label: '反思判断' },
  { value: 'feedback', label: '检查反馈' },
  { value: 'schedule', label: '安排复习' },
]

const defaultSteps: LearningStep[] = [
  { key: 'prepare', action: 'reflect', title: '明确目标', prompt: '写下本次希望解决的问题和完成标准。' },
  { key: 'practice', action: 'solve', title: '完成练习', prompt: '围绕目标完成一次不依赖答案的尝试。' },
  { key: 'feedback', action: 'feedback', title: '检查反馈', prompt: '对照标准，记录差距并决定下一步。' },
]

export function LearningMethodEditor({
  template,
  busy,
  onCancel,
  onSave,
}: LearningMethodEditorProps) {
  const existing = template ? learningMethodFromTemplate(template) : null
  const [name, setName] = useState(existing?.name ?? '')
  const [summary, setSummary] = useState(existing?.summary ?? '')
  const [suitableFor, setSuitableFor] = useState(existing?.suitableFor ?? '')
  const [category, setCategory] = useState<LearningMethodCategory>(existing?.category ?? 'understanding')
  const [goal, setGoal] = useState<LearningGoal>(existing?.defaultGoal ?? 'understand')
  const [minutes, setMinutes] = useState(`${existing?.defaultMinutes ?? 15}`)
  const [steps, setSteps] = useState<LearningStep[]>(existing?.steps ?? defaultSteps)
  const [message, setMessage] = useState('')

  function updateStep(index: number, patch: Partial<LearningStep>) {
    setSteps((current) => current.map((step, stepIndex) => stepIndex === index ? { ...step, ...patch } : step))
  }

  async function save() {
    const normalizedName = name.trim()
    const normalizedSteps = steps
      .map((step) => ({ ...step, title: step.title.trim(), prompt: step.prompt.trim() }))
      .filter((step) => step.title)
    if (!normalizedName) {
      setMessage('请填写方法名称')
      return
    }
    if (normalizedSteps.length < 2) {
      setMessage('一个可执行的方法至少需要两个步骤')
      return
    }
    setMessage('')
    await onSave({
      name: normalizedName,
      description: summary.trim(),
      config: {
        id: existing?.id ?? `custom-${Date.now().toString(36)}`,
        version: (existing?.version ?? 0) + 1,
        category,
        defaultGoal: goal,
        defaultMinutes: Math.min(240, Math.max(1, Math.floor(Number(minutes) || 15))),
        evidence: 'supporting',
        summary: summary.trim(),
        suitableFor: suitableFor.trim() || '由用户定义的学习场景',
        steps: normalizedSteps,
      },
    })
  }

  return (
    <section className="learning-method-editor" aria-label={existing ? '编辑学习方法' : '创建学习方法'}>
      <header>
        <div>
          <span className="eyebrow">自定义方法</span>
          <h3>{existing ? `编辑“${existing.name}”` : '组合自己的学习流程'}</h3>
          <p>选择通用学习动作并排列步骤，保存后即可像内置方法一样使用。</p>
        </div>
        <NativeButton className="native-icon-action" type="button" title="关闭编辑器" onClick={onCancel}>
          <X size={18} />
        </NativeButton>
      </header>

      <div className="learning-method-editor-grid">
        <label className="learning-method-editor-field"><span>方法名称</span><NativeTextField value={name} disabled={Boolean(existing)} onChange={(event) => setName(event.target.value)} placeholder="例如：我的论文精读法" /></label>
        <label className="learning-method-editor-field"><span>一句话说明</span><NativeTextField value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="这个方法如何帮助学习" /></label>
        <label className="learning-method-editor-field"><span>适用场景</span><NativeTextField value={suitableFor} onChange={(event) => setSuitableFor(event.target.value)} placeholder="适合什么内容或问题" /></label>
        <label className="learning-method-editor-field"><span>默认时长（分钟）</span><NativeTextField type="number" min={1} max={240} value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
        <NativeSelectField<LearningMethodCategory>
          label="方法类别"
          value={category}
          onChange={setCategory}
          options={Object.entries(LEARNING_METHOD_CATEGORY_LABELS).map(([value, label]) => ({ value: value as LearningMethodCategory, label }))}
        />
        <NativeSelectField<LearningGoal>
          label="默认目标"
          value={goal}
          onChange={setGoal}
          options={Object.entries(LEARNING_GOAL_LABELS).map(([value, label]) => ({ value: value as LearningGoal, label }))}
        />
      </div>

      <div className="learning-method-editor-steps">
        <header><strong>学习步骤</strong><small>{steps.length} 个步骤</small></header>
        {steps.map((step, index) => (
          <article key={step.key}>
            <span>{index + 1}</span>
            <div>
              <label className="learning-method-editor-field"><span>步骤名称</span><NativeTextField value={step.title} onChange={(event) => updateStep(index, { title: event.target.value })} /></label>
              <NativeSelectField<LearningAction> label="学习动作" value={step.action} onChange={(action) => updateStep(index, { action })} options={actionOptions} />
              <label className="learning-method-editor-field learning-method-editor-prompt"><span>步骤说明</span><NativeTextArea rows={2} value={step.prompt} onChange={(event) => updateStep(index, { prompt: event.target.value })} /></label>
            </div>
            <NativeButton
              className="native-icon-action danger"
              type="button"
              title="删除步骤"
              disabled={steps.length <= 2}
              onClick={() => setSteps((current) => current.filter((_, stepIndex) => stepIndex !== index))}
            >
              <Trash2 size={16} />
            </NativeButton>
          </article>
        ))}
        <NativeButton
          className="native-action-button"
          type="button"
          disabled={steps.length >= 12}
          onClick={() => setSteps((current) => [...current, {
            key: `step-${Date.now().toString(36)}`,
            action: 'reflect',
            title: '',
            prompt: '',
          }])}
        >
          <Plus size={16} />
          <span>添加步骤</span>
        </NativeButton>
      </div>

      {message ? <p className="learning-inline-message" role="alert">{message}</p> : null}
      <footer>
        <NativeButton className="native-action-button" type="button" onClick={onCancel}>取消</NativeButton>
        <NativeButton className="native-action-button primary" type="button" disabled={busy} onClick={() => void save()}>
          <Save size={16} />
          <span>保存方法</span>
        </NativeButton>
      </footer>
    </section>
  )
}
