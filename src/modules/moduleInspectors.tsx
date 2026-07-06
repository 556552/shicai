import {
  Clock3,
  Download,
  FileText,
  History,
  ImagePlus,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react'
import {
  displayFieldSourceDetail,
  editableDisplayConfig,
  formatFieldMappings,
  parseFieldMappings,
  splitDisplayConfigList,
  updateDisplayFieldSourceDetail,
  type DisplayConfigFeedback,
  type DisplayConfigIssue,
  type DisplayConfigSuggestionAction,
  type MaterialGroup,
  type MemorySummary,
} from './appSupport'
import {
  DISPLAY_PRESETS,
  displayModeLabel,
  type MaterialGroupDisplayConfig,
  type ResultDisplayMode,
} from '../displayEngine'
import { NativeButton, NativeInspectorSection, NativeMenu, NativeTextField } from '../ui/native'

export type DisplayConfigInspectorPanelProps = {
  groupName: string
  config: MaterialGroupDisplayConfig
  feedback?: DisplayConfigFeedback | null
  issues: DisplayConfigIssue[]
  statusOk: boolean
  busy: boolean
  onApplyPreset: () => void
  onSave: () => void | Promise<void>
  onUpdateConfig: (updater: (config: MaterialGroupDisplayConfig) => MaterialGroupDisplayConfig) => void
}

function displaySuggestionActionLabel(action: DisplayConfigSuggestionAction) {
  if (action === 'set_table_mode') return '切到表格'
  if (action === 'set_field_mapping') return '套用字段'
  if (action === 'enable_reader') return '开启阅读'
  if (action === 'enable_raw_fallback') return '开启兜底'
  return '开启诊断'
}

function displayFeedbackModeLabel(mode: string | null) {
  if (!mode) return ''
  if (mode === 'reader') return '阅读'
  if ((['auto', 'card', 'list', 'table', 'raw'] as string[]).includes(mode)) return displayModeLabel(mode as ResultDisplayMode)
  return mode
}

function applyDisplaySuggestionAction(
  action: DisplayConfigSuggestionAction,
  onUpdateConfig: DisplayConfigInspectorPanelProps['onUpdateConfig'],
) {
  onUpdateConfig((current) => {
    const editable = editableDisplayConfig(current)
    if (action === 'set_table_mode') {
      return {
        ...editable,
        defaultMode: 'table',
      }
    }
    if (action === 'set_field_mapping') {
      const tablePreset = DISPLAY_PRESETS.find((preset) => preset.id === 'table')?.config ?? {}
      return {
        ...editable,
        defaultMode: 'table',
        presetId: 'table',
        fieldLabels: editable.fieldLabels?.length ? editable.fieldLabels : tablePreset.fieldLabels ?? ['编号', '名称', '分类', '动作', '结果'],
      }
    }
    if (action === 'enable_reader') {
      return {
        ...editable,
        preferReaderForLongText: true,
      }
    }
    if (action === 'enable_raw_fallback') {
      return {
        ...editable,
        forceRawWhenLowConfidence: true,
      }
    }
    return {
      ...editable,
      featureFlags: {
        ...editable.featureFlags,
        diagnostics: true,
      },
    }
  })
}

// 中文注释：是什么：DisplayConfigInspectorPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function DisplayConfigInspectorPanel({
  groupName,
  config,
  feedback,
  issues,
  statusOk,
  busy,
  onApplyPreset,
  onSave,
  onUpdateConfig,
}: DisplayConfigInspectorPanelProps) {
  return (
    <div className="display-config-panel">
      <div className="display-config-head">
        <div>
          <strong>素材库展示配置</strong>
          <small>{groupName} · 影响自动展示算法</small>
        </div>
        <NativeButton
          className="native-action-button"
          type="button"
          onClick={onApplyPreset}
          disabled={!statusOk || busy}
        >
          <Undo2 size={16} />
          <span>应用预设</span>
        </NativeButton>
        <NativeButton
          className="native-action-button"
          type="button"
          onClick={onSave}
          disabled={!statusOk || busy}
        >
          <Save size={16} />
          <span>保存</span>
        </NativeButton>
      </div>
      <div className="display-feedback-panel">
        <div className="display-feedback-head">
          <div>
            <strong>展示质量建议</strong>
            <small>{feedback?.totalCount ? `近 ${feedback.observationWindowDays} 天 ${feedback.totalCount} 次反馈` : '暂无展示反馈'}</small>
          </div>
          {feedback?.topPreferredMode ? <em>{displayFeedbackModeLabel(feedback.topPreferredMode)}</em> : null}
        </div>
        {feedback?.totalCount ? (
          <>
            <div className="display-feedback-summary">
              <span>
                <small>平均分</small>
                <strong>{feedback.averageScore}</strong>
              </span>
              <span>
                <small>低分</small>
                <strong>{feedback.lowQualityCount}</strong>
              </span>
              <span>
                <small>展开</small>
                <strong>{feedback.expandCount}</strong>
              </span>
              <span>
                <small>复制 / 反馈</small>
                <strong>{feedback.copyCount} / {feedback.feedbackCount}</strong>
              </span>
            </div>
            {feedback.suggestions.length ? (
              <div className="display-feedback-list">
                {feedback.suggestions.map((suggestion) => (
                  <span className={suggestion.level} key={suggestion.code}>
                    <strong>{suggestion.title}</strong>
                    <em>{suggestion.message}</em>
                    {suggestion.action ? (
                      <NativeButton
                        className="native-action-button"
                        type="button"
                        onClick={() => applyDisplaySuggestionAction(suggestion.action!, onUpdateConfig)}
                        disabled={!statusOk || busy}
                      >
                        <Sparkles size={15} />
                        <span>{displaySuggestionActionLabel(suggestion.action)}</span>
                      </NativeButton>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : (
              <small className="display-feedback-empty">当前反馈未指向明确配置调整。</small>
            )}
            {feedback.topRiskFlags.length ? (
              <small className="display-feedback-risk">
                高频风险：{feedback.topRiskFlags.map((item) => `${item.flag} ${item.count}`).join('，')}
              </small>
            ) : null}
          </>
        ) : (
          <small className="display-feedback-empty">产生复制、展开或问题反馈后会在这里汇总。</small>
        )}
      </div>
      <div className="display-config-grid">
        <label>
          <span>展示预设</span>
          <NativeMenu
            value={config.presetId ?? 'default'}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                presetId: event.target.value as MaterialGroupDisplayConfig['presetId'],
              }))
            }
          >
            {DISPLAY_PRESETS.map(
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (preset) => (
              <option value={preset.id} key={preset.id}>
                {preset.label}
              </option>
            ))}
          </NativeMenu>
        </label>
        <label>
          <span>默认模式</span>
          <NativeMenu
            value={config.defaultMode ?? 'auto'}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                defaultMode: event.target.value as ResultDisplayMode,
              }))
            }
          >
            {(['auto', 'card', 'list', 'table', 'raw'] as const).map(
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (mode) => (
              <option value={mode} key={mode}>
                {displayModeLabel(mode)}
              </option>
            ))}
          </NativeMenu>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.preferReaderForLongText !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                preferReaderForLongText: event.target.checked,
              }))
            }
          />
          <span>长文本优先阅读模式</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={Boolean(config.forceRawWhenLowConfidence)}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                forceRawWhenLowConfidence: event.target.checked,
              }))
            }
          />
          <span>低置信度自动原文</span>
        </label>
        <label>
          <span>字段标签</span>
          <NativeTextField
            value={(config.fieldLabels ?? []).join('，')}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                fieldLabels: splitDisplayConfigList(event.target.value),
              }))
            }
            placeholder="编号，模块，动作，结果"
          />
        </label>
        <label>
          <span>字段映射</span>
          <NativeTextField
            value={formatFieldMappings(config.fieldMappings)}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                fieldMappings: parseFieldMappings(event.target.value),
              }))
            }
            placeholder="0:编号:id，1:模块:module，2:动作:action"
          />
        </label>
        <label>
          <span>字段来源</span>
          <NativeMenu
            value={config.fieldSource?.type ?? 'auto'}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => {
                const editable = editableDisplayConfig(current)
                return {
                  ...editable,
                  fieldSource: {
                    ...editable.fieldSource,
                    type: event.target.value as NonNullable<MaterialGroupDisplayConfig['fieldSource']>['type'],
                  },
                }
              })
            }
          >
            <option value="auto">自动识别</option>
            <option value="separator">按分隔符</option>
            <option value="line">按行</option>
            <option value="regex">按正则</option>
            <option value="json">按 JSON</option>
          </NativeMenu>
        </label>
        <label>
          <span>分隔符</span>
          <NativeMenu
            value={config.fieldSource?.separator ?? 'auto'}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => {
                const editable = editableDisplayConfig(current)
                return {
                  ...editable,
                  fieldSource: {
                    ...editable.fieldSource,
                    separator: event.target.value as NonNullable<MaterialGroupDisplayConfig['fieldSource']>['separator'],
                  },
                }
              })
            }
            disabled={(config.fieldSource?.type ?? 'auto') !== 'separator'}
          >
            <option value="auto">自动</option>
            <option value="tab">Tab</option>
            <option value="space">空格</option>
            <option value="comma">逗号</option>
            <option value="pipe">竖线</option>
            <option value="custom">自定义</option>
          </NativeMenu>
        </label>
        <label>
          <span>自定义分隔/正则</span>
          <NativeTextField
            value={displayFieldSourceDetail(config)}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => updateDisplayFieldSourceDetail(current, event.target.value))
            }
            placeholder="自定义分隔符，或正则捕获表达式"
          />
        </label>
        <label>
          <span>动作词</span>
          <NativeTextField
            value={(config.actionWords ?? []).join('，')}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                actionWords: splitDisplayConfigList(event.target.value),
              }))
            }
            placeholder="新增，编辑，查询，导入"
          />
        </label>
        <label>
          <span>结果词</span>
          <NativeTextField
            value={(config.resultWords ?? []).join('，')}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                resultWords: splitDisplayConfigList(event.target.value),
              }))
            }
            placeholder="形成，支撑，提升，沉淀"
          />
        </label>
        <label>
          <span>标题模板</span>
          <NativeTextField
            value={config.templates?.title ?? ''}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                templates: {
                  ...editableDisplayConfig(current).templates,
                  title: event.target.value,
                },
              }))
            }
            placeholder="{{编号}} {{模块}}"
          />
        </label>
        <label>
          <span>摘要模板</span>
          <NativeTextField
            value={config.templates?.summary ?? ''}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                templates: {
                  ...editableDisplayConfig(current).templates,
                  summary: event.target.value,
                },
              }))
            }
            placeholder="{{动作}} -> {{结果}}"
          />
        </label>
        <label>
          <span>复制模板</span>
          <NativeTextField
            value={config.templates?.copy ?? ''}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                templates: {
                  ...editableDisplayConfig(current).templates,
                  copy: event.target.value,
                },
              }))
            }
            placeholder="{{编号}} {{模块}} - {{动作}} -> {{结果}}"
          />
        </label>
        <label>
          <span>阅读行距</span>
          <NativeMenu
            value={config.reader?.lineHeight ?? 'standard'}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                reader: {
                  ...editableDisplayConfig(current).reader,
                  lineHeight: event.target.value as NonNullable<MaterialGroupDisplayConfig['reader']>['lineHeight'],
                },
              }))
            }
          >
            <option value="compact">紧凑</option>
            <option value="standard">标准</option>
            <option value="relaxed">舒展</option>
          </NativeMenu>
        </label>
        <label>
          <span>阅读字号</span>
          <NativeMenu
            value={config.reader?.fontScale ?? 'standard'}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                reader: {
                  ...editableDisplayConfig(current).reader,
                  fontScale: event.target.value as NonNullable<MaterialGroupDisplayConfig['reader']>['fontScale'],
                },
              }))
            }
          >
            <option value="small">小</option>
            <option value="standard">标准</option>
            <option value="large">大</option>
          </NativeMenu>
        </label>
        <label>
          <span>高亮词</span>
          <NativeTextField
            value={(config.reader?.highlightKeywords ?? []).join('，')}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                reader: {
                  ...editableDisplayConfig(current).reader,
                  highlightKeywords: splitDisplayConfigList(event.target.value),
                },
              }))
            }
            placeholder="风险，重点，答案"
          />
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.markdown?.enabled !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                markdown: {
                  ...editableDisplayConfig(current).markdown,
                  enabled: event.target.checked,
                },
              }))
            }
          />
          <span>启用 Markdown 展示</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.markdown?.autoDetect !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                markdown: {
                  ...editableDisplayConfig(current).markdown,
                  autoDetect: event.target.checked,
                },
              }))
            }
          />
          <span>自动识别 Markdown</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.markdown?.renderMermaid !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                markdown: {
                  ...editableDisplayConfig(current).markdown,
                  renderMermaid: event.target.checked,
                },
              }))
            }
          />
          <span>渲染 Mermaid 流程图</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.markdown?.highlightCode !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                markdown: {
                  ...editableDisplayConfig(current).markdown,
                  highlightCode: event.target.checked,
                },
              }))
            }
          />
          <span>代码语法高亮</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.markdown?.showLineNumbers !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                markdown: {
                  ...editableDisplayConfig(current).markdown,
                  showLineNumbers: event.target.checked,
                },
              }))
            }
          />
          <span>代码显示行号</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.markdown?.showCodeHeader !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                markdown: {
                  ...editableDisplayConfig(current).markdown,
                  showCodeHeader: event.target.checked,
                },
              }))
            }
          />
          <span>代码显示工具栏</span>
        </label>
        <label>
          <span>代码高亮字符上限</span>
          <NativeTextField
            type="number"
            min={500}
            max={100000}
            step={500}
            value={config.markdown?.maxHighlightChars ?? 20000}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                markdown: {
                  ...editableDisplayConfig(current).markdown,
                  maxHighlightChars: Number(event.target.value),
                },
              }))
            }
          />
        </label>
        <label>
          <span>Markdown 字符上限</span>
          <NativeTextField
            type="number"
            min={1000}
            max={100000}
            step={1000}
            value={config.markdown?.maxRenderChars ?? 30000}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                markdown: {
                  ...editableDisplayConfig(current).markdown,
                  maxRenderChars: Number(event.target.value),
                },
              }))
            }
          />
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={Boolean(config.featureFlags?.diagnostics)}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                featureFlags: {
                  ...editableDisplayConfig(current).featureFlags,
                  diagnostics: event.target.checked,
                },
              }))
            }
          />
          <span>素材库默认诊断</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.featureFlags?.visualScoring !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                featureFlags: {
                  ...editableDisplayConfig(current).featureFlags,
                  visualScoring: event.target.checked,
                },
              }))
            }
          />
          <span>启用视觉质量评分</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.featureFlags?.worker !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                featureFlags: {
                  ...editableDisplayConfig(current).featureFlags,
                  worker: event.target.checked,
                },
              }))
            }
          />
          <span>Web Worker 异步排版</span>
        </label>
        <label className="native-toggle">
          <NativeTextField
            type="checkbox"
            checked={config.featureFlags?.safeRenderer !== false}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                featureFlags: {
                  ...editableDisplayConfig(current).featureFlags,
                  safeRenderer: event.target.checked,
                },
              }))
            }
          />
          <span>安全渲染兜底</span>
        </label>
        <label>
          <span>算法版本</span>
          <NativeMenu
            value={config.algorithmVariant ?? 'stable'}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) =>
              onUpdateConfig(
                /* 中文注释：是什么：onUpdateConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 onUpdateConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (current) => ({
                ...editableDisplayConfig(current),
                algorithmVariant: event.target.value as MaterialGroupDisplayConfig['algorithmVariant'],
              }))
            }
          >
            <option value="stable">稳定版</option>
            <option value="next">下一版灰度</option>
          </NativeMenu>
        </label>
      </div>
      {issues.length ? (
        <div className="display-config-issues">
          {issues.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (issue) => (
            <span className={issue.level} key={issue.message}>
              {issue.message}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export type MaterialsInspectorProps = {
  selectedGroup: MaterialGroup | null
  materialLibraryGroupCount: number
  libraryMaterialTotalCount: number
  selectedGroupEnabledCount: number
  materialTotalCount: number
  materialLoadedCount: number
  statusOk: boolean
  busy: boolean
  selectedGroupId: number | null
  activeGroupDisplayConfig: MaterialGroupDisplayConfig | null
  onOpenCurrentOrCreate: () => void
  onRefresh: () => void | Promise<void>
  onOpenDocumentImport: () => void
  onUseComplexInput: () => void
}

// 中文注释：是什么：MaterialsInspector 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MaterialsInspector({
  selectedGroup,
  materialLibraryGroupCount,
  libraryMaterialTotalCount,
  selectedGroupEnabledCount,
  materialTotalCount,
  materialLoadedCount,
  statusOk,
  busy,
  selectedGroupId,
  activeGroupDisplayConfig,
  onOpenCurrentOrCreate,
  onRefresh,
  onOpenDocumentImport,
  onUseComplexInput,
}: MaterialsInspectorProps) {
  return (
    <div className="tab-page module-inspector-page">
      <NativeInspectorSection eyebrow="素材库" title={selectedGroup?.name ?? '未选择素材库'}>
        <div className="module-inspector-stats">
          <span>素材库</span>
          <strong>{materialLibraryGroupCount} 个</strong>
          <span>素材总数</span>
          <strong>{libraryMaterialTotalCount} 条</strong>
          <span>当前库</span>
          <strong>{selectedGroup ? `${selectedGroupEnabledCount} 可用 / ${materialTotalCount} 条` : '未选择'}</strong>
          <span>已载入</span>
          <strong>{materialLoadedCount} 条</strong>
        </div>
        <div className="button-row stretch">
          <NativeButton
            className="native-action-button primary"
            type="button"
            onClick={onOpenCurrentOrCreate}
            disabled={!statusOk || busy}
          >
            <Layers size={16} />
            <span>{selectedGroupId ? '打开当前库' : '创建素材库'}</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onRefresh} disabled={busy}>
            <RefreshCw size={16} />
            <span>刷新</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>

      <NativeInspectorSection eyebrow="导入" title="素材入口">
        <div className="module-inspector-action-list">
          <NativeButton className="native-action-button" type="button" onClick={onOpenDocumentImport} disabled={!statusOk || busy}>
            <FileText size={16} />
            <span>导入 Markdown / PDF</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onUseComplexInput} disabled={!statusOk || busy || !selectedGroupId}>
            <ImagePlus size={16} />
            <span>切到复杂素材</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>

      <NativeInspectorSection eyebrow="展示" title={activeGroupDisplayConfig ? displayModeLabel(activeGroupDisplayConfig.defaultMode ?? 'auto') : '自动'}>
        <div className="module-inspector-stats">
          <span>阅读模式</span>
          <strong>{activeGroupDisplayConfig?.preferReaderForLongText !== false ? '长文本优先' : '按素材判断'}</strong>
          <span>诊断</span>
          <strong>{activeGroupDisplayConfig?.featureFlags?.diagnostics ? '默认开启' : '按全局设置'}</strong>
          <span>渲染</span>
          <strong>{activeGroupDisplayConfig?.featureFlags?.worker === false ? '同步渲染' : 'Worker 异步'}</strong>
          <span>Markdown</span>
          <strong>{activeGroupDisplayConfig?.markdown?.enabled === false ? '关闭' : activeGroupDisplayConfig?.markdown?.renderMermaid === false ? '仅文本' : '流程图'}</strong>
        </div>
        <small className="module-inspector-note">展示配置会影响结果区自动卡片、列表、表格与原文模式的判断。</small>
      </NativeInspectorSection>
    </div>
  )
}

export type BackgroundsInspectorProps = {
  backgroundAssetTotalCount: number
  enabledBackgroundAssetCount: number
  backgroundAssetWeightTotal: number
  disabledBackgroundAssetCount: number
  currentBackgroundTitle: string
  statusOk: boolean
  busy: boolean
  loading: boolean
  motionActive: boolean
  motionEnabled: boolean
  motionViewportFallback: boolean
  onOpenLibrary: () => void
  onRefresh: () => void | Promise<void>
  onPickRandom: () => void
  onToggleMotion: (enabled: boolean) => void
}

// 中文注释：是什么：BackgroundsInspector 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function BackgroundsInspector({
  backgroundAssetTotalCount,
  enabledBackgroundAssetCount,
  backgroundAssetWeightTotal,
  disabledBackgroundAssetCount,
  currentBackgroundTitle,
  statusOk,
  busy,
  loading,
  motionActive,
  motionEnabled,
  motionViewportFallback,
  onOpenLibrary,
  onRefresh,
  onPickRandom,
  onToggleMotion,
}: BackgroundsInspectorProps) {
  return (
    <div className="tab-page module-inspector-page">
      <NativeInspectorSection eyebrow="背景库" title={`${backgroundAssetTotalCount} 张`}>
        <div className="module-inspector-stats">
          <span>参与随机</span>
          <strong>{enabledBackgroundAssetCount} 张</strong>
          <span>总权重</span>
          <strong>{backgroundAssetWeightTotal.toFixed(1)}</strong>
          <span>停用</span>
          <strong>{disabledBackgroundAssetCount} 张</strong>
          <span>当前背景</span>
          <strong>{currentBackgroundTitle}</strong>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button primary" type="button" onClick={onOpenLibrary} disabled={!statusOk || busy}>
            <ImagePlus size={16} />
            <span>管理背景库</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onRefresh} disabled={!statusOk || loading}>
            <RefreshCw size={16} />
            <span>{loading ? '刷新中' : '刷新'}</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>

      <NativeInspectorSection eyebrow="全屏" title="结果背景">
        <div className="module-inspector-action-list">
          <NativeButton
            className="native-action-button"
            type="button"
            onClick={onPickRandom}
            disabled={!statusOk || loading || !enabledBackgroundAssetCount}
          >
            <RefreshCw size={16} />
            <span>随机切换背景</span>
          </NativeButton>
          <NativeButton
            className={motionActive ? 'native-action-button active' : 'native-action-button'}
            type="button"
            onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => onToggleMotion(!motionEnabled)}
            disabled={motionViewportFallback}
            aria-pressed={motionActive}
          >
            <Sparkles size={16} />
            <span>{motionActive ? '动态已开' : '动态关闭'}</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>
    </div>
  )
}

export type ImportsInspectorProps = {
  runningCount: number
  recentCount: number
  searchTerm: string
  cleanupScope: string
  sessionCount: number
  statusOk: boolean
  busy: boolean
  onOpenDocumentImport: () => void
  onRefresh: () => void | Promise<void>
  onCleanup: () => void | Promise<void>
}

// 中文注释：是什么：ImportsInspector 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function ImportsInspector({
  runningCount,
  recentCount,
  searchTerm,
  cleanupScope,
  sessionCount,
  statusOk,
  busy,
  onOpenDocumentImport,
  onRefresh,
  onCleanup,
}: ImportsInspectorProps) {
  return (
    <div className="tab-page module-inspector-page">
      <NativeInspectorSection eyebrow="导入任务" title={`${runningCount} 个活动`}>
        <div className="module-inspector-stats">
          <span>活动任务</span>
          <strong>{runningCount}</strong>
          <span>最近任务</span>
          <strong>{recentCount}</strong>
          <span>当前筛选</span>
          <strong>{searchTerm.trim() || '全部任务'}</strong>
          <span>清理范围</span>
          <strong>{cleanupScope}</strong>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button primary" type="button" onClick={onOpenDocumentImport} disabled={!statusOk || busy}>
            <FileText size={16} />
            <span>导入文档</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onRefresh} disabled={!statusOk || busy}>
            <RefreshCw size={16} />
            <span>刷新任务</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>

      <NativeInspectorSection eyebrow="维护" title="任务队列">
        <div className="module-inspector-action-list">
          <NativeButton className="native-action-button" type="button" onClick={onCleanup} disabled={!statusOk || busy || !sessionCount}>
            <Trash2 size={16} />
            <span>按当前范围清理</span>
          </NativeButton>
          <small className="module-inspector-note">导入弹层关闭后，任务仍会在这里持续显示进度、报告与回滚入口。</small>
        </div>
      </NativeInspectorSection>
    </div>
  )
}

export type HistoryInspectorProps = {
  totalCount: number
  selectedCount: number
  favoriteCount: number
  groupFilterLabel: string
  sortLabel: string
  busy: boolean
  hasMore: boolean
  loadingMore: boolean
  onExportFiltered: () => void | Promise<void>
  onRequestClear: () => void
  onLoadMore: () => void | Promise<void>
  onRefresh: () => void | Promise<void>
}

// 中文注释：是什么：HistoryInspector 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function HistoryInspector({
  totalCount,
  selectedCount,
  favoriteCount,
  groupFilterLabel,
  sortLabel,
  busy,
  hasMore,
  loadingMore,
  onExportFiltered,
  onRequestClear,
  onLoadMore,
  onRefresh,
}: HistoryInspectorProps) {
  return (
    <div className="tab-page module-inspector-page">
      <NativeInspectorSection eyebrow="历史" title={`${totalCount} 条`}>
        <div className="module-inspector-stats">
          <span>当前显示</span>
          <strong>{selectedCount} 条</strong>
          <span>收藏</span>
          <strong>{favoriteCount} 条</strong>
          <span>分组筛选</span>
          <strong>{groupFilterLabel}</strong>
          <span>排序</span>
          <strong>{sortLabel}</strong>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button" type="button" onClick={onExportFiltered} disabled={!selectedCount}>
            <Download size={16} />
            <span>导出筛选</span>
          </NativeButton>
          <NativeButton className="native-action-button danger-text" type="button" onClick={onRequestClear} disabled={!selectedCount || busy}>
            <Trash2 size={16} />
            <span>清理历史</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>

      <NativeInspectorSection eyebrow="结果" title="回放">
        <div className="module-inspector-action-list">
          <NativeButton
            className="native-action-button"
            type="button"
            onClick={onLoadMore}
            disabled={!hasMore || loadingMore}
          >
            <Plus size={16} />
            <span>{loadingMore ? '加载中' : '加载更多历史'}</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onRefresh} disabled={busy}>
            <RefreshCw size={16} />
            <span>刷新历史</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>
    </div>
  )
}

export type MemoryInspectorProps = {
  memorySummary: MemorySummary | null
  dueCount: number
  upcomingCount: number
  leechCount: number
  statusOk: boolean
  busy: boolean
  onRequestNotificationPermission: () => void | Promise<void>
  onBackfillMemory: () => void | Promise<void>
  onUndoLastReview: () => void | Promise<void>
  onRefresh: () => void | Promise<void>
}

// 中文注释：是什么：MemoryInspector 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MemoryInspector({
  memorySummary,
  dueCount,
  upcomingCount,
  leechCount,
  statusOk,
  busy,
  onRequestNotificationPermission,
  onBackfillMemory,
  onUndoLastReview,
  onRefresh,
}: MemoryInspectorProps) {
  return (
    <div className="tab-page module-inspector-page">
      <NativeInspectorSection eyebrow="记忆" title={`${dueCount} 待复习`}>
        <div className="module-inspector-stats">
          <span>总复习</span>
          <strong>{memorySummary?.totalReviews ?? 0}</strong>
          <span>到期</span>
          <strong>{dueCount}</strong>
          <span>未来</span>
          <strong>{upcomingCount}</strong>
          <span>难记项</span>
          <strong>{leechCount}</strong>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button" type="button" onClick={onRequestNotificationPermission} disabled={!statusOk || busy}>
            <Clock3 size={16} />
            <span>浏览器通知</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onBackfillMemory} disabled={!statusOk || busy}>
            <History size={16} />
            <span>旧历史加入记忆</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>

      <NativeInspectorSection eyebrow="复习" title="操作">
        <div className="module-inspector-action-list">
          <NativeButton className="native-action-button" type="button" onClick={onUndoLastReview} disabled={!statusOk || busy}>
            <Undo2 size={16} />
            <span>撤销最近反馈</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onRefresh} disabled={busy}>
            <RefreshCw size={16} />
            <span>刷新记忆</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>
    </div>
  )
}
