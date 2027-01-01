import { describe, expect, it } from 'vitest'
import dialogSource from './DocumentImportDialog.tsx?raw'
import targetGroupMenuSource from './DocumentPreviewTargetGroupMenu.tsx?raw'
import materialComposerActionsSource from './modules/useMaterialComposerActions.ts?raw'
import importTaskCreationSource from './modules/useImportTaskCreation.ts?raw'
import pdfLoaderSource from './pdfDocumentLoader.ts?raw'
import readerSource from './documentReaders.ts?raw'
import backendHooksSource from './modules/backendHooks.ts?raw'
import runtimeConstantsSource from './modules/appRuntimeConstants.ts?raw'
import bufferedSearchSource from './ui/BufferedSearchField.tsx?raw'
import importPolicySource from '../server/runtime/import-policy.mjs?raw'

describe('document import dialog contract', () => {
  it('renders all current PDF gallery thumbnails with per-image removal', () => {
    expect(dialogSource).toContain('pdfGalleryTarget.images.map')
    expect(dialogSource).not.toContain('pdfGalleryTarget.images.slice(0, 8)')
    expect(dialogSource).toContain('pdf-gallery-session-thumb-wrap')
    expect(dialogSource).toContain('pdf-gallery-session-thumb-remove')
    expect(dialogSource).toContain('removeItemImage(pdfGalleryTarget.id, imageIndex)')
  })

  it('keeps multi-PDF import append semantics independent from stale rendered state', () => {
    expect(dialogSource).toContain('loadPdfFile(file, jobId, !append && index === 0)')
    expect(dialogSource).toContain('preparePdfRenderSource(sourceId, file, importPolicy.rangeChunkBytes)')
    expect(dialogSource).toContain('renderPdfPagesWithWorker({')
    expect(dialogSource).toContain('ensureMainThreadPdfDocument(sourceId)')
    expect(dialogSource).not.toContain('extractPdfTextWithWorker(sourceId)')
    expect(dialogSource).not.toContain('extractPdfDocumentText(')
    expect(dialogSource).not.toContain('replaceItems(textBlocksToItems(preview.blocks, metadata))')
    expect(dialogSource).toContain("`${replaceExisting ? '已导入' : '已追加'} ${name}")
    expect(dialogSource).toContain('replaceExisting = true')
    expect(dialogSource).toContain('replaceExisting ? [source] : [...current, source]')
    expect(dialogSource).not.toContain('!pdfSources.length')
  })

  it('keeps smart PDF slicing batched with an optional runtime preview capacity', () => {
    expect(dialogSource).toContain('batchAnalyzeImageRectsWithWorker(page.file, bandRects, false)')
    expect(dialogSource).toContain('batchSliceImageWithWorker(page.file, rects')
    expect(dialogSource).not.toMatch(/bandRects\.slice\(|rects\.slice\(/)
    expect(dialogSource).toContain('importPolicy.maxPreviewItems && items.length + nextItems.length > importPolicy.maxPreviewItems')
    expect(dialogSource).not.toContain('VITE_DOCUMENT_IMPORT_MAX_ITEMS')
    expect(materialComposerActionsSource).toContain('positiveLimit(limits?.maxComplexItems, MAX_COMPLEX_MATERIAL_ITEMS)')
    expect(materialComposerActionsSource).toContain('saveDocumentDraftBatches(drafts, maxComplexItems')
    expect(materialComposerActionsSource).toContain('persistence.saveComplexDraftEntries(batch, activeGroupId,')
    // 素材保存已走持久化任务；验证有界暂存完成后才进入后台队列。
    expect(importTaskCreationSource).toContain('complexDraftBatches(drafts)')
    const stageIndex = importTaskCreationSource.indexOf('await stageImportBatchAssets({')
    expect(stageIndex).toBeGreaterThan(-1)
    expect(importTaskCreationSource.indexOf('await enqueuePreparedImport(importTask.session, drafts, activeGroupId)', stageIndex)).toBeGreaterThan(stageIndex)
    expect(importTaskCreationSource).toContain('const queuedSession = await backend.enqueueImportSession(session.id)')
  })

  it('renders the complete requested PDF page range in bounded batches', () => {
    expect(dialogSource).toContain('for (let batchFrom = from; batchFrom <= to; batchFrom += pdfRenderLimit)')
    expect(dialogSource).toContain('const batchTo = Math.min(to, batchFrom + pdfRenderLimit - 1)')
    expect(dialogSource).toContain('pages.push(...renderedPages)')
    expect(dialogSource).not.toContain('const to = Math.min(requestedTo, from + pdfRenderLimit - 1)')
    expect(dialogSource).not.toContain('已自动截取第')
  })

  it('keeps document file size unlimited by default while preserving optional deployment limits', () => {
    expect(importPolicySource).toContain("optionalPositiveLimit(env, 'DOCUMENT_IMPORT_MAX_FILE_BYTES')")
    expect(importPolicySource).toContain("optionalPositiveLimit(env, 'DOCUMENT_IMPORT_MAX_TOTAL_BYTES')")
    expect(importPolicySource).not.toContain('VITE_DOCUMENT_IMPORT')
    expect(dialogSource).toContain('pickBrowserFiles(DOCUMENT_IMPORT_ACCEPT')
    expect(dialogSource).not.toMatch(/100\s*\*\s*1024\s*\*\s*1024|300\s*\*\s*1024\s*\*\s*1024/)
    expect(pdfLoaderSource).toContain('createFileRangeTransport')
    expect(pdfLoaderSource).toContain('disableAutoFetch: true')
    expect(pdfLoaderSource).toContain('destroy: () => loadingTask.destroy()')
  })

  it('supports readable document files and server-fetched URLs through the same preview flow', () => {
    expect(dialogSource).toContain('readImportDocument(imported, {}, documentAbortRef.current?.signal)')
    expect(dialogSource).toContain('readClipboardImportDocument()')
    expect(dialogSource).toContain('粘贴文本')
    expect(dialogSource).toContain('sourceBackend.fetchWebDocument(requestedUrl, documentAbortRef.current?.signal)')
    expect(backendHooksSource).toContain("callBackend<FetchedWebDocument>('fetch_web_document'")
    expect(dialogSource).toContain('readingDocumentBlocks(')
    expect(dialogSource).toContain('documentSnapshotMetadata(')
    expect(readerSource).toContain("sourceType: 'url'")
    expect(readerSource).toContain("storage: 'material_value'")
  })

  it('parses DOCX on a worker without pulling turndown into the archive parser', () => {
    expect(readerSource).toContain("import { parseDocxDocument } from './documentDocxWorkerClient'")
    expect(readerSource).toContain('await parseDocxDocument(data, fileName, signal)')
    expect(readerSource).toContain('await yieldToMainThread()')
  })

  it('imports code repositories through the shared backend orchestration layer', () => {
    expect(dialogSource).toContain('sourceBackend.snapshotCodeRepository({')
    expect(backendHooksSource).toContain("callBackend<CodeRepositorySnapshotResult>('snapshot_code_repository'")
    expect(dialogSource).toContain('<option value="symbol">按函数 / 类</option>')
    expect(dialogSource).toContain('<option value="file">按文件</option>')
  })

  it('defers preview target-group options until the row menu opens', () => {
    expect(dialogSource.match(/<PreviewTargetGroupMenu\b/g)).toHaveLength(5)
    expect(dialogSource).not.toContain('{targetGroups.map(')
    expect(targetGroupMenuSource).toContain('flushSync')
    expect(targetGroupMenuSource).toContain('visiblePreviewTargetGroups')
    expect(targetGroupMenuSource).toContain('PREVIEW_TARGET_GROUP_PAGE_SIZE')
    expect(targetGroupMenuSource).not.toMatch(/className="document-preview-target"[\s\S]{0,240}targetGroups\.map/)
  })

  it('buffers preview search while keeping clear and explicit commits immediate', () => {
    expect(dialogSource).toContain('<BufferedSearchField')
    expect(dialogSource).toContain('commitDelayMs={DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS}')
    expect(dialogSource).toContain('onValueChange={setPreviewSearch}')
    expect(dialogSource).not.toMatch(/<NativeTextField\s+value=\{previewSearch\}/)
    expect(runtimeConstantsSource).toContain('export const DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS = 180')
    expect(bufferedSearchSource).toContain('if (!nextValue) buffered.commit(nextValue)')
  })
})