import type {
  ClipboardEvent,
  Dispatch,
  RefObject,
  SetStateAction,
} from 'react'
import type { CustomFieldValue } from '../customFields'
import { mergeSourceArtifacts, withCanonicalSourceText, type SourceArtifactDraft } from '../sourceArtifact'
import { clipboardImageFiles, pasteRichTextAtSelection } from './materialRichPaste'
import { offlineQueueScope } from './offlineQueueScope'
import {
  errorMessage,
  materialImagePayloads,
  MAX_IMAGES_PER_MATERIAL,
  moveArrayItem,
  normalizedWeight,
  randomId,
  validateMaterialImages,
  type AppData,
  type MaterialItem,
  type UploadProgress,
} from './appSupport'
import type { ComplexEditorState } from './appStateHelpers'
import type { useMaterialBackend } from './backendHooks'

type ComplexMaterialEditorBackend = Pick<ReturnType<typeof useMaterialBackend>,
  'getMaterialDetail' | 'updateComplexItem'
>

export type ComplexMaterialEditorSaveOverride = { text?: string; tags?: string[] }

export function complexEditorUploadKey(file: File) {
  return `upload:${file.name}:${file.size}:${file.lastModified}`
}

type ComplexEditorSetters = {
  setComplexEditorAssets: Dispatch<SetStateAction<ComplexEditorState['complexEditorAssets']>>
  setComplexEditorEnabled: Dispatch<SetStateAction<ComplexEditorState['complexEditorEnabled']>>
  setComplexEditorItem: Dispatch<SetStateAction<ComplexEditorState['complexEditorItem']>>
  setComplexEditorLoading: Dispatch<SetStateAction<ComplexEditorState['complexEditorLoading']>>
  setComplexEditorNewImages: Dispatch<SetStateAction<ComplexEditorState['complexEditorNewImages']>>
  setComplexEditorText: Dispatch<SetStateAction<ComplexEditorState['complexEditorText']>>
  setComplexEditorTitle: Dispatch<SetStateAction<ComplexEditorState['complexEditorTitle']>>
  setComplexEditorWeight: Dispatch<SetStateAction<ComplexEditorState['complexEditorWeight']>>
  setIsDraggingEditorImages: Dispatch<SetStateAction<ComplexEditorState['isDraggingEditorImages']>>
}

type CreateComplexMaterialEditorActionsOptions = {
  backend: ComplexMaterialEditorBackend
  config: {
    autoDeduplicate: boolean
    maxImagesPerMaterial?: number
  }
  persistence: {
    applyData: (data: AppData | null | undefined) => unknown
    runAction: (action: () => Promise<void>) => Promise<boolean>
  }
  refs: {
    request: { current: { sequence: number; controller: AbortController | null; pendingPaste?: Promise<unknown>; sourceArtifact?: SourceArtifactDraft | null; saving?: boolean; saveAttempt?: { signature: string; requestId: string }; latestState?: CreateComplexMaterialEditorActionsOptions['state'] } }
    imageInput: RefObject<HTMLInputElement | null>
    textarea: RefObject<HTMLTextAreaElement | null>
  }
  setters: ComplexEditorSetters & {
    setCustomFields: Dispatch<SetStateAction<Record<string, CustomFieldValue>>>
    setNotice: (message: string) => void
    setUploadProgress: Dispatch<SetStateAction<UploadProgress | null>>
  }
  state: ComplexEditorState & {
    customFields: Record<string, CustomFieldValue>
  }
}

function positiveLimit(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && Number(value) > 0 ? Math.floor(Number(value)) : fallback
}

