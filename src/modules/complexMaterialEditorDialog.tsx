import { ArrowDown, ArrowUp, ImagePlus, Save, Trash2, Upload, X } from 'lucide-react'
import {
  type ClipboardEvent,
  type ComponentProps,
  lazy,
  type RefObject,
  Suspense,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState, NativeTextArea, NativeCheckbox, NativeTextField, useDismissTransition } from '../ui/native'
import { ReorderHandle } from '../ui/ReorderHandle'
import { useReorderableList, type ReorderList } from '../ui/useReorderableList'
import { mergeTaggedText } from '../importPreview'
import type { MaterialAsset, PreviewImage } from '../resultTypes'
import type { StateUpdate } from './appStateHelpers'
import type { CustomFieldValue, MaterialFieldSchema } from '../customFields'
import { CustomFieldValuesEditor } from './customFieldValuesEditor'
import { complexEditorUploadKey, type ComplexMaterialEditorSaveOverride } from './createComplexMaterialEditorActions'
import { useScopedDialogA11y } from './dialogA11y'
import { useOverlayPresence } from './overlayPresence'
import { materialEditorHasChanges } from './materialEditorChanges'
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'
import {
  type ConfirmAction,
  formatFileSize,
  materialAssetImageSrc,
  type MaterialItem,
  materialTypeLabel,
  materialTags,
  moveArrayItem,
  normalizeTagInput,
  MAX_IMAGES_PER_MATERIAL,
  previewImagesFromAssets,
} from './appSupport'

const loadResultView = () => import('../resultView')
const LazyLocalImagePreview = lazy(async () => ({ default: (await loadResultView()).LocalImagePreview }))

function LocalImagePreview(props: ComponentProps<(typeof import('../resultView'))['LocalImagePreview']>) {
  return <Suspense fallback={null}><LazyLocalImagePreview {...props} /></Suspense>
}

const savedImageKey = (asset: MaterialAsset) => `asset:${asset.id}`

/** 以当前草稿中的稳定键换位，任一图片已移除时忽略这次拖动。 */
function moveEditorImage<T>(images: T[], key: (image: T) => string, source: string, target: string, position: Parameters<ReorderList>[2]) {
  const from = images.findIndex((image) => key(image) === source)
  const to = images.findIndex((image) => key(image) === target)
  if (from < 0 || to < 0) return images
  return moveArrayItem(images, from, to + Number(position === 'after') - Number(from < to))
}

type TextMaterialEditorProps = {
  item: MaterialItem
  title: string
  text: string
  pending: boolean
  closing: boolean
  onClose: () => void
  onMore: () => void
  onSave: (override?: ComplexMaterialEditorSaveOverride) => void | Promise<unknown>
  onTagsChange: (value: string[]) => void
  onTitleChange: (value: string) => void
  onTextChange: (value: string) => void
  onPaste: (event: ClipboardEvent) => void
}

