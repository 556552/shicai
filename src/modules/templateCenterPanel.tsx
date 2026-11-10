import {
  Brain,
  Copy,
  Database,
  FileInput,
  GraduationCap,
  Images,
  Layers,
  Lightbulb,
  Pencil,
  Save,
  Settings2,
  Shuffle,
  Trash2,
  Upload,
  Utensils,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import drawLotsIcon from '../assets/settings/scene-draw-lots.svg'
import rollCallIcon from '../assets/settings/scene-roll-call.svg'
import questionPracticeIcon from '../assets/settings/scene-question-practice.svg'
import dailyReadingIcon from '../assets/settings/scene-daily-reading.svg'
import type { MaterialGroup } from './appSupport'
import type { ConfigTemplate, ConfigTemplateType, SceneTemplateCreation } from './configTemplateTypes'
import {
  BUILT_IN_SCENE_TEMPLATE_PACKAGES,
  nextSceneGroupName,
  normalizeSceneTemplatePackage,
  scenePackageFeatureSummary,
  type BuiltInSceneTemplatePackage,
} from './sceneTemplatePackages'
import { MaterialLibraryCreateDialog } from './MaterialLibraryCreateDialog'
import {
  NativeButton,
  NativeEmptyState,
  NativeSegmentedControl,
  NativeSelectField,
  NativeTextArea,
  NativeTextField,
  type NativeSelectOption,
} from '../ui/native'

const templateTypeOptions = [
  { value: 'scene', label: '场景模板包' },
  { value: 'random', label: '随机模板' },
  { value: 'display', label: '展示模板' },
  { value: 'import', label: '导入模板' },
] satisfies Array<{ value: ConfigTemplateType; label: string }>

const templateTypeLabels: Record<ConfigTemplateType, string> = {
  scene: '场景',
  random: '随机',
  display: '展示',
  import: '导入',
  learning: '学习',
}

const templateTypeIcons: Record<ConfigTemplateType, typeof Shuffle> = {
  scene: Layers,
  random: Shuffle,
  display: Settings2,
  import: FileInput,
  learning: GraduationCap,
}

// 中文注释：设计提供的场景图标保持原生 22px；其他可扩展场景沿用通用图标。
const sceneIconAssets: Record<string, string> = {
  'draw-lots': drawLotsIcon,
  'roll-call': rollCallIcon,
  'question-practice': questionPracticeIcon,
  'daily-reading': dailyReadingIcon,
}

const sceneIcons: Record<string, typeof Shuffle> = {
  'meeting-agenda': Layers,
  'menu-choice': Utensils,
  'content-ideas': Lightbulb,
  'memory-cards': Brain,
  'image-inspiration-wall': Images,
}

export type TemplateCenterPanelProps = {
  activeType: ConfigTemplateType
  busy: boolean
  groups: MaterialGroup[]
  selectedGroupId: number | null
  statusOk: boolean
  templates: ConfigTemplate[]
  onApplyScenePackage: (scene: BuiltInSceneTemplatePackage, targetGroupId: number | null, creation?: SceneTemplateCreation) => Promise<boolean>
  onApplyTemplate: (template: ConfigTemplate, targetGroupId: number | null, creation?: SceneTemplateCreation) => Promise<boolean>
  onCopyTemplate: (template: ConfigTemplate) => Promise<boolean>
  onDeleteTemplate: (template: ConfigTemplate) => Promise<boolean>
  onRefreshTemplates: () => void | Promise<void>
  onSaveCurrentTemplate: (templateType: ConfigTemplateType, name: string) => Promise<boolean>
  onSaveScenePackage: (name: string, description: string | null, config: Record<string, unknown>) => Promise<boolean>
  onTypeChange: (templateType: ConfigTemplateType) => void
}

type PendingSceneCreation = {
  name: string
  groupId: number | null
  apply: (targetGroupId: number | null, creation?: SceneTemplateCreation) => Promise<boolean>
  successMessage: string
}

// 中文注释：模板中心只负责通用交互；场景目录和配置应用仍由独立数据层编排，避免为每个场景增加页面。
export function TemplateCenterPanel({
  activeType,
  busy,
  groups,
  selectedGroupId,
  statusOk,
  templates,
  onApplyScenePackage,
  onApplyTemplate,
  onCopyTemplate,
  onDeleteTemplate,
  onRefreshTemplates,
  onSaveCurrentTemplate,
  onSaveScenePackage,
  onTypeChange,
}: TemplateCenterPanelProps) {
  const [templateName, setTemplateName] = useState('')
  const [targetGroupValue, setTargetGroupValue] = useState('new')
  const [panelBusy, setPanelBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [editingTemplateId, setEditingTemplateId] = useState<number | null>(null)
  const [sceneDescription, setSceneDescription] = useState('')
  const [sceneConfigText, setSceneConfigText] = useState('')
  const [sceneCreation, setSceneCreation] = useState<PendingSceneCreation | null>(null)
  const filteredTemplates = useMemo(
    () => templates.filter((template) => template.templateType === activeType),
    [activeType, templates],
  )
  const groupOptions = useMemo<NativeSelectOption<string>[]>(
    () => groups.map((group) => ({ value: `${group.id}`, label: group.name })),
    [groups],
  )
  const sceneGroupOptions = useMemo<NativeSelectOption<string>[]>(
    () => [{ value: 'new', label: '新建素材库（推荐）' }, ...groupOptions],
    [groupOptions],
  )
  const disabled = busy || panelBusy || !statusOk
  const defaultTargetGroupValue = `${selectedGroupId ?? groups[0]?.id ?? ''}`
  const hasSelectedTarget = groupOptions.some((option) => option.value === targetGroupValue)
  const effectiveTargetGroupValue = activeType === 'scene'
    ? targetGroupValue === 'new' || hasSelectedTarget ? targetGroupValue : 'new'
    : hasSelectedTarget ? targetGroupValue : defaultTargetGroupValue
  const targetGroupId = activeType === 'scene' && effectiveTargetGroupValue === 'new'
    ? null
    : Number(effectiveTargetGroupValue) || selectedGroupId || groups[0]?.id || null

  async function runTemplateAction(action: () => Promise<boolean>, successMessage = '操作已完成') {
    setPanelBusy(true)
    setMessage('')
    try {
      const ok = await action()
      if (ok) setMessage(successMessage)
      return ok
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作失败')
      return false
    } finally {
      setPanelBusy(false)
    }
  }

  function applyScene(
    config: Record<string, unknown>,
    apply: PendingSceneCreation['apply'],
    successMessage = '场景已创建，可在生成器继续调整',
  ) {
    if (targetGroupId !== null) {
      void runTemplateAction(() => apply(targetGroupId), successMessage)
      return
    }
    const normalized = normalizeSceneTemplatePackage(config)
    if (!normalized) {
      setMessage('场景模板包格式无效')
      return
    }
    // 内置与自定义场景共用命名弹窗；已有库的应用和自动安装流程保持直接执行。
    setSceneCreation({
      name: nextSceneGroupName(normalized.material.groupName, groups),
      groupId: null,
      apply,
      successMessage,
    })
  }

  async function createScene(name: string) {
    if (!sceneCreation) return false
    let createdGroupId = sceneCreation.groupId
    const ok = await runTemplateAction(() => sceneCreation.apply(createdGroupId, {
      name,
      onCreated: (groupId) => {
        createdGroupId = groupId
        setSceneCreation((current) => current ? { ...current, groupId } : current)
      },
    }), sceneCreation.successMessage)
    // 已建库但应用失败时，取消后再次操作也默认继续该库，避免重复创建。
    if (!ok && createdGroupId !== null) setTargetGroupValue(`${createdGroupId}`)
    return ok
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

  async function saveBuiltInScene(scene: BuiltInSceneTemplatePackage) {
    await runTemplateAction(
      () => onSaveScenePackage(`内置 · ${scene.name}`, scene.description, scene.config),
      `“${scene.name}”已保存到我的场景包`,
    )
  }

  function openSceneEditor(template: ConfigTemplate) {
    setEditingTemplateId(template.id)
    setSceneDescription(template.description ?? '')
    setSceneConfigText(JSON.stringify(template.config, null, 2))
    setMessage('')
  }

  async function saveEditedScene(template: ConfigTemplate) {
    let config: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(sceneConfigText)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('配置根节点必须是 JSON 对象')
      config = parsed as Record<string, unknown>
    } catch (error) {
      setMessage(error instanceof Error ? `JSON 格式错误：${error.message}` : 'JSON 格式错误')
      return
    }
    const ok = await runTemplateAction(
      () => onSaveScenePackage(template.name, sceneDescription.trim() || null, config),
      '场景模板包已更新',
    )
    if (ok) setEditingTemplateId(null)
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
        {activeType !== 'import' && (activeType === 'scene' || groupOptions.length) ? (
          <NativeSelectField<string>
            label={activeType === 'scene' ? '应用位置' : '目标素材库'}
            onChange={setTargetGroupValue}
            options={activeType === 'scene' ? sceneGroupOptions : groupOptions}
            value={effectiveTargetGroupValue}
          />
        ) : null}
      </div>

      {activeType === 'scene' ? (
        <>
          <div className="scene-template-intro">
            <div>
              <strong>选择场景，一键得到可继续修改的工作流</strong>
              <small>包含素材结构、随机规则、展示方式、导入预设和自动化参数；后台任务不会被擅自开启。</small>
            </div>
          </div>
          <div className="scene-template-catalog" aria-label="内置场景模板包">
            {BUILT_IN_SCENE_TEMPLATE_PACKAGES.map((scene) => {
              const Icon = sceneIcons[scene.id] ?? Layers
              return (
                <article className="scene-template-card" key={scene.id}>
                  <div className="scene-template-card-head">
                    <span>{sceneIconAssets[scene.id] ? <img src={sceneIconAssets[scene.id]} alt="" /> : <Icon size={22} />}</span>
                    <strong>{scene.name}</strong>
                  </div>
                  <small>{scene.description}</small>
                  <div className="scene-template-highlights">
                    {scene.highlights.map((highlight) => <span key={highlight}>{highlight}</span>)}
                  </div>
                  <div className="scene-template-card-actions">
                    <NativeButton
                      className="native-action-button primary"
                      type="button"
                      disabled={disabled}
                      onClick={() => applyScene(
                        scene.config,
                        (groupId, creation) => onApplyScenePackage(scene, groupId, creation),
                        `“${scene.name}”已创建，可在生成器继续调整`,
                      )}
                    >
                      <span>一键创建</span>
                    </NativeButton>
                    <NativeButton
                      className="native-action-button"
                      type="button"
                      disabled={disabled}
                      onClick={() => void saveBuiltInScene(scene)}
                    >
                      <span>保存模板包</span>
                    </NativeButton>
                  </div>
                </article>
              )
            })}
          </div>
          <div className="scene-template-saved-head">
            <strong>我的场景模板包</strong>
            <small>可复制、编辑，也可通过“开放与集成”的模板 JSON 导入导出。</small>
          </div>
        </>
      ) : (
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
      )}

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
            const editing = template.templateType === 'scene' && editingTemplateId === template.id
            return (
              <article className={`template-center-row${editing ? ' editing' : ''}`} key={template.id}>
                <div className="template-center-row-content">
                  <div className="template-center-row-main">
                    <strong>
                      <Icon size={16} />
                      {template.name}
                    </strong>
                    <small>
                      {template.templateType === 'scene'
                        ? `${scenePackageFeatureSummary(template.config)} · `
                        : sourceGroup ? `来源：${sourceGroup.name} · ` : ''}
                      {template.updatedAt ? `更新：${template.updatedAt}` : '未记录更新时间'}
                    </small>
                  </div>
                  <div className="template-center-row-actions">
                    <NativeButton
                      className="native-icon-action"
                      type="button"
                      title={template.templateType === 'scene' ? '创建场景' : '应用模板'}
                      onClick={() => {
                        if (template.templateType === 'scene') {
                          applyScene(template.config, (groupId, creation) => onApplyTemplate(template, groupId, creation))
                        } else void runTemplateAction(() => onApplyTemplate(template, activeType === 'import' ? null : targetGroupId))
                      }}
                      disabled={disabled || ((activeType === 'random' || activeType === 'display') && !targetGroupId)}
                    >
                      <Upload size={15} />
                    </NativeButton>
                    {template.templateType === 'scene' ? (
                      <NativeButton className="native-icon-action" type="button" title="编辑模板包" onClick={() => openSceneEditor(template)} disabled={disabled}>
                        <Pencil size={15} />
                      </NativeButton>
                    ) : null}
                    <NativeButton className="native-icon-action" type="button" title="复制模板" onClick={() => void runTemplateAction(() => onCopyTemplate(template))} disabled={disabled}>
                      <Copy size={15} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" type="button" title="删除模板" onClick={() => void runTemplateAction(() => onDeleteTemplate(template))} disabled={disabled}>
                      <Trash2 size={15} />
                    </NativeButton>
                  </div>
                </div>
                {editing ? (
                  <div className="scene-template-editor">
                    <NativeTextField
                      aria-label="场景模板包说明"
                      placeholder="模板包说明"
                      value={sceneDescription}
                      onChange={(event) => setSceneDescription(event.target.value)}
                    />
                    <NativeTextArea
                      aria-label="场景模板包 JSON 配置"
                      className="code-textarea"
                      rows={12}
                      spellCheck={false}
                      value={sceneConfigText}
                      onChange={(event) => setSceneConfigText(event.target.value)}
                    />
                    <div className="scene-template-editor-actions">
                      <NativeButton className="native-action-button" type="button" onClick={() => setEditingTemplateId(null)} disabled={disabled}>取消</NativeButton>
                      <NativeButton className="native-action-button primary" type="button" onClick={() => void saveEditedScene(template)} disabled={disabled}>
                          <span>保存修改</span>
                      </NativeButton>
                    </div>
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      ) : (
        <NativeEmptyState
          title={activeType === 'scene' ? '还没有自定义场景包' : '还没有模板'}
          description={statusOk
            ? activeType === 'scene' ? '可保存上方内置模板包，再复制或编辑配置。' : '保存当前配置后可在这里复用。'
            : '素材库就绪后可读取模板。'}
          icon={<Database size={22} />}
        />
      )}
      {sceneCreation ? (
        <MaterialLibraryCreateDialog
          busy={busy || panelBusy}
          description="创建素材库后应用所选场景的素材、随机规则和展示配置。"
          disabled={!statusOk}
          name={sceneCreation.name}
          nameHint={sceneCreation.groupId !== null ? '素材库已创建，重试会继续应用场景配置。' : undefined}
          nameReadOnly={sceneCreation.groupId !== null}
          onClose={() => setSceneCreation(null)}
          onCreate={createScene}
          onNameChange={(name) => setSceneCreation((current) => current ? { ...current, name } : current)}
          submitLabel={sceneCreation.groupId !== null ? '继续应用场景' : '创建并应用场景'}
        />
      ) : null}
    </section>
  )
}