/** 封装复杂素材详情的加载、图片编排与保存。 */
export function createComplexMaterialEditorActions({
  backend,
  config,
  persistence,
  refs,
  setters,
  state,
}: CreateComplexMaterialEditorActionsOptions) {
  const maxImagesPerMaterial = positiveLimit(config.maxImagesPerMaterial, MAX_IMAGES_PER_MATERIAL)
  // 动作工厂每次渲染更新快照；等待粘贴后保存必须读取最新正文和图片。
  refs.request.current.latestState = state

  function invalidateRequest() {
    refs.request.current.controller?.abort()
    const sequence = refs.request.current.sequence + 1
    refs.request.current = { sequence, controller: null }
    return sequence
  }

  function closeComplexMaterialEditor() {
    invalidateRequest()
    setters.setComplexEditorItem(null)
    setters.setComplexEditorAssets([])
    setters.setComplexEditorNewImages([])
    setters.setComplexEditorTitle('')
    setters.setComplexEditorText('')
    setters.setComplexEditorEnabled(true)
    setters.setComplexEditorWeight(1)
    setters.setCustomFields({})
    setters.setComplexEditorLoading(false)
    setters.setIsDraggingEditorImages(false)
  }

  async function openComplexMaterialEditor(item: MaterialItem) {
    const sequence = invalidateRequest()
    const controller = new AbortController()
    refs.request.current = { sequence, controller }
    const isCurrent = () => !controller.signal.aborted && refs.request.current.sequence === sequence
    setters.setComplexEditorItem(item)
    setters.setComplexEditorAssets([])
    setters.setComplexEditorNewImages([])
    setters.setComplexEditorTitle(item.title ?? '')
    setters.setComplexEditorText(item.itemType === 'text' ? item.value : '')
    setters.setComplexEditorEnabled(item.enabled)
    setters.setComplexEditorWeight(normalizedWeight(item.weight))
    setters.setCustomFields(item.customFields ?? {})
    setters.setComplexEditorLoading(true)
    try {
      const detail = await backend.getMaterialDetail(item.id, { signal: controller.signal })
      if (!isCurrent()) return
      // 最新快照需随编辑保留；仅继承已经验证的原件，正文保存时另行更新。
      refs.request.current.sourceArtifact = detail.sourceArtifact?.integrityVerified ? detail.sourceArtifact : null
      setters.setComplexEditorItem(detail.item)
      setters.setComplexEditorAssets(detail.assets)
      setters.setComplexEditorTitle(detail.item.title ?? '')
      setters.setComplexEditorText(
        detail.item.itemType === 'image' || detail.item.itemType === 'gallery' ? '' : detail.item.value,
      )
      setters.setComplexEditorEnabled(detail.item.enabled)
      setters.setComplexEditorWeight(normalizedWeight(detail.item.weight))
      setters.setCustomFields(detail.item.customFields ?? {})
    } catch (error) {
      if (!isCurrent()) return
      closeComplexMaterialEditor()
      setters.setNotice(errorMessage(error))
    } finally {
      if (isCurrent()) {
        refs.request.current = { ...refs.request.current, controller: null }
        setters.setComplexEditorLoading(false)
      }
    }
  }

  function addComplexEditorImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setters.setNotice(warning)
    setters.setComplexEditorNewImages((current) => {
      const available = Math.max(0, maxImagesPerMaterial - state.complexEditorAssets.length)
      const next = [...current]
      const existing = new Set(current.map(complexEditorUploadKey))
      for (const file of accepted) {
        const key = complexEditorUploadKey(file)
        if (!existing.has(key) && next.length < available) {
          existing.add(key)
          next.push(file)
        }
      }
      if (accepted.length && next.length >= available) {
        setters.setNotice(`单条素材最多保留 ${maxImagesPerMaterial} 张图片`)
      }
      return next
    })
  }

  function moveComplexEditorAsset(index: number, direction: -1 | 1) {
    setters.setComplexEditorAssets((current) => moveArrayItem(current, index, index + direction))
  }

  function moveComplexEditorNewImage(index: number, direction: -1 | 1) {
    setters.setComplexEditorNewImages((current) => moveArrayItem(current, index, index + direction))
  }

  function handleComplexEditorPaste(event: ClipboardEvent) {
    const files = clipboardImageFiles(event, 'pasted-edit-image')
    if (!files.length) return
    event.preventDefault()
    addComplexEditorImages(files)
    setters.setNotice(`已粘贴 ${files.length} 张图片`)
  }

  function handleComplexEditorTextPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const request = refs.request.current
    const sequence = request.sequence
    const isCurrent = () => refs.request.current.sequence === sequence
    const paste = pasteRichTextAtSelection(event, {
      currentValue: refs.textarea.current?.value ?? state.complexEditorText,
      imagePrefix: 'pasted-edit-image',
      targetRef: refs.textarea,
      update: setters.setComplexEditorText,
      onImages: addComplexEditorImages,
      onNotice: setters.setNotice,
      onSourceArtifact: (artifact) => { request.sourceArtifact = mergeSourceArtifacts(request.sourceArtifact, artifact) },
      isCurrent,
    })
    const pending = Promise.all([request.pendingPaste, paste]).catch((error) => {
      if (isCurrent()) setters.setNotice(`粘贴处理失败：${errorMessage(error)}`)
    }).finally(() => {
      if (request.pendingPaste === pending) request.pendingPaste = undefined
    })
    request.pendingPaste = pending
    return pending
  }

  async function saveComplexMaterialEditor(override?: ComplexMaterialEditorSaveOverride) {
    const request = refs.request.current
    if (request.saving) return
    request.saving = true
    try {
      const sequence = request.sequence
      if (request.pendingPaste) {
        while (request.pendingPaste !== undefined) await request.pendingPaste
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
      }
      if (refs.request.current.sequence !== sequence) return
      const current = request.latestState ?? state
      if (!current.complexEditorItem) return
      const text = override?.text ?? refs.textarea.current?.value ?? current.complexEditorText
      if (
        !text.trim()
        && !current.complexEditorAssets.length
        && !current.complexEditorNewImages.length
      ) {
        setters.setNotice('素材必须包含文本或图片')
        return
      }

      const item = current.complexEditorItem
      await persistence.runAction(async () => {
        const newImages = await materialImagePayloads(current.complexEditorNewImages, (done, total, label) =>
          setters.setUploadProgress({ done, total, label }),
        )
        const payload = {
          id: item.id,
          title: current.complexEditorTitle,
          text,
          // 原始 MIME 不随编辑消失；图片顺序可能已调整，由服务端按当前资产重建文件元数据。
          ...(request.sourceArtifact ? { sourceArtifact: withCanonicalSourceText(request.sourceArtifact, text, []) } : {}),
          ...(override?.tags === undefined ? {} : { tags: override.tags }),
          enabled: current.complexEditorEnabled,
          weight: normalizedWeight(current.complexEditorWeight),
          keepAssetIds: current.complexEditorAssets.map((asset) => asset.id),
          newImages,
          customFields: current.customFields,
          autoDeduplicate: config.autoDeduplicate,
          expectedRevision: item.revision,
        }
        const signature = JSON.stringify({ scope: offlineQueueScope(), payload })
        if (request.saveAttempt?.signature !== signature) request.saveAttempt = { signature, requestId: randomId() }
        const result = await backend.updateComplexItem({ ...payload, requestId: request.saveAttempt.requestId })
        request.saveAttempt = undefined
        // 保存可能晚于下一次打开返回，不能关闭或清空新的编辑草稿。
        if (refs.request.current.sequence === sequence) closeComplexMaterialEditor()
        persistence.applyData(result.data)
        setters.setNotice(result.message)
        setters.setUploadProgress(null)
      })
    } finally { request.saving = false }
  }

  return {
    actions: {
      addComplexEditorImages,
      closeComplexMaterialEditor,
      handleComplexEditorPaste,
      handleComplexEditorTextPaste,
      moveComplexEditorAsset,
      moveComplexEditorNewImage,
      openComplexMaterialEditor,
      saveComplexMaterialEditor,
    },
    refs: {
      imageInput: refs.imageInput,
      textarea: refs.textarea,
    },
  }
}
