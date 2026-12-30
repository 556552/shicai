import { Check, X } from 'lucide-react'
import { lazy, memo, Suspense, useMemo, useState, type KeyboardEvent } from 'react'
import { materialCustomFieldEntries, renderMaterialFieldTemplate, type MaterialFieldSchema } from '../customFields'
import { markdownRenderDecision, type DisplayMarkdownConfig } from '../displayEngine'
import { displayMaterialHeading, prepareMarkdownDisplaySource, readableMarkdownTitle } from '../markdownUtils'
import { MATERIAL_PREVIEW_MAX_MATH_EXPRESSIONS, MATERIAL_PREVIEW_RICH_MAX_CHARS } from './appRuntimeConstants'
import { NativeButton, NativeCheckbox, NativeSwitch, NativeTextField } from '../ui/native'
import { runUiAction } from '../ui/asyncAction'
import {
  materialListFormattedPreview,
  previewNeedsRichMarkdown,
  materialSourceLabel,
  materialTags,
  materialTypeLabel,
  normalizedWeight,
  type MaterialItem,
} from './appSupport'
import { MaterialRowActions } from './materialPanels'
import { useResourceActionPending } from './useResourceActionPending'
import { pasteMarkdownIntoField } from './materialRichPaste'

const LazyMarkdownDisplay = lazy(() =>
  import('../MarkdownDisplay').then((module) => ({ default: module.MarkdownDisplay })),
)

export type MaterialListRowProps = {
  editing: boolean
  fieldSchema?: MaterialFieldSchema
  item: MaterialItem
  markdownConfig?: DisplayMarkdownConfig
  selected: boolean
  onCancelEdit: () => unknown
  onDelete: (item: MaterialItem) => unknown
  onEdit: (item: MaterialItem) => unknown
  onFavorite: (item: MaterialItem) => unknown
  onOpen: (item: MaterialItem, trigger: HTMLElement) => unknown
  onPin: (item: MaterialItem) => unknown
  onSave: (item: MaterialItem, value: string, weight: number) => unknown
  onSelect: (itemId: number) => unknown
  onToggle: (item: MaterialItem) => unknown
}

