import {
  type ClipboardEvent,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
} from 'react'
import { mergeSourceArtifacts, withCanonicalSourceText, type SourceArtifactDraft } from '../sourceArtifact'
import { pasteBulkMaterial, pasteRichTextAtSelection } from './materialRichPaste'

type ComplexMaterialPasteOptions = {
  bulkInput: string
  complexText: string
  bulkTextareaRef: RefObject<HTMLTextAreaElement | null>
  complexTextAreaRef: RefObject<HTMLTextAreaElement | null>
  setBulkInput: Dispatch<SetStateAction<string>>
  setComplexText: Dispatch<SetStateAction<string>>
  setSourceArtifact: Dispatch<SetStateAction<SourceArtifactDraft | null>>
  sourceArtifact: SourceArtifactDraft | null
  addImages: (files: File[]) => void
  switchToComplex: () => void
  setNotice: (notice: string) => void
  focusComplex: () => void
}

function pasteErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function useComplexMaterialPaste(options: ComplexMaterialPasteOptions) {
  const sourceArtifactRef = useRef(options.sourceArtifact)
  const complexTextRef = useRef(options.complexText)
  const pendingPasteRef = useRef<Promise<boolean> | null>(null)

  useEffect(() => {
    sourceArtifactRef.current = options.sourceArtifact
    complexTextRef.current = options.complexText
  }, [options.sourceArtifact, options.complexText])

  async function trackPaste(pastePromise: Promise<boolean>) {
    const previousPaste = pendingPasteRef.current
    const trackedPaste = previousPaste
      ? Promise.all([previousPaste, pastePromise]).then(([, pasted]) => pasted)
      : pastePromise
    const safePaste = trackedPaste.catch((error) => {
      options.setNotice(`粘贴处理失败：${pasteErrorMessage(error)}`)
      return false
    })
    pendingPasteRef.current = safePaste
    try {
      return await safePaste
    } finally {
      if (pendingPasteRef.current === safePaste) pendingPasteRef.current = null
    }
  }

  async function handleBulkMaterialPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    let mergedText = ''
    await trackPaste(pasteBulkMaterial(event, {
      currentValue: options.bulkTextareaRef.current?.value ?? options.bulkInput,
      onImages: options.addImages,
      onRichText: (pasted) => {
        const current = options.complexTextAreaRef.current?.value ?? complexTextRef.current
        mergedText = current ? `${current}\n\n${pasted}` : pasted
        complexTextRef.current = mergedText
        if (options.complexTextAreaRef.current) options.complexTextAreaRef.current.value = mergedText
        options.setBulkInput('')
        options.setComplexText(mergedText)
      },
      onSourceArtifact: (artifact) => {
        const merged = mergeSourceArtifacts(sourceArtifactRef.current, withCanonicalSourceText(artifact, mergedText) ?? artifact)
        sourceArtifactRef.current = merged
        options.setSourceArtifact(merged)
      },
      onSwitchToComplex: options.switchToComplex,
      onNotice: options.setNotice,
      onFocusComplex: options.focusComplex,
    }))
  }

  async function handleComplexTextPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    await trackPaste(pasteRichTextAtSelection(event, {
      currentValue: options.complexTextAreaRef.current?.value ?? options.complexText,
      imagePrefix: 'pasted-image',
      targetRef: options.complexTextAreaRef,
      update: options.setComplexText,
      onImages: options.addImages,
      onNotice: options.setNotice,
      onSourceArtifact: (artifact) => {
        const merged = mergeSourceArtifacts(sourceArtifactRef.current, artifact)
        sourceArtifactRef.current = merged
        options.setSourceArtifact(merged)
      },
    }))
  }

  async function waitForPendingPaste() {
    if (!pendingPasteRef.current) return
    while (pendingPasteRef.current !== null) await pendingPasteRef.current
    // Let the controlled textarea commit the pasted value before a following save reads it.
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
  }

  return { handleBulkMaterialPaste, handleComplexTextPaste, sourceArtifactRef, waitForPendingPaste }
}
