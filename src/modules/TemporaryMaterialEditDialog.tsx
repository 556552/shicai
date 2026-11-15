import { useEffect, useRef, useState } from 'react'
import { BufferedTextArea, DialogPortal, NativeButton, NativeDialog, NativeTextField } from '../ui/native'
import { MAX_COMPLEX_BATCH_BYTES, MAX_IMAGES_PER_MATERIAL, validateMaterialImages } from './appSupport'
import { temporaryImageIdentity, type TemporaryMaterial } from './simpleGeneration'
import { TemporaryMaterialImagePicker } from './TemporaryMaterialImagePicker'
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'

type TemporaryMaterialEditDialogProps = {
  item: TemporaryMaterial
  onClose: () => void
  onSave: (item: TemporaryMaterial) => void
}

/** 单条编辑只提交当前临时池草稿；取消或卸载后，异步图片摘要不再提交。 */
export function TemporaryMaterialEditDialog({ item, onClose, onSave }: TemporaryMaterialEditDialogProps) {
  const [title, setTitle] = useState(item.title)
  const [text, setText] = useState(item.value)
  const [images, setImages] = useState(item.images)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const attempt = useRef(0)
  const pending = useRef(false)
  useEffect(() => () => { attempt.current += 1 }, [])

  function cancel() {
    attempt.current += 1
    onClose()
  }

  const closeGuard = useUnsavedChangesGuard({
    blocked: saving,
    guardWorkspaceLeave: true,
    isDirty: () => title !== item.title || (textareaRef.current?.value ?? text) !== item.value
      || images.length !== item.images.length || images.some((image, index) => image !== item.images[index]),
    onClose: cancel,
  })

  function addImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    const next = [...images, ...accepted]
    if (next.length > MAX_IMAGES_PER_MATERIAL || next.reduce((sum, file) => sum + file.size, 0) > MAX_COMPLEX_BATCH_BYTES) {
      setError('图片数量或容量超出限制，请减少后重试'); return
    }
    setImages(next)
    setError(warning)
  }

  async function save() {
    if (pending.current) return
    // 缓冲输入以当前可见内容为准，快速点击保存也不会漏掉末次编辑。
    const value = (textareaRef.current?.value ?? text).trim()
    if (!value && !images.length) { setError('请输入素材内容或选择图片'); return }
    pending.current = true
    setSaving(true)
    const current = ++attempt.current
    try {
      // 只改文本时复用已有摘要；附件变化才重新读取图片内容。
      let imageKey = item.imageKey
      if (images !== item.images || !imageKey) imageKey = images.length ? await temporaryImageIdentity(images, () => current === attempt.current) : null
      if (current !== attempt.current) return
      onSave({ ...item, title: title.trim(), value, images, imageKey })
      onClose()
    } catch (cause) {
      if (current === attempt.current) setError(cause instanceof Error ? cause.message : '修改未保存，请重试')
    } finally {
      if (current === attempt.current) { pending.current = false; setSaving(false) }
    }
  }

  return <DialogPortal><NativeDialog className="generator-core-dialog simple-generation-edit-dialog" label="编辑临时素材" title="编辑临时素材" description="修改仅在本次使用，不保存到素材库或历史。" closeBehavior="navigate" data-dialog-busy={saving} onClose={closeGuard.requestClose} footer={<>
    <NativeButton className="native-action-button" disabled={saving} onClick={closeGuard.requestClose}>取消</NativeButton>
    <NativeButton className="native-action-button primary" busy={saving} onClick={() => void save()}>保存修改</NativeButton>
  </>}>
    <div className="simple-generation-edit-form" aria-busy={saving} inert={saving} onPaste={(event) => {
      const files = Array.from(event.clipboardData.files)
      if (files.length) {
        // 混合粘贴交给原生输入保留纯文字和选区，仅图片粘贴才阻止默认行为。
        if (!event.clipboardData.getData('text/plain')) event.preventDefault()
        addImages(files)
      }
    }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addImages(Array.from(event.dataTransfer.files)) }}>
      <label><span>素材标题</span><NativeTextField value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder="选填，方便识别素材" /></label>
      <label><span>素材内容</span><BufferedTextArea ref={textareaRef} value={text} onValueChange={setText} rows={7} spellCheck={false} /></label>
      <TemporaryMaterialImagePicker files={images} onAdd={addImages} onRemove={(index) => setImages((current) => current.filter((_, position) => position !== index))} disabled={saving} />
      {error ? <p className="simple-generation-error" role="alert">{error}</p> : null}
    </div>
  </NativeDialog>{closeGuard.confirmation}</DialogPortal>
}