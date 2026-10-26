import { ListPlus, Pencil, Save, X } from 'lucide-react'
import { lazy, Suspense, type ComponentProps } from 'react'
import type { ResultDisplayMode } from '../displayEngine'
import { NativeButton, NativeTextField } from '../ui/native'
import { AmbientSurface } from './AmbientSurface'
import {
  GeneratorWorkspaceOverview,
  LoadMoreButton,
  MediaResultGrid,
  TextResultPreview,
} from './appLazyComponents'
import { GenerationFeedbackPanel, GenerationIntentPanel } from './feedbackPanels'
import { GeneratorEmptyGuide, generatorEmptyGuideText } from './generatorEmptyGuide'
import { ResultActions, ResultDraftEditor } from './resultActions'
import { useDisplayAreaTools } from './useDisplayAreaTools'

// 查找条只在按下 ⌘F 或点开按钮后才需要，整套检索逻辑不该压在生成页首屏。
const FindInPageBar = lazy(() => import('./FindInPageBar').then((module) => ({ default: module.FindInPageBar })))

export type AppGenerationProgressView = {
  cancelDisabled: boolean
  current: number
  detail: string
  label: string
  onCancel: () => void
  total: number
}

export type AppGeneratorResultEditorView = {
  createLibraryDisabled: boolean
  draft: ComponentProps<typeof ResultDraftEditor>
  name: string
  onCreateLibrary: () => void | Promise<unknown>
  onFinish: () => void
  onNameChange: (value: string) => void
  onSave: () => void | Promise<unknown>
  saveDisabled: boolean
}

export type AppGeneratorTextPresentation = {
  currentGroupEmpty: boolean
  emptyGuide: ComponentProps<typeof GeneratorEmptyGuide> | null
  libraryEmpty: boolean
  preview: Omit<ComponentProps<typeof TextResultPreview>, 'emptyAction' | 'emptyText'>
}

export type AppGeneratorResultPresentation =
  | { grid: ComponentProps<typeof MediaResultGrid>; kind: 'structured' }
  | { kind: 'text'; text: AppGeneratorTextPresentation }

export type AppGeneratorResultView = {
  actions: Omit<ComponentProps<typeof ResultActions>, 'resultCount'> | null
  count: number
  displayMode: ResultDisplayMode
  editor: AppGeneratorResultEditorView | null
  feedback: ComponentProps<typeof GenerationFeedbackPanel> | null
  loadMore: ComponentProps<typeof LoadMoreButton>
  presentation: AppGeneratorResultPresentation
  sourceLabel: string | null
  text: string
  visual: ComponentProps<typeof AmbientSurface>['visual']
}

export type AppGeneratorRouteProps = {
  active: boolean
  intent: ComponentProps<typeof GenerationIntentPanel> | null
  overview: ComponentProps<typeof GeneratorWorkspaceOverview>
  progress: AppGenerationProgressView | null
  result: AppGeneratorResultView
}

