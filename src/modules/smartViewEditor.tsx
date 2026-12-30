import { Eye, Plus, Save, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NativeButton, NativeMenu, NativeSegmentedControl, NativeTextField } from '../ui/native'
import type { MaterialGroup } from './appSupport'
import {
  SMART_VIEW_FIELD_OPTIONS,
  SMART_VIEW_RECIPES,
  cloneSmartViewDraft,
  defaultSmartViewCondition,
  emptySmartViewDraft,
  smartViewOperatorOptions,
  type SmartView,
  type SmartViewCondition,
  type SmartViewDraft,
  type SmartViewField,
  type SmartViewPreview,
} from './smartViews'

export type SmartViewSourcePanelProps = {
  disabled: boolean
  groups: MaterialGroup[]
  selectedId: number | null
  views: SmartView[]
  onDelete: (id: number) => Promise<void>
  onEditingChange: (editing: boolean) => void
  onPreview: (draft: SmartViewDraft) => Promise<SmartViewPreview>
  onSave: (draft: SmartViewDraft) => Promise<SmartView>
  onSelect: (id: number) => void
}

function conditionValueText(condition: SmartViewCondition) {
  return Array.isArray(condition.value) ? condition.value.join('，') : `${condition.value ?? ''}`
}

const NUMERIC_CONDITION_FIELDS = new Set<SmartViewField>([
  'created_at',
  'last_used_at',
  'miss_rounds',
  'weight',
  'learning_score',
  'learning_attempts',
  'learning_last_at',
])

function isListCondition(condition: SmartViewCondition) {
  return condition.field === 'tags' || condition.field === 'item_type'
}

function isNumericCondition(condition: SmartViewCondition) {
  return NUMERIC_CONDITION_FIELDS.has(condition.field)
    || (condition.field === 'relation' && condition.operator === 'related_to')
}

function SmartViewConditionValueField({
  condition,
  index,
  onChange,
}: {
  condition: SmartViewCondition
  index: number
  onChange: (value: SmartViewCondition['value']) => void
}) {
  const syncedText = conditionValueText(condition)
  const listMode = isListCondition(condition)
  const numericMode = isNumericCondition(condition)
  const conditionKey = `${index}:${condition.field}:${condition.operator}`
  const [draft, setDraft] = useState(() => ({
    key: conditionKey,
    focused: false,
    committedText: syncedText,
    text: syncedText,
  }))
  const active = draft.key === conditionKey && (draft.focused || draft.committedText === syncedText)
    ? draft
    : { key: conditionKey, focused: false, committedText: syncedText, text: syncedText }

  return (
    <NativeTextField
      value={active.focused ? active.text : syncedText}
      aria-label={`条件 ${index + 1} 的值`}
      placeholder={
        condition.field === 'relation' && condition.operator === 'type_is'
          ? '例如 related'
          : condition.field === 'relation' && condition.operator === 'related_to'
            ? '素材 ID'
            : listMode ? '多个值用逗号分隔' : '条件值'
      }
      inputMode={numericMode ? 'decimal' : 'text'}
      onFocus={() => setDraft({ key: conditionKey, focused: true, committedText: syncedText, text: syncedText })}
      onChange={(event) => {
        const text = event.currentTarget.value
        if (listMode) {
          const parsed = text.split(/[,，]/).map((item) => item.trim()).filter(Boolean)
          setDraft({ key: conditionKey, focused: true, committedText: parsed.join('，'), text })
          onChange(parsed)
          return
        }
        if (numericMode) {
          const trimmed = text.trim()
          if (trimmed === '') {
            setDraft({ key: conditionKey, focused: true, committedText: '', text })
            onChange('')
            return
          }
          const isPartial = trimmed === '-' || trimmed === '.' || trimmed === '-.' || trimmed.endsWith('.')
          const parsed = isPartial ? NaN : Number(trimmed)
          if (Number.isFinite(parsed)) {
            setDraft({ key: conditionKey, focused: true, committedText: String(parsed), text })
            onChange(parsed)
            return
          }
          setDraft({ key: conditionKey, focused: true, committedText: syncedText, text })
          return
        }
        setDraft({ key: conditionKey, focused: true, committedText: text, text })
        onChange(text)
      }}
      onBlur={() => {
        if (numericMode) {
          const trimmed = active.text.trim()
          const parsed = trimmed === '' ? '' : Number(trimmed)
          if (parsed === '') {
            setDraft({ key: conditionKey, focused: false, committedText: '', text: '' })
            onChange('')
            return
          }
          if (typeof parsed === 'number' && Number.isFinite(parsed)) {
            setDraft({ key: conditionKey, focused: false, committedText: String(parsed), text: String(parsed) })
            onChange(parsed)
            return
          }
        }
        setDraft({ key: conditionKey, focused: false, committedText: syncedText, text: syncedText })
      }}
    />
  )
}

function conditionWithField(field: SmartViewField) {
  return defaultSmartViewCondition(field)
}

