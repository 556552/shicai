import { ListPlus, Pencil, Save, X } from 'lucide-react'
import { Activity, lazy, Suspense, useEffect, useState, type ComponentProps } from 'react'
import type { ResultDisplayMode } from '../displayEngine'
import type { GenerationProgressView } from './generationProgress'
import type { GenerationSourceScope } from './generationSource'
import type { MaterialNodeDrawRequest } from './materialHierarchyTypes'
import type { GenerationHierarchyWorkspaceProps } from './GenerationHierarchyWorkspace'
import type { CurrentGenerationCommand } from './useCurrentGenerationCommand'
import type { GeneratorInspectorProps, GeneratorWorkspaceOverviewProps } from './generatorInspector'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState, NativeProgressBar, NativeTextField } from '../ui/native'
import { AmbientSurface } from './AmbientSurface'
import { DeferredComponent } from '../ui/DeferredComponent'
import {
  LoadMoreButton,
  MediaResultGrid,
  TextResultPreview,
} from './appLazyComponents'
import { GenerationFeedbackPanel, GenerationIntentPanel } from './feedbackPanels'
import { GeneratorEmptyGuide, generatorEmptyGuideText } from './generatorEmptyGuide'
import { ResultActions, ResultDraftEditor } from './resultActions'
import { MaterialLibraryCreateDialog } from './MaterialLibraryCreateDialog'
import { useDisplayAreaTools } from './useDisplayAreaTools'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT } from './offlineQueueScope'
import type { TemporaryMaterialPositionCreation, TemporaryMaterialSaveSession } from './temporaryMaterialSave'
import type { GeneratorWorkspaceLoad } from './useGeneratorWorkspaceModule'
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
  createLibraryDialog?: ComponentProps<typeof MaterialLibraryCreateDialog> | null
  /** 保留生成草稿的来源快照身份，用于判断取消前是否已有新结果。 */
  sourceSnapshot?: object | null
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
  hierarchy?: GenerationHierarchyWorkspaceProps
  onGenerationCommandChange?: (command: CurrentGenerationCommand | null) => void
  contentInspector?: GeneratorInspectorProps
  intent: ComponentProps<typeof GenerationIntentPanel> | null
  overview: GeneratorWorkspaceOverviewProps
  progress: GenerationProgressView | null
  result: AppGeneratorResultView
  recent?: { source: string; count: number; format: string } | null
  onOpenHistory?: () => void
}

