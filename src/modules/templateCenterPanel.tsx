import { Copy, Database, FileInput, RefreshCw, Save, Settings2, Shuffle, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { MaterialGroup } from './appSupport'
import type { ConfigTemplate, ConfigTemplateType } from './configTemplateTypes'
import {
  NativeButton,
  NativeEmptyState,
  NativeSegmentedControl,
  NativeSelectField,
  NativeTextField,
  type NativeSelectOption,
} from '../ui/native'

const templateTypeOptions = [
  { value: 'random', label: '随机模板' },
  { value: 'display', label: '展示模板' },
  { value: 'import', label: '导入模板' },
] satisfies Array<{ value: ConfigTemplateType; label: string }>

const templateTypeLabels: Record<ConfigTemplateType, string> = {
  random: '随机',
  display: '展示',
  import: '导入',
}

const templateTypeIcons: Record<ConfigTemplateType, typeof Shuffle> = {
  random: Shuffle,
  display: Settings2,
  import: FileInput,
}

export type TemplateCenterPanelProps = {
  activeType: ConfigTemplateType
  busy: boolean
  groups: MaterialGroup[]
  selectedGroupId: number | null
  statusOk: boolean
  templates: ConfigTemplate[]
  onApplyTemplate: (template: ConfigTemplate, targetGroupId: number | null) => Promise<boolean>
  onCopyTemplate: (template: ConfigTemplate) => Promise<boolean>
  onDeleteTemplate: (template: ConfigTemplate) => Promise<boolean>
  onRefreshTemplates: () => void | Promise<void>
  onSaveCurrentTemplate: (templateType: ConfigTemplateType, name: string) => Promise<boolean>
  onTypeChange: (templateType: ConfigTemplateType) => void
}

// 中文注释：模板中心只负责通用交互；具体配置采样和应用由 App 注入，方便后续扩展新模板类型。
export function TemplateCenterPanel({
  activeType,
  busy,
  groups,
  selectedGroupId,
  statusOk,
  templates,
  onApplyTemplate,
  onCopyTemplate,
  onDeleteTemplate,
  onRefreshTemplates,
  onSaveCurrentTemplate,
  onTypeChange,
}: TemplateCenterPanelProps) {
  const [templateName, setTemplateName] = useState('')
  const [targetGroupValue, setTargetGroupValue] = useState(() => `${selectedGroupId ?? groups[0]?.id ?? ''}`)
  const [panelBusy, setPanelBusy] = useState(false)
  const [message, setMessage] = useState('')
  const filteredTemplates = useMemo(
    () => templates.filter((template) => template.templateType === activeType),
    [activeType, templates],
  )
  const groupOptions = useMemo<NativeSelectOption<string>[]>(
    () => groups.map((group) => ({ value: `${group.id}`, label: group.name })),
    [groups],
  )
  const disabled = busy || panelBusy || !statusOk
  const targetGroupId = Number(targetGroupValue) || selectedGroupId || groups[0]?.id || null

  useEffect(() => {
    if (!targetGroupValue && (selectedGroupId || groups[0]?.id)) {
      setTargetGroupValue(`${selectedGroupId ?? groups[0]?.id}`)
    }
  }, [groups, selectedGroupId, targetGroupValue])

  async function runTemplateAction(action: () => Promise<boolean>) {
    setPanelBusy(true)
    setMessage('')
    try {
      const ok = await action()
      if (ok) setMessage('操作已完成')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作失败')
    } finally {
      setPanelBusy(false)
    }
  }

  async function saveCurrentTemplate() {
    const name = templateName.trim()
    if (!name) {
      setMessage('请填写模板名称')
      return
    }
    await runTemplateAction(async () => {
      const ok = await onSaveCurrentTemplate(activeType, name)
      if (ok) setTemplateName('')
      return ok
    })
  }

  return (
    <section className="system-settings-card template-center-panel">
      <div className="system-settings-card-head template-center-head">
        <div>
          <span className="eyebrow">模板</span>
          <strong>配置模板中心</strong>
          <small>共 {templates.length} 个 · 当前 {filteredTemplates.length} 个</small>
        </div>
        <div className="template-center-actions">
          <NativeButton className="native-action-button" type="button" onClick={() => void onRefreshTemplates()} disabled={disabled}>
            <RefreshCw size={16} />
            <span>{panelBusy ? '处理中' : '刷新'}</span>
          </NativeButton>
        </div>
      </div>

      <div className="template-center-toolbar">
        <NativeSegmentedControl<ConfigTemplateType>
          className="template-center-tabs"
          label="模板类型"
          onChange={onTypeChange}
          options={templateTypeOptions}
          value={activeType}
        />
        {activeType !== 'import' && groupOptions.length ? (
          <NativeSelectField<string>
            label="目标素材库"
            onChange={setTargetGroupValue}
            options={groupOptions}
            value={targetGroupValue}
          />
        ) : null}
      </div>

      <form className="template-center-save" onSubmit={(event) => {
        event.preventDefault()
        void saveCurrentTemplate()
      }}>
        <NativeTextField
          aria-label="模板名称"
          onChange={(event) => setTemplateName(event.target.value)}
          placeholder={`${templateTypeLabels[activeType]}模板名称`}
          value={templateName}
        />
        <NativeButton className="native-action-button primary" type="submit" disabled={disabled}>
          <Save size={16} />
          <span>保存当前</span>
        </NativeButton>
      </form>

      <div className="template-center-summary" aria-label="模板统计">
        {templateTypeOptions.map((option) => {
          const Icon = templateTypeIcons[option.value]
          const count = templates.filter((template) => template.templateType === option.value).length
          return (
            <span key={option.value}>
              <Icon size={16} />
              <small>{option.label}</small>
              <strong>{count}</strong>
            </span>
          )
        })}
      </div>

      {message ? <div className="tag-center-error">{message}</div> : null}

      {filteredTemplates.length ? (
        <div className="template-center-list">
          {filteredTemplates.map((template) => {
            const Icon = templateTypeIcons[template.templateType]
            const sourceGroup = groups.find((group) => group.id === template.sourceGroupId)
            return (
              <article className="template-center-row" key={template.id}>
                <div className="template-center-row-main">
                  <strong>
                    <Icon size={16} />
                    {template.name}
                  </strong>
                  <small>
                    {sourceGroup ? `来源：${sourceGroup.name} · ` : ''}
                    {template.updatedAt ? `更新：${template.updatedAt}` : '未记录更新时间'}
                  </small>
                </div>
                <div className="template-center-row-actions">
                  <NativeButton
                    className="native-icon-action"
                    type="button"
                    title="应用模板"
                    onClick={() => void runTemplateAction(() => onApplyTemplate(template, activeType === 'import' ? null : targetGroupId))}
                    disabled={disabled || (activeType !== 'import' && !targetGroupId)}
                  >
                    <Upload size={15} />
                  </NativeButton>
                  <NativeButton className="native-icon-action" type="button" title="复制模板" onClick={() => void runTemplateAction(() => onCopyTemplate(template))} disabled={disabled}>
                    <Copy size={15} />
                  </NativeButton>
                  <NativeButton className="native-icon-action" type="button" title="删除模板" onClick={() => void runTemplateAction(() => onDeleteTemplate(template))} disabled={disabled}>
                    <Trash2 size={15} />
                  </NativeButton>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <NativeEmptyState
          title="暂无模板"
          description={statusOk ? '保存当前配置后可在这里复用。' : '数据库连接后可读取模板。'}
          icon={<Database size={22} />}
        />
      )}
    </section>
  )
}
