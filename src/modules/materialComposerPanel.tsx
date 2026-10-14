import { Brain, ChevronDown, ChevronRight, FileText, FolderOpen, ImagePlus, ListPlus, Plus, Save, Trash2, Undo2, Upload, X } from 'lucide-react'
import type { ClipboardEvent, KeyboardEvent, MouseEventHandler, RefObject } from 'react'
import { BufferedTextArea, NativeButton, NativeCheckbox, NativeTextField } from '../ui/native'
import { DeferredComponent } from '../ui/DeferredComponent'
import {
  complexDraftTitle,
  complexDraftTooltip,
  formatFileSize,
  formatTextStats,
  type LastSave,
} from './appSupport'
import type { useMaterialComposerState } from './appStateHelpers'
import type { MaterialTextSaveResult } from './materialSaveResult'

const loadMaterialSeriesLauncher = (retry: boolean) => retry
  ? import('./MaterialSeriesLauncher?retry').then((module) => module.MaterialSeriesLauncher)
  : import('./MaterialSeriesLauncher').then((module) => module.MaterialSeriesLauncher)

type ComposerModel = Pick<ReturnType<typeof useMaterialComposerState>,
  | 'bulkInput'
  | 'complexDrafts'
  | 'complexImages'
  | 'complexSeparator'
  | 'complexText'
  | 'complexTitle'
  | 'expandedComplexDraftIds'
  | 'isDraggingImages'
  | 'materialInputMode'
  | 'setBulkInput'
  | 'setComplexImages'
  | 'setComplexSeparator'
  | 'setComplexText'
  | 'setComplexTitle'
  | 'setIsDraggingImages'
  | 'setMaterialInputMode'
>

type MaterialComposerPanelProps = {
  autoDeduplicate: boolean
  bulkTextareaRef: RefObject<HTMLTextAreaElement | null>
  busy: boolean
  complexImageInputRef: RefObject<HTMLInputElement | null>
  complexTextAreaRef: RefObject<HTMLTextAreaElement | null>
  complexTextSummary: string
  currentItemCount: number
  lastSave: LastSave | null
  model: ComposerModel
  selectedGroupId: number | null
  selectedGroupName: string
  statusOk: boolean
  filesOpen?: boolean
  onOpenFiles?: () => void
  onOpenMaterials?: () => void
  onAddComplexImages: (files: File[]) => unknown
  onAddCurrentComplexDraft: () => unknown
  onAddMaterials: () => unknown
  onAutoDeduplicateChange: (value: boolean) => unknown
  onBulkPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => unknown
  onComplexDraftListKeyDown: (event: KeyboardEvent<HTMLDivElement>) => unknown
  onComplexPaste: (event: ClipboardEvent) => unknown
  onComplexSeparatorKeyDown: (event: KeyboardEvent<HTMLInputElement>) => unknown
  onComplexTextKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => unknown
  onComplexTextPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => unknown
  onComplexTitleKeyDown: (event: KeyboardEvent<HTMLInputElement>) => unknown
  onImportText: () => unknown
  onOpenDocumentImport: MouseEventHandler<HTMLButtonElement>
  onRemoveComplexDraft: (draftId: string) => unknown
  onSaveComplexMaterials: () => unknown
  onSaveSeries: (values: string[], groupId: number) => Promise<MaterialTextSaveResult>
  onSmartSeparateComplexText: () => unknown
  onSplitComplexTextIntoDrafts: () => unknown
  onToggleComplexDraftPreview: (draftId: string) => unknown
  onUndoLastSave: () => Promise<boolean>
  onUpdateComplexDraftTitle: (draftId: string, title: string) => unknown
}

