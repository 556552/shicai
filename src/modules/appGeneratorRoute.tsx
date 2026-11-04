import { ListPlus, Pencil, Save, X } from 'lucide-react'
import { Activity, lazy, Suspense, useState, type ComponentProps } from 'react'
import type { ResultDisplayMode } from '../displayEngine'
import type { GenerationProgressView } from './generationProgress'
import { NativeButton, NativeEmptyState, NativeSegmentedControl, NativeTextField } from '../ui/native'
import { AmbientSurface } from './AmbientSurface'
import { DeferredComponent } from '../ui/DeferredComponent'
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
import { WorkspaceIcon, WorkspacePageHeader } from './workspaceIdentity'

// 分类逐层生成按需加载，普通生成保留原有加载边界。
const loadGenerationHierarchy = (retry: boolean) => retry
  ? import('./GenerationHierarchyWorkspace?retry').then((module) => module.GenerationHierarchyWorkspace)
  : import('./GenerationHierarchyWorkspace').then((module) => module.GenerationHierarchyWorkspace)

function GenerationHierarchyWorkspace(props: ComponentProps<(typeof import('./GenerationHierarchyWorkspace'))['GenerationHierarchyWorkspace']>) {
  return <DeferredComponent load={loadGenerationHierarchy} componentProps={props} label="分类逐层生成" errorClassName="native-empty-state" />
}

// 查找条只在按下 ⌘F 或点开按钮后才需要，整套检索逻辑不该压在生成页首屏。
const FindInPageBar = lazy(() => import('./FindInPageBar').then((module) => ({ default: module.FindInPageBar })))

export type { GenerationProgressView as AppGenerationProgressView } from './generationProgress'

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
  error: { message: string; busy: boolean; onRetry: () => void } | null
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
  hierarchy?: ComponentProps<typeof GenerationHierarchyWorkspace>
  intent: ComponentProps<typeof GenerationIntentPanel> | null
  overview: ComponentProps<typeof GeneratorWorkspaceOverview>
  progress: GenerationProgressView | null
  result: AppGeneratorResultView
  recent?: { source: string; count: number; format: string } | null
  onOpenHistory?: () => void
}