/** 普通文本复用复杂素材的保存流程；标签仍写回原正文，不维护第二份持久数据。 */
function TextMaterialEditor({ item, title, text, pending, closing, onClose, onMore, onSave, onTitleChange, onTextChange, onTagsChange, onPaste }: TextMaterialEditorProps) {
  const [tags, setTags] = useState(() => materialTags(item).join('、'))
  const parts = tags.split(/[,，、;；/\s]+/).filter(Boolean)
  const invalidTags = parts.some((tag) => !normalizeTagInput(tag))
  const body = text.replace(/(^|[\s，,;；])#[A-Za-z0-9_\-\u4e00-\u9fa5]{1,32}(?=$|[\s，,;；])/g, '$1').trimEnd()
  const withTags = (value: string, nextTags = tags) => mergeTaggedText(value, nextTags.split(/[,，、;；/\s]+/).filter(Boolean).map((tag) => `#${tag.replace(/^#+/, '')}`).join(' '))
  return <DialogPortal><NativeDialog
    className={`material-library-item-editor workspace-form-dialog${closing ? ' closing' : ''}`}
    overlayClassName={`workspace-form-dialog-overlay${closing ? ' closing' : ''}`}
    label="编辑素材"
    title="编辑素材"
    aria-busy={pending}
    inert={closing || undefined}
    closeBehavior="navigate"
    onClose={pending ? undefined : onClose}
    onPaste={onPaste}
  >
    <div className="dialog-form-fields">
      <label><span>标题</span><NativeTextField value={title} onChange={(event) => onTitleChange(event.target.value)} maxLength={200} disabled={pending} autoFocus /></label>
      <label className="material-item-editor-body-field"><span>正文</span><NativeTextArea value={body} onChange={(event) => onTextChange(withTags(event.target.value))} disabled={pending} spellCheck={false} /></label>
      <label><span>标签</span><NativeTextField value={tags} aria-invalid={invalidTags || undefined} onChange={(event) => { const next = event.target.value; setTags(next); onTagsChange(next.split(/[,，、;；/\s]+/).filter(Boolean).map(normalizeTagInput).filter(Boolean)); onTextChange(withTags(body, next)) }} disabled={pending} /></label>
      {invalidTags ? <p role="alert">标签格式无效，请使用汉字、字母、数字、下划线或短横线。</p> : null}
      <div className="material-item-editor-actions">
        <NativeButton variant="primary" disabled={pending || invalidTags || !body.trim()} onClick={() => void onSave({ text: body, tags: parts.map(normalizeTagInput) })}>保存</NativeButton>
        <NativeButton disabled={pending} onClick={onClose}>取消</NativeButton>
        <NativeButton variant="plain" className="native-button native-button-plain material-item-editor-more" disabled={pending || invalidTags} onClick={onMore}>更多编辑选项</NativeButton>
      </div>
    </div>
  </NativeDialog></DialogPortal>
}

export type ComplexMaterialEditorDialogProps = {
  addComplexEditorImages: (files: File[]) => void
  busy: boolean
  closeComplexMaterialEditor: () => void
  complexEditorAssets: MaterialAsset[]
  complexEditorEnabled: boolean
  complexEditorImageInputRef: RefObject<HTMLInputElement | null>
  complexEditorItem: MaterialItem | null
  complexEditorLoading: boolean
  complexEditorNewImages: File[]
  complexEditorText: string
  complexEditorTextAreaRef: RefObject<HTMLTextAreaElement | null>
  complexEditorTextSummary: string
  complexEditorTitle: string
  complexEditorWeight: number
  complexEditorCustomFields: Record<string, CustomFieldValue>
  fieldSchema: MaterialFieldSchema
  handleComplexEditorPaste: (event: ClipboardEvent) => void
  handleComplexEditorTextPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  isDraggingEditorImages: boolean
  moveComplexEditorAsset: (index: number, direction: -1 | 1) => void
  moveComplexEditorNewImage: (index: number, direction: -1 | 1) => void
  openImageViewer: (images: PreviewImage[], index: number) => void
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  saveComplexMaterialEditor: (override?: ComplexMaterialEditorSaveOverride) => void | Promise<unknown>
  setComplexEditorAssets: (value: StateUpdate<MaterialAsset[]>) => void
  setComplexEditorEnabled: (value: StateUpdate<boolean>) => void
  setComplexEditorNewImages: (value: StateUpdate<File[]>) => void
  setComplexEditorText: (value: StateUpdate<string>) => void
  setComplexEditorTitle: (value: StateUpdate<string>) => void
  setComplexEditorWeight: (value: StateUpdate<number>) => void
  setComplexEditorCustomFields: (value: StateUpdate<Record<string, CustomFieldValue>>) => void
  setIsDraggingEditorImages: (value: StateUpdate<boolean>) => void
}

/**
 * 中文注释：复杂素材编辑对话框，自 App.tsx 纯结构迁移（DOM、类名、aria 逐一对齐，行为不变）。
 * props 与 App 内的状态簇/处理器同名，便于对照与回溯；LocalImagePreview 懒加载包装随块迁入（App 内已无其他消费点）。
 */
export function ComplexMaterialEditorDialog(props: ComplexMaterialEditorDialogProps) {
  // 每次打开独立挂载：成功保存和动画关闭都释放标签草稿、确认态与退场锁。
  return props.complexEditorItem ? <ComplexMaterialEditorSession key={props.complexEditorItem.id} {...props} /> : null
}

function ComplexMaterialEditorSession({
  addComplexEditorImages,
  busy,
  closeComplexMaterialEditor,
  complexEditorAssets,
  complexEditorEnabled,
  complexEditorImageInputRef,
  complexEditorItem,
  complexEditorLoading,
  complexEditorNewImages,
  complexEditorText,
  complexEditorTextAreaRef,
  complexEditorTextSummary,
  complexEditorTitle,
  complexEditorWeight,
  complexEditorCustomFields,
  fieldSchema,
  handleComplexEditorPaste,
  handleComplexEditorTextPaste,
  isDraggingEditorImages,
  moveComplexEditorAsset,
  moveComplexEditorNewImage,
  openImageViewer,
  requestConfirm,
  saveComplexMaterialEditor,
  setComplexEditorAssets,
  setComplexEditorEnabled,
  setComplexEditorNewImages,
  setComplexEditorText,
  setComplexEditorTitle,
  setComplexEditorWeight,
  setComplexEditorCustomFields,
  setIsDraggingEditorImages,
}: ComplexMaterialEditorDialogProps) {
  const [advancedItemId, setAdvancedItemId] = useState<number | null>(null)
  const [explicitTags, setExplicitTags] = useState<string[]>()
  const overlayRef = useRef<HTMLElement>(null)
  const original = useRef<{ item: MaterialItem | null; assets: MaterialAsset[] }>({ item: null, assets: [] })
  // 详情加载完才建立附件基线；草稿修改不重新定义“已保存”状态。
  useLayoutEffect(() => {
    if (!complexEditorItem || complexEditorLoading) original.current = { item: null, assets: [] }
    else if (original.current.item !== complexEditorItem) original.current = { item: complexEditorItem, assets: complexEditorAssets.slice() }
  }, [complexEditorAssets, complexEditorItem, complexEditorLoading])
  // Hook 必须在早退之前调用，否则素材为空时的那一次渲染会打乱 Hook 顺序。
  const { closing, requestClose: dismiss } = useDismissTransition(() => { setAdvancedItemId(null); setExplicitTags(undefined); closeComplexMaterialEditor() })
  const { requestClose, confirmation } = useUnsavedChangesGuard({
    blocked: busy || complexEditorLoading || closing,
    isDirty: () => Boolean(original.current.item && materialEditorHasChanges({
      item: original.current.item, title: complexEditorTitle, text: complexEditorTextAreaRef.current?.value ?? complexEditorText,
      enabled: complexEditorEnabled, weight: complexEditorWeight, assets: complexEditorAssets,
      originalAssets: original.current.assets, newImages: complexEditorNewImages, customFields: complexEditorCustomFields,
      tags: explicitTags,
    })),
    onClose: dismiss,
  })
  const simpleEditor = complexEditorItem?.itemType === 'text' && !complexEditorAssets.length && !complexEditorNewImages.length && advancedItemId !== complexEditorItem.id
  useOverlayPresence('material-editor', Boolean(complexEditorItem) && !simpleEditor)
  useScopedDialogA11y(overlayRef, { active: Boolean(complexEditorItem) && !simpleEditor, activeKey: `material-editor:${complexEditorItem?.id}`, onEscape: requestClose })
  const previewImages = useMemo(() => previewImagesFromAssets(complexEditorAssets), [complexEditorAssets])
  const { savedImageNodes, newImageNodes, imageOrderNodes } = useMemo(() => {
    const savedImageNodes = complexEditorAssets.map((asset) => ({ key: savedImageKey(asset), parentKey: 'saved', draggable: complexEditorAssets.length > 1 }))
    const newImageNodes = complexEditorNewImages.map((file) => ({ key: complexEditorUploadKey(file), parentKey: 'new', draggable: complexEditorNewImages.length > 1 }))
    return { savedImageNodes, newImageNodes, imageOrderNodes: [...savedImageNodes, ...newImageNodes] }
  }, [complexEditorAssets, complexEditorNewImages])
  const reorderImage: ReorderList = (source, target, position) => {
    if (source.startsWith('asset:')) setComplexEditorAssets((current) => moveEditorImage(current, savedImageKey, source, target, position))
    else setComplexEditorNewImages((current) => moveEditorImage(current, complexEditorUploadKey, source, target, position))
  }
  const canReorderImages = savedImageNodes.length > 1 || newImageNodes.length > 1
  const { rootRef: imageOrderRef, rowProps: imageRowProps, handleProps: imageHandleProps } = useReorderableList(
    imageOrderNodes, canReorderImages ? reorderImage : undefined, undefined, busy || complexEditorLoading || closing, 'grid',
  )
  if (!complexEditorItem) return null
  if (simpleEditor) {
    return <><TextMaterialEditor
      key={`${complexEditorItem.id}:${complexEditorItem.revision}:${complexEditorLoading ? 'loading' : 'ready'}`}
      item={complexEditorItem} title={complexEditorTitle} text={complexEditorText}
      pending={busy || complexEditorLoading} closing={closing} onClose={requestClose}
      onMore={() => setAdvancedItemId(complexEditorItem.id)} onSave={saveComplexMaterialEditor}
      onTitleChange={setComplexEditorTitle} onTextChange={setComplexEditorText} onTagsChange={setExplicitTags} onPaste={handleComplexEditorPaste}
    />{confirmation}</>
  }
  return (
    <DialogPortal>
    <section
      className={`material-editor-overlay${closing ? ' closing' : ''}`}
      ref={overlayRef}
      data-dialog-root
      data-managed-native="true"
      inert={closing || undefined}
      role="dialog"
      aria-modal="true"
      aria-label="编辑复杂素材"
      aria-busy={busy || complexEditorLoading}
      data-dialog-busy={busy || complexEditorLoading ? 'true' : undefined}
      onPaste={handleComplexEditorPaste}
    >
      <div className={`material-editor-dialog${closing ? ' closing' : ''}`}>
        <header className="material-editor-header">
          <div>
            <span className="eyebrow">{materialTypeLabel(complexEditorItem)}</span>
            <strong>编辑复杂素材</strong>
          </div>
          <NativeButton className="native-icon-action" title="关闭" onClick={requestClose} disabled={busy || complexEditorLoading}>
            <X size={20} />
          </NativeButton>
        </header>

        <div className="material-editor-body" inert={busy || complexEditorLoading}>
          <div className="material-editor-fields">
            <label>
              <span>素材标题</span>
              <NativeTextField
                value={complexEditorTitle}
                onChange={
                  (event) => setComplexEditorTitle(event.target.value)}
                placeholder="素材标题，可不填"
                maxLength={200}
                disabled={complexEditorLoading}
              />
            </label>
            <label className="material-editor-text-field">
              <div className="field-title-row">
                <span>文本内容</span>
                <span>{complexEditorTextSummary}</span>
              </div>
              <div className="code-input-shell">
                <NativeTextArea
                  ref={complexEditorTextAreaRef}
                  className="code-textarea"
                  value={complexEditorText}
                  onPaste={handleComplexEditorTextPaste}
                  onChange={
                    (event) => setComplexEditorText(event.target.value)}
                  placeholder="整段文本会继续作为一条素材"
                  spellCheck={false}
                  disabled={complexEditorLoading}
                />
              </div>
            </label>
            <div className="material-editor-options">
              <NativeCheckbox
                rootClassName="check-option"
                label="参与随机"
                  checked={complexEditorEnabled}
                  onChange={
                    (event) => setComplexEditorEnabled(event.target.checked)}
              />
              <label>
                <span>权重</span>
                <NativeTextField
                  type="number"
                  min={0}
                  step={0.1}
                  value={complexEditorWeight}
                  onChange={
                    (event) => setComplexEditorWeight(Number(event.target.value))}
                />
              </label>
            </div>
            {fieldSchema.fields.length ? (
              <CustomFieldValuesEditor
                schema={fieldSchema}
                item={complexEditorItem}
                values={complexEditorCustomFields}
                onChange={setComplexEditorCustomFields}
              />
            ) : null}
          </div>

          <div className="material-editor-gallery">
            <div className="material-editor-gallery-head">
              <div>
                <span className="eyebrow">图片内容</span>
                <strong>{complexEditorAssets.length + complexEditorNewImages.length} 张</strong>
              </div>
              <NativeButton
                className="native-action-button"
                onClick={
                  () => complexEditorImageInputRef.current?.click()}
                disabled={
                  complexEditorLoading ||
                  complexEditorAssets.length + complexEditorNewImages.length >= MAX_IMAGES_PER_MATERIAL
                }
              >
                <ImagePlus size={17} />
                <span>添加图片</span>
              </NativeButton>
            </div>

            {complexEditorLoading ? (
              <div className="native-empty-state">正在读取素材详情...</div>
            ) : complexEditorAssets.length || complexEditorNewImages.length ? (
              // 排序由手柄处理，阻止浏览器把预览图拖到下方的图片上传区。
              <div className="material-image-grid" ref={imageOrderRef} onDragStartCapture={(event) => { event.preventDefault(); event.stopPropagation() }}>
                {complexEditorAssets.map(
                  (asset, index) => {
                  const imageSrc = materialAssetImageSrc(asset, 'thumbnail')
                  const fullSrc = materialAssetImageSrc(asset, 'full')
                  const node = savedImageNodes[index]
                  return (
                  <figure className="material-image-tile" key={node.key} {...imageRowProps(node)} draggable={false}>
                    {imageSrc ? (
                      <img
                        src={imageSrc}
                        alt={asset.fileName}
                        loading="lazy"
                        decoding="async"
                        onClick={
                          () =>
                          openImageViewer(
                            previewImages,
                            previewImages.findIndex(
                              (item) => item.src === fullSrc),
                          )
                        }
                      />
                    ) : (
                      <div className="material-image-missing">图片文件缺失</div>
                    )}
                    <figcaption>
                      <span title={asset.fileName}>{asset.fileName}</span>
                      <small>{formatFileSize(asset.fileSize)}</small>
                    </figcaption>
                    <div className="image-order-actions">
                      {node.draggable ? <ReorderHandle label={asset.fileName} {...imageHandleProps(node)} /> : null}
                      <NativeButton
                        className="native-icon-action compact"
                        title="上移图片"
                        onClick={
                          () => moveComplexEditorAsset(index, -1)}
                        disabled={index === 0}
                      >
                        <ArrowUp size={14} />
                      </NativeButton>
                      <NativeButton
                        className="native-icon-action compact"
                        title="下移图片"
                        onClick={
                          () => moveComplexEditorAsset(index, 1)}
                        disabled={index === complexEditorAssets.length - 1}
                      >
                        <ArrowDown size={14} />
                      </NativeButton>
                    </div>
                    <NativeButton
                      className="native-icon-action compact danger"
                      title="移除图片"
                      onClick={
                        () =>
                        void requestConfirm({
                          eyebrow: '移除素材图片',
                          title: asset.fileName,
                          description: '确认从这条复杂素材中移除这张图片？需要点击保存后才会真正生效。',
                          confirmText: '确认移除',
                          danger: true,
                          onConfirm: () =>
                            setComplexEditorAssets(
                              (current) =>
                              current.filter(
                                (entry) => entry.id !== asset.id),
                            ),
                        })
                      }
                    >
                      <Trash2 size={15} />
                    </NativeButton>
                  </figure>
                  )
                })}
                {complexEditorNewImages.map(
                  (file, index) => {
                  const node = newImageNodes[index]
                  return (
                  <figure
                    className="material-image-tile material-image-new"
                    key={node.key}
                    {...imageRowProps(node)}
                    draggable={false}
                  >
                    <LocalImagePreview
                      file={file}
                      onOpen={
                        (source) =>
                        openImageViewer(
                          [{ src: source, fileName: file.name, fileSize: file.size }],
                          0,
                        )
                      }
                    />
                    <figcaption>
                      <span title={file.name}>{file.name}</span>
                      <small>新图片 · {formatFileSize(file.size)}</small>
                    </figcaption>
                    <div className="image-order-actions">
                      {node.draggable ? <ReorderHandle label={file.name} {...imageHandleProps(node)} /> : null}
                      <NativeButton
                        className="native-icon-action compact"
                        title="上移图片"
                        onClick={
                          () => moveComplexEditorNewImage(index, -1)}
                        disabled={index === 0}
                      >
                        <ArrowUp size={14} />
                      </NativeButton>
                      <NativeButton
                        className="native-icon-action compact"
                        title="下移图片"
                        onClick={
                          () => moveComplexEditorNewImage(index, 1)}
                        disabled={index === complexEditorNewImages.length - 1}
                      >
                        <ArrowDown size={14} />
                      </NativeButton>
                    </div>
                    <NativeButton
                      className="native-icon-action compact danger"
                      title="移除图片"
                      onClick={
                        () =>
                        setComplexEditorNewImages(
                          (current) =>
                          current.filter(
                            (_, currentIndex) => currentIndex !== index),
                        )
                      }
                    >
                      <Trash2 size={15} />
                    </NativeButton>
                  </figure>
                  )
                })}
              </div>
            ) : (
              <NativeEmptyState
                className="native-empty-state material-image-empty"
                icon={<ImagePlus size={22} />}
                title="当前没有图片"
                description="可以拖拽图片、粘贴图片，或从设备选择图片加入这条素材。"
                action={(
                  <NativeButton className="native-action-button" type="button" onClick={
                    () => complexEditorImageInputRef.current?.click()}>
                    <Upload size={16} />
                    <span>选择图片</span>
                  </NativeButton>
                )}
              />
            )}

            <div
              className={isDraggingEditorImages ? 'image-drop-zone dragging' : 'image-drop-zone'}
              tabIndex={0}
              onDragEnter={
                (event) => {
                event.preventDefault()
                setIsDraggingEditorImages(true)
              }}
              onDragOver={
                (event) => event.preventDefault()}
              onDragLeave={
                (event) => {
                event.preventDefault()
                if (event.currentTarget === event.target) setIsDraggingEditorImages(false)
              }}
              onDrop={
                (event) => {
                event.preventDefault()
                setIsDraggingEditorImages(false)
                addComplexEditorImages(Array.from(event.dataTransfer.files))
              }}
            >
              <Upload size={22} />
              <div className="image-drop-copy">
                <strong>添加图片</strong>
                <span>拖拽图片、粘贴截图，或从电脑/手机相册选择。</span>
              </div>
              <NativeButton
                className="native-action-button image-drop-action"
                leadingIcon={<Upload size={16} />}
                onClick={
                  () => complexEditorImageInputRef.current?.click()}
              >
                选择图片
              </NativeButton>
            </div>
            <NativeTextField
              ref={complexEditorImageInputRef}
              className="visually-hidden native-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              tabIndex={-1}
              aria-hidden="true"
              onChange={
                (event) => {
                addComplexEditorImages(Array.from(event.target.files ?? []))
                event.currentTarget.value = ''
              }}
            />
          </div>
        </div>

        <footer className="material-editor-footer">
          <span>删除图片、追加图片等修改仅在保存后生效</span>
          <div className="button-row">
            <NativeButton className="native-action-button" onClick={requestClose} disabled={busy || complexEditorLoading}>
              取消
            </NativeButton>
            <NativeButton
              className="native-action-button primary"
              onClick={() => void saveComplexMaterialEditor(explicitTags === undefined ? undefined : { tags: explicitTags })}
              disabled={busy || complexEditorLoading}
            >
              <Save size={17} />
              <span>保存修改</span>
            </NativeButton>
          </div>
        </footer>
      </div>
    </section>
    {confirmation}
    </DialogPortal>
  )
}