/** 素材库内的按行与复杂素材录入界面；保存和导入动作仍由应用层编排。 */
export function MaterialComposerPanel({
  autoDeduplicate,
  bulkTextareaRef,
  busy,
  complexImageInputRef,
  complexTextAreaRef,
  complexTextSummary,
  currentItemCount,
  lastSave,
  model,
  selectedGroupId,
  selectedGroupName,
  statusOk,
  filesOpen = false,
  onOpenFiles,
  onOpenMaterials,
  onAddComplexImages,
  onAddCurrentComplexDraft,
  onAddMaterials,
  onAutoDeduplicateChange,
  onBulkPaste,
  onComplexDraftListKeyDown,
  onComplexPaste,
  onComplexSeparatorKeyDown,
  onComplexTextKeyDown,
  onComplexTextPaste,
  onComplexTitleKeyDown,
  onImportText,
  onOpenDocumentImport,
  onRemoveComplexDraft,
  onSaveComplexMaterials,
  onSaveSeries,
  onSmartSeparateComplexText,
  onSplitComplexTextIntoDrafts,
  onToggleComplexDraftPreview,
  onUndoLastSave,
  onUpdateComplexDraftTitle,
}: MaterialComposerPanelProps) {
  return (
    <details className="material-add-disclosure" open={!currentItemCount}>
      <summary>
        <Plus size={17} />
        <span>添加素材</span>
        <small>按行、图文或文档导入</small>
      </summary>
      <div className="bulk-area">
        <div className="material-input-tabs" role="group" aria-label="素材添加方式">
          <NativeButton
            className={!filesOpen && model.materialInputMode === 'lines' ? 'active' : ''}
            onClick={() => { onOpenMaterials?.(); model.setMaterialInputMode('lines') }}
            type="button"
          >
            <ListPlus size={16} />
            <span>按行添加</span>
          </NativeButton>
          <NativeButton
            className={!filesOpen && model.materialInputMode === 'complex' ? 'active' : ''}
            onClick={() => { onOpenMaterials?.(); model.setMaterialInputMode('complex') }}
            type="button"
          >
            <ImagePlus size={16} />
            <span>复杂素材</span>
          </NativeButton>
          {onOpenFiles ? (
            <NativeButton className={filesOpen ? 'active' : ''} onClick={onOpenFiles} type="button" aria-pressed={filesOpen} disabled={!statusOk}>
              <FolderOpen size={16} />
              <span>文件保存</span>
            </NativeButton>
          ) : null}
        </div>

        {filesOpen ? null : model.materialInputMode === 'lines' ? (
          <>
            <BufferedTextArea
              ref={bulkTextareaRef}
              value={model.bulkInput}
              onPaste={(event) => { void onBulkPaste(event) }}
              onValueChange={model.setBulkInput}
              aria-label="按行添加素材，每行一条"
              placeholder="每行输入一条素材"
              spellCheck={false}
              disabled={!statusOk || busy}
            />
            <div className="toolbar split">
              <div className="button-row">
                <NativeCheckbox
                  rootClassName="native-toggle"
                  label="自动去重"
                  checked={autoDeduplicate}
                  onChange={(event) => { void onAutoDeduplicateChange(event.target.checked) }}
                />
                <DeferredComponent
                  load={loadMaterialSeriesLauncher} label="序列入口"
                  fallback={<NativeButton className="native-action-button" leadingIcon={<ListPlus size={17} />} disabled>生成序列…</NativeButton>}
                  componentProps={{ groupId: selectedGroupId, groupName: selectedGroupName, autoDeduplicate, busy,
                    draft: model.bulkInput, textareaRef: bulkTextareaRef, onFill: model.setBulkInput, onSave: onSaveSeries, onUndo: onUndoLastSave,
                    canUndo: lastSave?.groupId === selectedGroupId && Boolean(lastSave.itemIds.length) }}
                />
              </div>
              <div className="button-row">
                <NativeButton className="native-action-button" onClick={onImportText} disabled={!statusOk || busy}>
                  <Upload size={17} />
                  <span>导入中心</span>
                </NativeButton>
                {lastSave?.groupId === selectedGroupId && lastSave.itemIds.length ? (
                  <NativeButton
                    className="native-action-button"
                    onClick={onUndoLastSave}
                    disabled={!statusOk || busy}
                    title={`撤回上次新增的 ${lastSave.itemIds.length} 条素材`}
                  >
                    <Undo2 size={17} />
                    <span>撤回保存</span>
                  </NativeButton>
                ) : null}
                <NativeButton
                  className="native-action-button primary"
                  onClick={onAddMaterials}
                  disabled={!statusOk || busy || !model.bulkInput.trim()}
                >
                  <Save size={17} />
                  <span>保存素材</span>
                </NativeButton>
              </div>
            </div>
          </>
        ) : (
          <div className="complex-material-editor" onPaste={onComplexPaste}>
            <NativeTextField
              value={model.complexTitle}
              onChange={(event) => model.setComplexTitle(event.target.value)}
              onKeyDown={onComplexTitleKeyDown}
              placeholder="素材标题，可不填"
              maxLength={200}
              disabled={!statusOk || busy}
            />
            <div className="code-input-shell">
              <div className="code-input-header">
                <span>文本内容</span>
                <span>{complexTextSummary}</span>
              </div>
              <BufferedTextArea
                ref={complexTextAreaRef}
                className="code-textarea"
                value={model.complexText}
                onPaste={(event) => { void onComplexTextPaste(event) }}
                onValueChange={model.setComplexText}
                onKeyDown={onComplexTextKeyDown}
                placeholder="输入任意格式、多行文本；这里的内容可以作为一条完整素材"
                spellCheck={false}
                disabled={!statusOk || busy}
              />
            </div>

            <div className="complex-split-row">
              <NativeTextField
                value={model.complexSeparator}
                onChange={(event) => model.setComplexSeparator(event.target.value)}
                onKeyDown={onComplexSeparatorKeyDown}
                placeholder="分隔符"
                disabled={!statusOk || busy}
              />
              <NativeButton
                className="native-action-button"
                onClick={onSmartSeparateComplexText}
                disabled={!statusOk || busy || !model.complexText.trim()}
                title="识别标题、编号、问答和空行后写入分隔符"
              >
                <Brain size={17} />
                <span>智能分隔</span>
              </NativeButton>
              <NativeButton
                className="native-action-button"
                onClick={onSplitComplexTextIntoDrafts}
                disabled={!statusOk || busy || !model.complexText.trim()}
              >
                <ListPlus size={17} />
                <span>按分隔符拆分加入</span>
              </NativeButton>
            </div>

            <div className="complex-document-import">
              <NativeButton className="native-action-button" onClick={onOpenDocumentImport} disabled={!statusOk || busy}>
                <FileText size={17} />
                <span>导入 Markdown / PDF 拆分</span>
              </NativeButton>
              <small>支持文本块、PDF 整页图片、框选裁剪、固定高度切片和打乱后保存。</small>
            </div>

            <div
              className={model.isDraggingImages ? 'image-drop-zone dragging' : 'image-drop-zone'}
              tabIndex={0}
              onDragEnter={(event) => {
                event.preventDefault()
                model.setIsDraggingImages(true)
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={(event) => {
                event.preventDefault()
                if (event.currentTarget === event.target) model.setIsDraggingImages(false)
              }}
              onDrop={(event) => {
                event.preventDefault()
                model.setIsDraggingImages(false)
                void onAddComplexImages(Array.from(event.dataTransfer.files))
              }}
            >
              <ImagePlus size={22} />
              <div className="image-drop-copy">
                <strong>添加图片素材</strong>
                <span>拖拽图片、粘贴截图，或从电脑/手机相册选择多张图片。</span>
              </div>
              <NativeButton
                className="native-action-button image-drop-action"
                type="button"
                leadingIcon={<ImagePlus size={16} />}
                onClick={() => complexImageInputRef.current?.click()}
                disabled={!statusOk || busy}
              >
                选择图片
              </NativeButton>
              <NativeTextField
                ref={complexImageInputRef}
                className="visually-hidden native-file-input"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  void onAddComplexImages(Array.from(event.target.files ?? []))
                  event.target.value = ''
                }}
              />
            </div>

            {model.complexImages.length ? (
              <div className="selected-image-list">
                {model.complexImages.map((file, index) => (
                  <div key={`${file.name}-${file.size}-${file.lastModified}`}>
                    <span>{file.name}</span>
                    <small>{formatFileSize(file.size)}</small>
                    <NativeButton
                      className="native-icon-action compact danger"
                      title="移除图片"
                      onClick={() => model.setComplexImages((current) => current.filter((_, imageIndex) => imageIndex !== index))}
                    >
                      <X size={14} />
                    </NativeButton>
                  </div>
                ))}
              </div>
            ) : null}

            <NativeButton
              className="native-action-button"
              onClick={onAddCurrentComplexDraft}
              disabled={!statusOk || busy || (!model.complexText.trim() && !model.complexImages.length)}
            >
              <Plus size={17} />
              <span>作为一条素材加入待保存列表</span>
            </NativeButton>

            {model.complexDrafts.length ? (
              <div className="complex-draft-list" tabIndex={0} onKeyDown={onComplexDraftListKeyDown}>
                <strong>待保存 {model.complexDrafts.length} 条</strong>
                {model.complexDrafts.map((draft, index) => {
                  const isExpanded = model.expandedComplexDraftIds.has(draft.id)
                  const draftTitle = complexDraftTitle(draft)
                  return (
                    <div
                      className={isExpanded ? 'complex-draft-row expanded' : 'complex-draft-row'}
                      data-complex-draft-id={draft.id}
                      tabIndex={0}
                      aria-label={`第 ${index + 1} 条待保存素材，按 Delete 删除，按 Enter 保存全部`}
                      key={draft.id}
                    >
                      <span>{index + 1}</span>
                      <div className="complex-draft-summary" title={complexDraftTooltip(draft)}>
                        <div className="complex-draft-title-field">
                          <NativeTextField
                            className="complex-draft-title-input"
                            value={draft.title}
                            placeholder={draftTitle}
                            maxLength={200}
                            aria-label={`第 ${index + 1} 条待保存素材名称`}
                            onChange={(event) => { void onUpdateComplexDraftTitle(draft.id, event.target.value) }}
                          />
                          <small>
                            {draft.text ? formatTextStats(draft.text) : ''}
                            {draft.text && draft.images.length ? ' · ' : ''}
                            {draft.images.length ? `${draft.images.length} 张图片` : ''}
                          </small>
                        </div>
                        <NativeButton
                          className="native-icon-action compact"
                          type="button"
                          title={isExpanded ? '收起预览' : '展开预览'}
                          onClick={() => { void onToggleComplexDraftPreview(draft.id) }}
                        >
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </NativeButton>
                      </div>
                      <NativeButton
                        className="native-icon-action compact danger"
                        title="移除待保存素材"
                        onClick={() => { void onRemoveComplexDraft(draft.id) }}
                      >
                        <Trash2 size={15} />
                      </NativeButton>
                      {isExpanded ? (
                        <div className="complex-draft-preview">
                          {draft.text ? <pre>{draft.text}</pre> : null}
                          {draft.images.length ? (
                            <div className="complex-draft-images">
                              {draft.images.map((image) => (
                                <span title={image.name} key={`${image.name}-${image.size}-${image.lastModified}`}>
                                  {image.name}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}

            <div className="toolbar split">
              <NativeCheckbox
                rootClassName="native-toggle"
                label="自动去重"
                  checked={autoDeduplicate}
                  onChange={(event) => { void onAutoDeduplicateChange(event.target.checked) }}
              />
              <NativeButton
                className="native-action-button primary"
                onClick={onSaveComplexMaterials}
                disabled={!statusOk || busy || !model.complexDrafts.length}
              >
                <Save size={17} />
                <span>保存 {model.complexDrafts.length} 条</span>
              </NativeButton>
            </div>
          </div>
        )}
      </div>
    </details>
  )
}