function conditionWithOperator(condition: SmartViewCondition, operator: SmartViewCondition['operator']): SmartViewCondition {
  if (condition.field !== 'relation') return { ...condition, operator }
  if (operator === 'exists') return { ...condition, operator, value: true }
  if (operator === 'related_to') return { ...condition, operator, value: '' }
  return { ...condition, operator, value: '' }
}

export function SmartViewSourcePanel({
  disabled,
  groups,
  selectedId,
  views,
  onDelete,
  onEditingChange,
  onPreview,
  onSave,
  onSelect,
}: SmartViewSourcePanelProps) {
  const [editor, setEditor] = useState<SmartViewDraft | null>(null)
  const [preview, setPreview] = useState<SmartViewPreview | null>(null)
  const [working, setWorking] = useState(false)
  const [deletePendingId, setDeletePendingId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const openEditor = (draft: SmartViewDraft | null) => {
    setEditor(draft)
    onEditingChange(draft !== null)
  }
  const editView = (view: SmartView) => {
    openEditor(cloneSmartViewDraft(view))
    setPreview(null)
    setError('')
  }
  const updateRule = (patch: Partial<SmartViewDraft['rule']>) => {
    setEditor((current) => current ? { ...current, rule: { ...current.rule, ...patch } } : current)
    setPreview(null)
  }
  const updateCondition = (index: number, condition: SmartViewCondition) => {
    if (!editor) return
    const conditions = [...editor.rule.conditions]
    conditions[index] = condition
    updateRule({ conditions })
  }
  const runEditorAction = async (action: () => Promise<void>) => {
    setWorking(true)
    setError('')
    try {
      await action()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setWorking(false)
    }
  }
  const save = () => {
    if (!editor?.name.trim()) {
      setError('请输入智能集合名称')
      return
    }
    if (!editor.rule.conditions.length) {
      setError('请至少添加一个筛选条件')
      return
    }
    void runEditorAction(async () => {
      const saved = await onSave(editor)
      // 集合保存仍生效，已经离开的页签不再改动弹窗草稿。
      if (!mounted.current) return
      onSelect(saved.id)
      openEditor(null)
      setPreview(null)
    })
  }
  const previewDraft = () => {
    if (!editor) return
    void runEditorAction(async () => setPreview(await onPreview(editor)))
  }
  const deleteView = (id: number) => {
    if (deletePendingId !== id) {
      setDeletePendingId(id)
      return
    }
    void runEditorAction(async () => {
      await onDelete(id)
      setDeletePendingId(null)
      if (editor?.id === id && mounted.current) openEditor(null)
    })
  }

  if (editor) {
    return (
      <div className="smart-view-editor">
        <div className="smart-view-editor-heading">
          <span><strong>{editor.id ? '编辑智能集合' : '新建智能集合'}</strong><small>条件会实时作用于原素材，不复制内容</small></span>
          <NativeButton className="native-icon-action" type="button" title="关闭编辑" disabled={working} onClick={() => openEditor(null)}><X size={16} /></NativeButton>
        </div>
        <div className="smart-view-editor-basics">
          <NativeTextField
            value={editor.name}
            aria-label="智能集合名称"
            placeholder="智能集合名称"
            onChange={(event) => setEditor({ ...editor, name: event.target.value })}
          />
          <NativeTextField
            value={editor.description}
            aria-label="智能集合说明"
            placeholder="用途说明（可选）"
            onChange={(event) => setEditor({ ...editor, description: event.target.value })}
          />
        </div>
        <div className="smart-view-recipes" aria-label="智能集合示例">
          {SMART_VIEW_RECIPES.map((recipe) => (
            <NativeButton
              className="native-action-button"
              type="button"
              key={recipe.name}
              onClick={() => setEditor(cloneSmartViewDraft({ ...recipe, id: editor.id }))}
            >
              {recipe.name}
            </NativeButton>
          ))}
        </div>
        {/* 选择状态沿用高亮与 ARIA 语义，不额外显示重复的勾选标记。 */}
        <div className="smart-view-scope">
          <span><strong>素材库范围</strong><small>{editor.rule.groupIds.length ? `已选 ${editor.rule.groupIds.length} 个；留空代表全部素材库` : '全部素材库'}</small></span>
          <div>
            {groups.map((group) => {
              const selected = editor.rule.groupIds.includes(group.id)
              return (
                <NativeButton
                  className={selected ? 'smart-view-scope-chip selected' : 'smart-view-scope-chip'}
                  type="button"
                  key={group.id}
                  aria-pressed={selected}
                  onClick={() => updateRule({
                    groupIds: selected
                      ? editor.rule.groupIds.filter((id) => id !== group.id)
                      : [...editor.rule.groupIds, group.id],
                  })}
                >
                  {group.name}
                </NativeButton>
              )
            })}
          </div>
        </div>
        <NativeSegmentedControl
          label="条件匹配方式"
          value={editor.rule.match}
          onChange={(match) => updateRule({ match })}
          options={[
            { value: 'all', label: '满足全部条件' },
            { value: 'any', label: '满足任一条件' },
          ]}
        />
        <div className="smart-view-conditions">
          {editor.rule.conditions.map((condition, index) => (
            <div className="smart-view-condition" key={`${index}:${condition.field}`}>
              <NativeMenu
                value={condition.field}
                aria-label={`条件 ${index + 1} 字段`}
                onChange={(event) => updateCondition(index, conditionWithField(event.target.value as SmartViewField))}
              >
                {SMART_VIEW_FIELD_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
              </NativeMenu>
              <NativeMenu
                value={condition.operator}
                aria-label={`条件 ${index + 1} 操作符`}
                onChange={(event) => updateCondition(index, conditionWithOperator(condition, event.target.value as SmartViewCondition['operator']))}
              >
                {smartViewOperatorOptions(condition.field).map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
              </NativeMenu>
              {['ocr_review', 'favorite', 'reviewed'].includes(condition.field)
                || (condition.field === 'relation' && condition.operator === 'exists') ? (
                <NativeMenu
                  value={condition.value === false ? 'false' : 'true'}
                  aria-label={`条件 ${index + 1} 状态`}
                  onChange={(event) => updateCondition(index, { ...condition, value: event.target.value === 'true' })}
                >
                  <option value="true">是</option>
                  <option value="false">否</option>
                </NativeMenu>
              ) : condition.field === 'reading_status' ? (
                <NativeMenu
                  value={String(condition.value || 'unread')}
                  aria-label={`条件 ${index + 1} 阅读状态`}
                  onChange={(event) => updateCondition(index, { ...condition, value: event.target.value })}
                >
                  <option value="unread">未读</option>
                  <option value="reading">阅读中</option>
                  <option value="read">已读</option>
                </NativeMenu>
              ) : condition.operator === 'never' ? <span className="smart-view-no-value">无需填写</span> : (
                <SmartViewConditionValueField
                  condition={condition}
                  index={index}
                  onChange={(value) => updateCondition(index, { ...condition, value })}
                />
              )}
              <NativeButton
                className="native-icon-action"
                type="button"
                title="移除条件"
                disabled={editor.rule.conditions.length === 1}
                onClick={() => updateRule({ conditions: editor.rule.conditions.filter((_, conditionIndex) => conditionIndex !== index) })}
              >
                <Trash2 size={15} />
              </NativeButton>
            </div>
          ))}
          <NativeButton
            className="native-action-button"
            type="button"
            onClick={() => updateRule({ conditions: [...editor.rule.conditions, defaultSmartViewCondition('tags')] })}
          >
            <Plus size={15} /><span>添加条件</span>
          </NativeButton>
        </div>
        {preview ? (
          <div className="smart-view-preview" role="status">
            <strong>当前匹配 {preview.total} 条</strong>
            <small>{preview.samples.length ? preview.samples.map((item) => item.title || item.value).join(' · ') : '没有匹配素材'}</small>
          </div>
        ) : null}
        {error ? <div className="smart-view-error" role="alert">{error}</div> : null}
        <div className="smart-view-editor-actions">
          <NativeButton className="native-action-button" type="button" disabled={working} onClick={previewDraft}><Eye size={15} /><span>预览结果</span></NativeButton>
          <NativeButton className="native-action-button primary" type="button" disabled={working} onClick={save}><Save size={15} /><span>保存集合</span></NativeButton>
        </div>
      </div>
    )
  }

  return (
    <div className="smart-view-source-panel">
      <div className="smart-view-source-toolbar">
        <span><strong>智能集合</strong><small>保存筛选规则，内容随素材与使用记录自动变化</small></span>
        <NativeButton className="native-action-button" type="button" disabled={disabled} onClick={() => openEditor(emptySmartViewDraft())}><Plus size={15} /><span>新建</span></NativeButton>
      </div>
      <div className="smart-view-list" role="radiogroup" aria-label="智能集合">
        {views.map((view) => (
          <div className={selectedId === view.id ? 'smart-view-row selected' : 'smart-view-row'} key={view.id}>
            <NativeButton className="smart-view-select" type="button" role="radio" aria-checked={selectedId === view.id} onClick={() => onSelect(view.id)}>
              <span><strong>{view.name}</strong><small>{view.description || '动态筛选集合'} · {view.itemCount} 条可用素材</small></span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={() => editView(view)}>编辑</NativeButton>
            <NativeButton className={deletePendingId === view.id ? 'native-action-button danger' : 'native-icon-action'} type="button" title={deletePendingId === view.id ? '再次点击确认删除' : '删除智能集合'} onClick={() => deleteView(view.id)}>
              <Trash2 size={15} />{deletePendingId === view.id ? <span>确认</span> : null}
            </NativeButton>
          </div>
        ))}
        {!views.length ? (
          <div className="generator-source-empty">
            <strong>还没有智能集合</strong>
            <small>可以从“最近七天加入”“OCR 待校对”等示例快速创建。</small>
            <NativeButton className="native-action-button primary" type="button" disabled={disabled} onClick={() => openEditor(emptySmartViewDraft())}><Plus size={15} /><span>创建第一个集合</span></NativeButton>
          </div>
        ) : null}
      </div>
      {error ? <div className="smart-view-error" role="alert">{error}</div> : null}
    </div>
  )
}