/** 虚拟素材列表的独立渲染边界，避免 App 的无关状态变化重算每一行。 */
export const MaterialListRow = memo(function MaterialListRow({
  editing,
  fieldSchema,
  item,
  markdownConfig,
  selected,
  onCancelEdit,
  onDelete,
  onEdit,
  onFavorite,
  onOpen,
  onPin,
  onSave,
  onSelect,
  onToggle,
}: MaterialListRowProps) {
  const pending = useResourceActionPending(`material:${item.id}`)
  const [wasEditing, setWasEditing] = useState(editing)
  const [draftValue, setDraftValue] = useState(item.value)
  const [draftWeight, setDraftWeight] = useState(() => normalizedWeight(item.weight))
  if (editing !== wasEditing) {
    setWasEditing(editing)
    if (editing) {
      setDraftValue(item.value)
      setDraftWeight(normalizedWeight(item.weight))
    }
  }
  const tags = useMemo(() => materialTags(item), [item])
  const previewSource = useMemo(
    () => fieldSchema?.displayTemplate
      ? renderMaterialFieldTemplate(fieldSchema.displayTemplate, item, fieldSchema)
      : materialListFormattedPreview(item),
    [fieldSchema, item],
  )
  const previewConfig = useMemo<DisplayMarkdownConfig>(() => ({
    ...markdownConfig,
    highlightCode: false,
    showCodeHeader: false,
    showLineNumbers: false,
  }), [markdownConfig])
  const richPreview = useMemo(() => {
    if (!previewNeedsRichMarkdown(previewSource) || previewSource.length > MATERIAL_PREVIEW_RICH_MAX_CHARS) return false
    // 与渲染器使用同一公式规范化，避免隐式公式绕过计数；这里只限制预览排版。
    const prepared = prepareMarkdownDisplaySource(previewSource)
    return markdownRenderDecision(prepared, 'mixed', { maxRenderChars: MATERIAL_PREVIEW_RICH_MAX_CHARS }, {
      force: true, maxMathExpressions: MATERIAL_PREVIEW_MAX_MATH_EXPRESSIONS,
    }).render
  }, [previewSource])
  // 选择与编辑状态不改变正文；长文标题只随素材快照更新，避免每次行重绘全篇转换。
  const { displayTitle, title, showTitle } = useMemo(() => {
    const bodyTitle = readableMarkdownTitle(item.value).split('\n')[0]?.trim()
    const sourceTitle = item.title?.trim() || bodyTitle || materialTypeLabel(item)
    // 展示标题去掉 Markdown 标记，不改保存的原文。
    const displayTitle = displayMaterialHeading(sourceTitle)
    return { displayTitle, title: displayTitle.slice(0, 80), showTitle: Boolean(item.title && displayTitle !== bodyTitle) }
  }, [item])
  const sequenceNumber = Number(item.sequenceNumber)
  const hasSequence = Number.isFinite(sequenceNumber) && sequenceNumber > 0

  const openFromKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    runUiAction(() => onOpen(item, event.currentTarget))
  }

  return (
    <div className={`${item.enabled ? 'material-row' : 'material-row muted'}${editing ? ' editing' : ''}${selected ? ' selected' : ''}`} aria-busy={pending}>
      <NativeCheckbox
        rootClassName="select-box"
        title="选择素材"
        checked={selected}
        onChange={() => runUiAction(() => onSelect(item.id))}
      />
      <NativeSwitch
        title={pending ? '正在保存素材设置' : '是否参与随机'}
        disabled={pending}
        checked={item.enabled}
        onChange={() => runUiAction(() => onToggle(item))}
      />
      {pending ? <span className="visually-hidden" role="status">正在保存素材设置</span> : null}
      <span className="material-sequence">
        <span className="visually-hidden">{hasSequence ? '录入次序 ' : '录入次序未就绪'}</span>
        {hasSequence ? sequenceNumber : ''}
      </span>

      {editing ? (
        <NativeTextField
          className="native-inline-input material-edit"
          aria-label="编辑素材内容"
          value={draftValue}
          onChange={(event) => setDraftValue(event.target.value)}
          onPaste={(event) => {
            void pasteMarkdownIntoField(event, {
              currentValue: draftValue,
              update: setDraftValue,
            })
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
            if (event.key === 'Enter') runUiAction(() => onSave(item, draftValue, draftWeight))
            if (event.key === 'Escape') onCancelEdit()
          }}
          autoFocus
        />
      ) : (
        <div
          className="material-display material-display-button"
          role="button"
          tabIndex={0}
          title={`${title} · 点击查看完整内容`}
          aria-label={`查看素材详情：${title}`}
          onClick={(event) => runUiAction(() => onOpen(item, event.currentTarget))}
          onKeyDown={openFromKeyboard}
        >
          {showTitle ? (
            <strong className="material-title">{displayTitle}</strong>
          ) : null}
          <div className="material-formatted-preview" aria-hidden="true" inert>
            {richPreview ? (
              <Suspense fallback={<div className="material-formatted-preview-plain">{previewSource}</div>}>
                <LazyMarkdownDisplay source={previewSource} config={previewConfig} />
              </Suspense>
            ) : (
              <div className="material-formatted-preview-plain">{previewSource}</div>
            )}
          </div>
          <small>
            {materialTypeLabel(item)}
            {item.assetCount ? ` · ${item.assetCount} 张图片` : ''} · 权重 {normalizedWeight(item.weight)}
            {tags.length ? ` · ${tags.map((tag) => `#${tag}`).join(' ')}` : ''}
            {` · ${materialSourceLabel(item)}`}
          </small>
          {item.note?.trim() ? <small className="material-note-line">{item.note.trim()}</small> : null}
          {fieldSchema?.fields.length ? (
            <div className="material-custom-field-line">
              {item.customFieldGroup ? <span>分组：{item.customFieldGroup}</span> : null}
              {materialCustomFieldEntries(item, fieldSchema, { listOnly: true }).map(({ field, value }) => (
                <span key={field.id}>{field.name}：{Array.isArray(value) ? value.join('、') : typeof value === 'boolean' ? (value ? '是' : '否') : String(value ?? '')}</span>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {editing ? (
        <NativeTextField
          className="native-inline-input weight-edit"
          type="number"
          min={0}
          step={0.1}
          value={draftWeight}
          onChange={(event) => setDraftWeight(Number(event.target.value))}
          title="权重"
        />
      ) : null}

      <div className="row-actions">
        {editing ? (
          <>
            <NativeButton className="native-icon-action compact" title="保存" onClick={() => onSave(item, draftValue, draftWeight)}>
              <Check size={15} />
            </NativeButton>
            <NativeButton className="native-icon-action compact" title="取消" onClick={onCancelEdit}>
              <X size={15} />
            </NativeButton>
          </>
        ) : (
          <MaterialRowActions
            item={item}
            pending={pending}
            onEdit={() => runUiAction(() => onEdit(item))}
            onFavorite={() => runUiAction(() => onFavorite(item))}
            onPin={() => runUiAction(() => onPin(item))}
            onDelete={() => runUiAction(() => onDelete(item))}
          />
        )}
      </div>
    </div>
  )
})