/** Generator route with presentation-only branching isolated from application orchestration. */
export function AppGeneratorRoute({ active, hierarchy, intent, overview, progress, result, recent, onOpenHistory }: AppGeneratorRouteProps) {
  const [feedbackFocused, setFeedbackFocused] = useState(false)
  const [hierarchyMode, setHierarchyMode] = useState(false)
  const [visited, setVisited] = useState(active)
  const [hierarchyVisited, setHierarchyVisited] = useState(false)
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
  const intentFocused = Boolean(intent && !progress && !result.error)
  const showFeedback = Boolean(feedbackFocused && result.feedback?.enabled && result.feedback.assessment && !progress && !result.error)
  const feedbackPanel = result.feedback ? <GenerationFeedbackPanel {...result.feedback} onAssess={(value, reason) => {
    setFeedbackFocused(true)
    result.feedback?.onAssess(value, reason)
  }} onRegenerate={() => { setFeedbackFocused(false); return result.feedback?.onRegenerate() }} /> : null
  if (active && !visited) setVisited(true)
  if (!active && !visited) return null
  // 已有素材时使用工作台空态；首次使用仍保留示例、导入和添加素材的真实入口。
  const readyToGenerate = !result.text && result.presentation.kind === 'text'
    && !result.presentation.text.libraryEmpty && !result.presentation.text.currentGroupEmpty

  // 意图与反馈使用顺序阅读布局，只有首页设置和结果需要双栏。
  return (
    <Activity mode={active ? 'visible' : 'hidden'}>
    <section className={`workspace-module-page generator-workspace-page${intentFocused || showFeedback ? ' generator-feedback-focus' : ' generator-home-page'}`}>
      {hierarchy ? <div className="generator-source-mode" style={{ gridColumn: '1 / -1' }}><NativeSegmentedControl label="生成方式" value={hierarchyMode ? 'hierarchy' : 'content'} onChange={(value) => { setHierarchyMode(value === 'hierarchy'); if (value === 'hierarchy') setHierarchyVisited(true) }} options={[{ value: 'content', label: '素材内容' }, { value: 'hierarchy', label: '分类逐层生成' }]} /></div> : null}
      {/* 首次使用才载入；切换方式或工作区时暂停 effects，保留各自的选择、草稿和抽取结果。 */}
      {hierarchyVisited && hierarchy ? <Activity mode={hierarchyMode ? 'visible' : 'hidden'}><div style={{ gridColumn: '1 / -1' }}><GenerationHierarchyWorkspace {...hierarchy} contentBasics={overview.basics} contentOptions={overview.options} progress={progress} /></div></Activity> : null}
      <Activity mode={hierarchyMode && hierarchy ? 'hidden' : 'visible'}>
      {intentFocused || showFeedback ? <>
        <WorkspacePageHeader className="generation-feedback-title" module="generator" title="随机生成" eyebrow={null} description={null} />
        {intentFocused && intent ? <>
          <GenerationIntentPanel {...intent} />
          <div className="generation-feedback-actions"><NativeButton className="native-action-button primary" disabled={overview.disabled} type="button" onClick={() => { intent.onClose?.(); overview.onGenerate() }}>生成</NativeButton><NativeButton className="native-action-button" type="button" onClick={intent.onClose}>返回生成</NativeButton></div>
        </> : <>{feedbackPanel}<NativeButton className="native-action-button generation-feedback-return" type="button" onClick={() => setFeedbackFocused(false)}>返回结果</NativeButton></>}
      </> : <>
      <Suspense fallback={null}>
        <GeneratorWorkspaceOverview {...overview} onGenerate={() => { setFeedbackFocused(false); overview.onGenerate() }} />
      </Suspense>

      <AmbientSurface
        className={`result-ambient-panel generator-home-results ${readyToGenerate ? 'generator-home-results-empty' : ''} ${result.displayMode === 'document' ? 'result-document-mode' : ''}`}
        data-testid="generation-results"
        visual={result.visual}
        intensity={result.text ? 'focus' : 'quiet'}
      >
        <div className="result-header">
          <div>
            <span className="eyebrow">生成结果</span>
            <strong>{result.count} 条</strong>
            {result.sourceLabel ? <span className="result-source">{result.sourceLabel}</span> : null}
          </div>
          {result.actions ? (
            <ResultActions
              {...result.actions}
              resultCount={result.count}
              find={findAvailable ? { active: findOpen, onToggle: toggleFind } : null}
              copyRich={{ label: richCopyLabel, onCopy: () => void copyRich() }}
              exportAs={{ onHtml: exportHtml, onMarkdown: exportMarkdown, onPdf: exportPdf }}
            />
          ) : null}
        </div>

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

        {findOpen && findAvailable ? (
          <Suspense fallback={null}>
            <FindInPageBar
              searchIcon={null}
              containerRef={findScopeRef}
              contentKey={`${result.count}:${result.displayMode}`}
              onClose={closeFind}
            />
          </Suspense>
        ) : null}

        {feedbackPanel}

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
          {result.error ? (
            <section className="generator-result-error" role="alert">
              <strong>暂时无法生成</strong>
              <p>{result.error.message}</p>
              <small>重试不会重复保存结果；也可以先调整生成范围。</small>
              <NativeButton variant="primary" disabled={result.error.busy} onClick={result.error.onRetry}>重新尝试生成</NativeButton>
            </section>
          ) : readyToGenerate ? (
            <NativeEmptyState
              className="generator-home-empty"
              icon={<WorkspaceIcon module="generator" size="entry" />}
              title="准备好，开始生成"
              description={<>选择生成范围，设置数量，<br />点击“开始生成”即可查看结果。</>}
            />
          ) : result.presentation.kind === 'structured' ? (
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
        {readyToGenerate ? <p className="generator-home-result-hint">生成后，可复制、导出或收藏结果。</p> : null}
      </AmbientSurface>
      {recent && onOpenHistory ? (
        <footer className="generator-home-recent">
          <WorkspaceIcon module="history" size="card" />
          <div className="generator-home-recent-copy">
            <strong>最近生成 · {recent.source}</strong>
            <small>{recent.count} 条结果 · {recent.format}输出</small>
          </div>
          <NativeButton className="native-action-button" onClick={onOpenHistory}>查看历史</NativeButton>
        </footer>
      ) : null}
      </>}
      </Activity>
    </section>
    </Activity>
  )
}