/** Generator route with presentation-only branching isolated from application orchestration. */
export function AppGeneratorRoute({ active, intent, overview, progress, result }: AppGeneratorRouteProps) {
  const {
    closeFind,
    copyRich,
    exportHtml,
    exportMarkdown,
    exportPdf,
    findAvailable,
    findOpen,
    findScopeRef,
    handleFindShortcut,
    richCopyLabel,
    setDisplaySource,
    toggleFind,
  } = useDisplayAreaTools({
    contentKey: `${result.count}:${result.displayMode}:${result.sourceLabel ?? ''}`,
    exportName: result.editor?.name?.trim() || result.sourceLabel?.trim() || '生成结果',
    plainText: result.text,
  })
  if (!active) return null

  return (
    <section className="workspace-module-page generator-workspace-page">
      <Suspense fallback={null}>
        <GeneratorWorkspaceOverview {...overview} />
      </Suspense>

      {intent ? <GenerationIntentPanel {...intent} /> : null}

      {progress ? (
        <section className="generation-progress" role="status" aria-live="polite">
          <span>
            <small>生成进度 · {progress.current}/{progress.total}</small>
            <strong>{progress.label}</strong>
            <em>{progress.detail}</em>
          </span>
          <progress value={progress.current} max={progress.total} />
          <NativeButton className="native-action-button" onClick={progress.onCancel} disabled={progress.cancelDisabled}>
            <X size={15} /><span>取消</span>
          </NativeButton>
        </section>
      ) : null}

      <AmbientSurface
        className={`result-ambient-panel ${result.displayMode === 'document' ? 'result-document-mode' : ''}`}
        data-testid="generation-results"
        visual={result.visual}
        intensity={result.text ? 'focus' : 'quiet'}
      >
        <div className="result-header">
          <div>
            <span className="eyebrow">结果</span>
            <strong>{result.count} 条</strong>
            {result.sourceLabel ? <span className="result-source">{result.sourceLabel}</span> : null}
          </div>
          {result.actions ? (
            <ResultActions
              {...result.actions}
              resultCount={result.count}
              find={findAvailable ? { active: findOpen, onToggle: toggleFind } : null}
              copyRich={{ label: richCopyLabel, onCopy: () => void copyRich() }}
              exportAs={{ onHtml: exportHtml, onMarkdown: exportMarkdown, onPdf: () => void exportPdf() }}
            />
          ) : null}
        </div>

        {findOpen && findAvailable ? (
          <Suspense fallback={null}>
            <FindInPageBar
              containerRef={findScopeRef}
              contentKey={`${result.count}:${result.displayMode}`}
              onClose={closeFind}
            />
          </Suspense>
        ) : null}

        {result.feedback ? <GenerationFeedbackPanel {...result.feedback} /> : null}

        {result.editor ? (
          <div className="result-draft-panel">
            <div className="result-draft-toolbar">
              <NativeTextField
                value={result.editor.name}
                onChange={(event) => result.editor?.onNameChange(event.target.value)}
                placeholder="结果集名称"
                title="结果集名称"
              />
              <NativeButton className="native-action-button" type="button" onClick={result.editor.onFinish}>
                <Pencil size={16} />
                <span>完成编辑</span>
              </NativeButton>
              <NativeButton className="native-action-button" type="button" onClick={result.editor.onSave} disabled={result.editor.saveDisabled}>
                <Save size={16} />
                <span>保存结果集</span>
              </NativeButton>
              <NativeButton className="native-action-button" type="button" onClick={result.editor.onCreateLibrary} disabled={result.editor.createLibraryDisabled}>
                <ListPlus size={16} />
                <span>创建素材库</span>
              </NativeButton>
            </div>
            <ResultDraftEditor {...result.editor.draft} />
          </div>
        ) : null}

        {/*
         * 查找范围与复制源都指向这一层。它用 display: contents 不产生盒子，因此两种展示形态原来的
         * flex 布局关系不变；检索走 TreeWalker、复制取渲染后的 HTML 与可见纯文本，都不依赖它自身有布局盒。
          */}
        <div
          className="result-body-host"
          ref={setDisplaySource}
          onKeyDown={(event) => handleFindShortcut(event)}
        >
          {result.presentation.kind === 'structured' ? (
            <div className="media-result-box">
              <MediaResultGrid {...result.presentation.grid} />
              <LoadMoreButton {...result.loadMore} />
            </div>
          ) : (
            <>
              <TextResultPreview
                {...result.presentation.text.preview}
                emptyText={generatorEmptyGuideText(
                  result.presentation.text.libraryEmpty,
                  result.presentation.text.currentGroupEmpty,
                )}
                emptyAction={result.presentation.text.emptyGuide
                  ? <GeneratorEmptyGuide {...result.presentation.text.emptyGuide} />
                  : undefined}
              />
              <LoadMoreButton {...result.loadMore} />
            </>
          )}
        </div>
      </AmbientSurface>
    </section>
  )
}