/** Generator route with presentation-only branching isolated from application orchestration. */
export function AppGeneratorRoute({ active, hierarchy, onGenerationCommandChange, contentInspector, intent, overview, progress, result, recent, onOpenHistory, generatorLoad, onCloseScopePicker }: AppGeneratorRouteProps & { generatorLoad: GeneratorWorkspaceLoad; onCloseScopePicker?: () => void }) {
  const { GeneratorWorkspaceOverview, GeneratorSourcePicker } = generatorLoad.workspace ?? {}
  const [feedbackFocused, setFeedbackFocused] = useState(false)
  const hierarchyMode = Boolean(hierarchy?.selectedSource)
  // 保存尝试属于生成页会话，来源弹窗关闭或切换入口后仍沿用原请求确认。
  const [temporarySaveSession, setTemporarySaveSession] = useState<TemporaryMaterialSaveSession | null>(null)
  const [temporaryPositionCreation, setTemporaryPositionCreation] = useState<TemporaryMaterialPositionCreation | null>(null)
  useEffect(() => {
    // 新工作区不能继续确认旧数据集的请求，也不能被旧会话占住保存入口。
    const clearSaveSession = () => { setTemporarySaveSession(null); setTemporaryPositionCreation(null) }
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, clearSaveSession)
    return () => window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, clearSaveSession)
  }, [])
  const [visited, setVisited] = useState(active)
  const [hierarchySource, setHierarchySource] = useState<MaterialNodeDrawRequest['source'] | null>(null)
  useEffect(() => {
    if (!active || !hierarchyMode) onGenerationCommandChange?.(null)
  }, [active, hierarchyMode, onGenerationCommandChange])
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
  const intentFocused = !hierarchyMode && Boolean(intent && !progress && !result.error)
  const showFeedback = !hierarchyMode && Boolean(feedbackFocused && result.feedback?.enabled && result.feedback.assessment && !progress && !result.error)
  const feedbackPanel = result.feedback ? <GenerationFeedbackPanel {...result.feedback} onAssess={(value, reason) => {
    setFeedbackFocused(true)
    result.feedback?.onAssess(value, reason)
  }} onRegenerate={() => { setFeedbackFocused(false); return result.feedback?.onRegenerate() }} /> : null
  if (active && !visited) setVisited(true)
  if (!active && !visited) return null
  // 空结果共用紧凑高度；已有素材时使用工作台空态，首次使用仍保留示例、导入和添加入口。
  const readyToGenerate = !result.text && result.presentation.kind === 'text'
    && !result.presentation.text.libraryEmpty && !result.presentation.text.currentGroupEmpty

  function changeHierarchySource(source: MaterialNodeDrawRequest['source']) {
    setHierarchySource(source)
    hierarchy?.onSourceChange(source)
    setFeedbackFocused(false)
  }
  async function changeContentSource(scope: GenerationSourceScope) {
    const applied = await overview.onScopeChange(scope)
    if (applied !== false) hierarchy?.onSourceChange(null)
    return applied
  }
  const unifiedOverview = { ...overview, active, onScopeChange: changeContentSource,
    temporary: overview.temporary ? { ...overview.temporary, save: { session: temporarySaveSession, onChange: setTemporarySaveSession, positionCreation: temporaryPositionCreation, onPositionCreationChange: setTemporaryPositionCreation } } : undefined,
    ...(hierarchy ? { hierarchySource: hierarchyMode ? hierarchySource : null, onHierarchySourceChange: changeHierarchySource } : {}),
  }
  const contentResult = (onRegenerate?: () => void) => (
      <AmbientSurface
        className={`result-ambient-panel generator-home-results ${!result.text && result.presentation.kind === 'text' ? 'generator-home-results-empty' : ''} ${result.displayMode === 'document' ? 'result-document-mode' : ''}`}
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
            <NativeProgressBar aria-label="生成进度" value={progress.current / Math.max(1, progress.total)} />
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

        {hierarchyMode && result.feedback ? <GenerationFeedbackPanel {...result.feedback} onRegenerate={onRegenerate ?? result.feedback.onRegenerate} /> : feedbackPanel}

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
          {result.error && !hierarchyMode ? (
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
            <TextResultPreview
              {...result.presentation.text.preview}
              emptyText={generatorEmptyGuideText(
                result.presentation.text.libraryEmpty,
                result.presentation.text.currentGroupEmpty,
              )}
              emptyAction={result.presentation.text.emptyGuide
                ? <GeneratorEmptyGuide {...result.presentation.text.emptyGuide} />
                : undefined}
              footer={<LoadMoreButton {...result.loadMore} />}
            />
          )}
        </div>
        {readyToGenerate ? <p className="generator-home-result-hint">生成后，可复制、导出或收藏结果。</p> : null}
      </AmbientSurface>
  )

  // 意图与反馈使用顺序阅读布局，只有首页设置和结果需要双栏。
  return (
    <Activity mode={active ? 'visible' : 'hidden'}>
    <section className={`workspace-module-page generator-workspace-page${intentFocused || showFeedback ? ' generator-feedback-focus' : ' generator-home-page'}`}>
      {/* 节点范围独立于内容来源；生成叶子素材保存来源后，返回仍保留原分类与各层结果。 */}
      {hierarchySource && hierarchy && generatorLoad.workspace ? <Activity mode={hierarchyMode ? 'visible' : 'hidden'}><GenerationHierarchyWorkspace key={JSON.stringify(hierarchySource)} {...hierarchy} generatorWorkspace={generatorLoad.workspace} source={hierarchySource} overview={unifiedOverview} contentResult={contentResult} contentVersion={result.sourceSnapshot ?? null} contentInspector={contentInspector} active={active && hierarchyMode} onGenerationCommandChange={onGenerationCommandChange} visual={result.visual} progress={progress} /></Activity> : null}
      {hierarchyMode && !generatorLoad.workspace && !onCloseScopePicker ? <GeneratorWorkspaceLoadStatus load={generatorLoad} /> : null}
      <Activity mode={hierarchyMode && hierarchy ? 'hidden' : 'visible'}>
      {intentFocused || showFeedback ? <>
        <WorkspacePageHeader className="generation-feedback-title" module="generator" title="随机生成" eyebrow={null} description={null} />
        {intentFocused && intent ? <>
          <GenerationIntentPanel {...intent} />
          <div className="generation-feedback-actions"><NativeButton className="native-action-button primary" disabled={overview.disabled} type="button" onClick={() => { intent.onClose?.(); overview.onGenerate() }}>生成</NativeButton><NativeButton className="native-action-button" type="button" onClick={intent.onClose}>返回生成</NativeButton></div>
        </> : <>{feedbackPanel}<NativeButton className="native-action-button generation-feedback-return" type="button" onClick={() => setFeedbackFocused(false)}>返回结果</NativeButton></>}
      </> : <>
      {GeneratorWorkspaceOverview ? (
        <GeneratorWorkspaceOverview {...unifiedOverview} onGenerate={() => { setFeedbackFocused(false); overview.onGenerate() }} />
      ) : !onCloseScopePicker ? <GeneratorWorkspaceLoadStatus load={generatorLoad} /> : null}

      {!hierarchyMode ? contentResult() : null}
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
      {active && result.createLibraryDialog ? <MaterialLibraryCreateDialog {...result.createLibraryDialog} /> : null}
      {active && onCloseScopePicker ? GeneratorSourcePicker ? (
        <GeneratorSourcePicker {...unifiedOverview} disabled={!overview.statusOk || overview.busy} onChange={changeContentSource} onCloseCategoryDialog={onCloseScopePicker} />
      ) : (
        <DialogPortal>
          <NativeDialog
            className="generator-core-dialog deferred-dialog-loading"
            label="选择生成范围"
            title="选择生成范围"
            // 加载可以在取消后的同一帧结束，立即撤销打开意图，避免占位弹窗被内容接替。
            closeBehavior="navigate"
            onClose={onCloseScopePicker}
            footer={<NativeButton onClick={onCloseScopePicker}>取消</NativeButton>}
          >
            <GeneratorWorkspaceLoadStatus load={generatorLoad} />
          </NativeDialog>
        </DialogPortal>
      ) : null}
    </section>
    </Activity>
  )
}

function GeneratorWorkspaceLoadStatus({ load }: { load: GeneratorWorkspaceLoad }) {
  return (
    <section className="deferred-dialog-loading-card" role="status">
      <strong>{load.failed ? '暂时无法加载生成范围' : '正在加载生成范围…'}</strong>
      {load.onRetry ? <NativeButton onClick={(event) => {
        // 重试按钮即将卸载，先把焦点留在弹层，正式内容仍能找回原入口。
        event.currentTarget.closest<HTMLElement>('[data-dialog-root]')?.focus({ preventScroll: true })
        load.onRetry?.()
      }}>重试</NativeButton> : load.failed ? <small>请刷新页面后再试。</small> : null}
    </section>
  )
}