import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  FileText,
  Image,
  Lightbulb,
  ListChecks,
  RefreshCw,
  Shuffle,
  Sparkles,
  Users,
  Utensils,
} from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeTextArea, NativeTextField } from '../ui/native'
import { trackProductEvent, useWorkflowBackend } from './backendHooks'
import {
  WORKFLOW_DEFINITIONS,
  WORKFLOW_PURPOSES,
  parseWorkflowContent,
  workflowDefinition,
  workflowSampleItems,
} from './workflowDefinitions'
import { activateWorkflow, OPEN_WORKFLOW_LAUNCHER_EVENT } from './workflowEvents'
import { DEFAULT_DIALOG_ROOT_SELECTORS } from './dialogA11y'
import { shouldOpenWorkflowAutoPrompt, workflowStartupTargetRequested } from './workflowAutoPrompt'
import type {
  WorkflowContentMode,
  WorkflowDefinition,
  WorkflowInstallResult,
  WorkflowLauncherState,
  WorkflowPurpose,
} from './workflowTypes'

// 弹窗打开时才加载专属样式，Suspense 保证首次展示不出现无样式内容。
const WorkflowLauncherStyles = lazy(() => import('./workflowLauncherStyles'))
const ONBOARDING_VERSION = 1
const BLOCKING_DIALOG_SELECTOR = DEFAULT_DIALOG_ROOT_SELECTORS.join(',')
const FEEDBACK_STARTUP_TARGET_SELECTOR = '.feedback-center-sheet'
const ICONS: Record<string, ReactNode> = {
  'draw-lots': <Shuffle size={22} />,
  'roll-call': <Users size={22} />,
  'question-practice': <ListChecks size={22} />,
  'daily-reading': <BookOpen size={22} />,
  'meeting-agenda': <FileText size={22} />,
  'menu-choice': <Utensils size={22} />,
  'content-ideas': <Lightbulb size={22} />,
  'memory-cards': <Brain size={22} />,
  'image-inspiration-wall': <Image size={22} />,
}

function requestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `workflow-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

export function WorkflowLauncherProvider({ children }: { children: ReactNode }) {
  const backend = useWorkflowBackend()
  const autoPromptChecked = useRef(false)
  const installRequestId = useRef('')
  const operationPending = useRef(false)
  const [launcherState, setLauncherState] = useState<WorkflowLauncherState | null>(null)
  const [open, setOpen] = useState(false)
  const [autoPrompt, setAutoPrompt] = useState(false)
  const [selected, setSelected] = useState<WorkflowDefinition | null>(null)
  const [contentMode, setContentMode] = useState<WorkflowContentMode>('sample')
  const [groupName, setGroupName] = useState('')
  const [rawText, setRawText] = useState('')
  const [generationCount, setGenerationCount] = useState(1)
  const [installing, setInstalling] = useState(false)
  const [notice, setNotice] = useState('')
  const [installed, setInstalled] = useState<WorkflowInstallResult | null>(null)

  const refresh = useCallback(async () => {
    const state = await backend.loadState()
    setLauncherState(state)
    return state
  }, [backend])

  const choose = useCallback((definition: WorkflowDefinition) => {
    if (operationPending.current) return
    setSelected(definition)
    setContentMode('sample')
    setGroupName(definition.config.material.groupName)
    setRawText('')
    setGenerationCount(Math.max(1, Number(definition.config.random.countRequested) || 1))
    setInstalled(null)
    setNotice('')
    installRequestId.current = ''
  }, [])

  const show = useCallback((sceneId = '', automatic = false, refreshState = true) => {
    // 外部快捷入口也遵守保存锁，不能在请求进行中重置场景和幂等编号。
    if (operationPending.current) return
    const definition = sceneId ? workflowDefinition(sceneId) : null
    if (definition) choose(definition)
    else {
      setSelected(null)
      setInstalled(null)
      setNotice('')
    }
    setAutoPrompt(automatic)
    setOpen(true)
    trackProductEvent('workflow_launcher_opened', { featureKey: automatic ? 'first-run' : 'manual' })
    if (refreshState) void refresh().catch(() => undefined)
  }, [choose, refresh])

  useEffect(() => {
    let cancelled = false
    let frame = 0
    let observer: MutationObserver | null = null
    let startupTargetSeen = false
    const startupTargetRequested = workflowStartupTargetRequested(window.location.search)

    const blockingDialogOpen = () => Boolean(document.querySelector(BLOCKING_DIALOG_SELECTOR))
    const startupTargetOpen = () => startupTargetRequested && Boolean(document.querySelector(FEEDBACK_STARTUP_TARGET_SELECTOR))
    const disconnectObserver = () => {
      observer?.disconnect()
      observer = null
    }
    const attemptAutoPrompt = () => {
      if (cancelled) return
      // 中文注释：用户已手动打开工作流时取消待处理的首次引导，避免关闭后再次弹出。
      if (document.querySelector('.workflow-launcher-overlay')) {
        disconnectObserver()
        return
      }
      const blocked = blockingDialogOpen()
      if (startupTargetOpen()) startupTargetSeen = true
      if (!shouldOpenWorkflowAutoPrompt({ blockingDialogOpen: blocked, startupTargetRequested, startupTargetSeen })) return
      disconnectObserver()
      frame = window.requestAnimationFrame(() => {
        frame = 0
        if (cancelled) return
        if (blockingDialogOpen()) {
          if (startupTargetOpen()) startupTargetSeen = true
          observeDialogs()
          return
        }
        show('', true, false)
      })
    }
    function observeDialogs() {
      if (observer || cancelled) return
      observer = new MutationObserver(() => {
        if (!frame) frame = window.requestAnimationFrame(() => {
          frame = 0
          attemptAutoPrompt()
        })
      })
      observer.observe(document.body, { childList: true, subtree: true })
    }
    const timer = window.setTimeout(() => {
      refresh().then((state) => {
        if (cancelled || autoPromptChecked.current) return
        autoPromptChecked.current = true
        if (state.mode !== 'first-run'
          || state.onboardingVersion >= ONBOARDING_VERSION
          || !state.eligibleForFirstRun) return
        startupTargetSeen = startupTargetOpen()
        observeDialogs()
        attemptAutoPrompt()
      }).catch(() => undefined)
    }, 450)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      if (frame) window.cancelAnimationFrame(frame)
      disconnectObserver()
    }
  }, [refresh, show])

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ sceneId?: string }>).detail
      show(detail?.sceneId ?? '', false)
    }
    window.addEventListener(OPEN_WORKFLOW_LAUNCHER_EVENT, handleOpen)
    return () => window.removeEventListener(OPEN_WORKFLOW_LAUNCHER_EVENT, handleOpen)
  }, [show])

  const close = () => {
    if (operationPending.current) return
    setOpen(false)
    if (autoPrompt && !installed) void backend.dismiss('dismiss').catch(() => undefined)
    setAutoPrompt(false)
  }

  const install = async () => {
    if (!selected || installing || operationPending.current) return
    const customItems = parseWorkflowContent(selected, rawText)
    if (contentMode === 'custom' && selected.customContentRequired && !customItems.length) {
      setNotice(`请先填写${selected.inputLabel}`)
      return
    }
    installRequestId.current ||= requestId()
    // 同步锁覆盖 React busy 提交前的连点；失败保留 requestId，重试仍对应同一安装。
    operationPending.current = true
    setInstalling(true)
    setNotice('')
    try {
      const items = contentMode === 'sample' ? workflowSampleItems(selected) : customItems
      const result = await backend.install({
        workflowKey: selected.id,
        workflowVersion: selected.version,
        name: selected.name,
        groupName: groupName.trim() || selected.config.material.groupName,
        requestId: installRequestId.current,
        contentMode,
        items,
        config: {
          ...selected.config,
          random: { ...selected.config.random, countRequested: generationCount },
        },
        definition: {
          id: selected.id,
          version: selected.version,
          name: selected.name,
          purpose: selected.purpose,
          promise: selected.promise,
          nextAction: selected.nextAction,
        },
        setup: {
          contentMode,
          generationCount,
          structureLabel: selected.config.material.structureLabel,
          automationSuggestions: selected.config.automation,
        },
      })
      setInstalled(result)
      setLauncherState((current) => current ? {
        ...current,
        completedAt: result.instance.completedAt,
        onboardingVersion: ONBOARDING_VERSION,
        instances: [result.instance, ...current.instances.filter((entry) => entry.id !== result.instance.id)],
      } : current)
      trackProductEvent('workflow_installed', { correlationId: result.instance.id, featureKey: selected.id, outcome: 'completed' })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '工作流创建失败，请重试')
    } finally {
      operationPending.current = false
      setInstalling(false)
    }
  }

  const undo = async () => {
    if (!installed || installing || operationPending.current) return
    operationPending.current = true
    setInstalling(true)
    try {
      const result = await backend.undo(installed.instance.id, 'launcher_success_screen')
      setNotice(result.message)
      setInstalled(null)
      setSelected(null)
      installRequestId.current = ''
      await refresh()
      trackProductEvent('workflow_undo', { correlationId: installed.instance.id, featureKey: installed.instance.workflowKey, outcome: 'completed' })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '撤销失败，请稍后重试')
    } finally {
      operationPending.current = false
      setInstalling(false)
    }
  }

  const continueWith = (result: WorkflowInstallResult) => {
    const definition = workflowDefinition(result.instance.workflowKey)
    activateWorkflow({ instance: result.instance, action: definition?.nextAction ?? 'materials' })
    close()
  }

  return (
    <>
      {children}
      {open ? (
        <Suspense fallback={null}>
          <WorkflowLauncherStyles />
        <DialogPortal>
          <NativeDialog
            className="workflow-launcher-dialog"
            overlayClassName="workflow-launcher-overlay"
            label="开始工作流"
            eyebrow="开始"
            title={installed ? '一切就绪' : selected ? selected.name : '您想做什么？'}
            description={/* 长名称留在可滚动摘要中，避免固定标题挤掉操作。 */ installed
              ? '素材库已创建，场景设置已应用。'
              : selected?.promise ?? '选择一个真实场景，只设置眼前需要的内容。高级能力会保留在工作流里，随时可以继续调整。'}
            onClose={close}
            aria-busy={installing}
            data-dialog-busy={installing}
          >
            {installed ? (
              <WorkflowSuccess
                busy={installing}
                definition={selected ?? workflowDefinition(installed.instance.workflowKey)}
                result={installed}
                notice={notice}
                onContinue={() => continueWith(installed)}
                onUndo={() => void undo()}
              />
            ) : selected ? (
              <WorkflowSetup
                busy={installing}
                contentMode={contentMode}
                definition={selected}
                generationCount={generationCount}
                groupName={groupName}
                notice={notice}
                rawText={rawText}
                onBack={() => { setSelected(null); setNotice('') }}
                onContentModeChange={setContentMode}
                onGenerationCountChange={setGenerationCount}
                onGroupNameChange={setGroupName}
                onInstall={() => void install()}
                onRawTextChange={setRawText}
              />
            ) : (
              <WorkflowCatalog
                instances={launcherState?.instances ?? []}
                onChoose={choose}
                onResume={(instance) => continueWith({ instance, reused: true, message: '继续工作流' })}
              />
            )}
          </NativeDialog>
        </DialogPortal>
        </Suspense>
      ) : null}
    </>
  )
}

function WorkflowCatalog({ instances, onChoose, onResume }: {
  instances: NonNullable<WorkflowLauncherState['instances']>
  onChoose: (definition: WorkflowDefinition) => void
  onResume: (instance: WorkflowLauncherState['instances'][number]) => void
}) {
  return (
    <div className="workflow-catalog">
      {(Object.keys(WORKFLOW_PURPOSES) as WorkflowPurpose[]).map((purpose) => {
        const meta = WORKFLOW_PURPOSES[purpose]
        const definitions = WORKFLOW_DEFINITIONS.filter((definition) => definition.purpose === purpose)
        return (
          <section className="workflow-purpose" key={purpose}>
            <header><strong>{meta.label}</strong><span>{meta.description}</span></header>
            <div className="workflow-card-grid">
              {definitions.map((definition) => (
                <NativeButton className="workflow-card" type="button" key={definition.id} onClick={() => onChoose(definition)}>
                  <span className="workflow-card-icon">{ICONS[definition.id] ?? <Sparkles size={22} />}</span>
                  <span><strong>{definition.name}</strong><small>{definition.promise}</small></span>
                  <ArrowRight size={17} aria-hidden="true" />
                </NativeButton>
              ))}
            </div>
          </section>
        )
      })}
      {instances.some((instance) => instance.status === 'ready' && instance.groupId) ? (
        <section className="workflow-recents">
          <header><strong>继续上次工作流</strong><span>配置和素材库会从上次创建的位置恢复</span></header>
          <div>
            {instances.filter((instance) => instance.status === 'ready' && instance.groupId).slice(0, 4).map((instance) => (
              <NativeButton type="button" key={instance.id} onClick={() => onResume(instance)}>
                <RefreshCw size={15} /><span>{instance.name}</span><small>{instance.groupName}</small>
              </NativeButton>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function WorkflowSetup(props: {
  busy: boolean
  contentMode: WorkflowContentMode
  definition: WorkflowDefinition
  generationCount: number
  groupName: string
  notice: string
  rawText: string
  onBack: () => void
  onContentModeChange: (mode: WorkflowContentMode) => void
  onGenerationCountChange: (value: number) => void
  onGroupNameChange: (value: string) => void
  onInstall: () => void
  onRawTextChange: (value: string) => void
}) {
  const { definition } = props
  const customItems = parseWorkflowContent(definition, props.rawText)
  const needsContent = props.contentMode === 'custom' && definition.customContentRequired && !customItems.length
  return (
    <div className="workflow-setup">
      <div className="workflow-mode-picker" role="group" aria-label="内容来源">
        <NativeButton type="button" className={`workflow-mode-option${props.contentMode === 'custom' ? ' selected' : ''}`} onClick={() => props.onContentModeChange('custom')} disabled={props.busy}>
          <FileText size={18} /><span><strong>使用我的内容</strong><small>现在粘贴，或创建后导入</small></span>
        </NativeButton>
        <NativeButton type="button" className={`workflow-mode-option${props.contentMode === 'sample' ? ' selected' : ''}`} onClick={() => props.onContentModeChange('sample')} disabled={props.busy}>
          <Sparkles size={18} /><span><strong>用示例快速体验</strong><small>{definition.config.material.seedItems.length} 条内置示例</small></span>
        </NativeButton>
      </div>
      <label className="workflow-field">
        <span>素材库名称</span>
        <NativeTextField value={props.groupName} maxLength={120} onChange={(event) => props.onGroupNameChange(event.target.value)} disabled={props.busy} />
      </label>
      {props.contentMode === 'custom' ? (
        definition.inputFormat === 'images' ? (
          <div className="workflow-import-handoff"><Image size={22} /><span><strong>下一步添加图片</strong><small>先建立图片灵感墙，创建后直接打开素材导入。</small></span></div>
        ) : (
          <label className="workflow-field">
            <span>{definition.inputLabel}<small>{definition.customContentRequired ? '必填' : '可稍后导入'}</small></span>
            <NativeTextArea
              value={props.rawText}
              rows={8}
              placeholder={definition.inputPlaceholder}
              onChange={(event) => props.onRawTextChange(event.target.value)}
              disabled={props.busy}
            />
            {customItems.length ? <em>将创建 {customItems.length} 条素材</em> : null}
          </label>
        )
      ) : null}
      {definition.nextAction === 'generator' ? (
        <label className="workflow-field workflow-count-field">
          <span>每次生成</span>
          <NativeTextField
            type="number"
            min={1}
            max={10000}
            value={props.generationCount}
            onChange={(event) => props.onGenerationCountChange(Math.max(1, Math.min(10000, Number(event.target.value) || 1)))}
            disabled={props.busy}
          />
          <small>条</small>
        </label>
      ) : null}
      <details className="workflow-advanced-preview">
        <summary>查看已为您准备的高级能力</summary>
        <div>
          <span><Check size={15} />{definition.config.display.presetId ?? 'default'} 展示</span>
          <span><Check size={15} />场景化导入拆分规则</span>
          <span><Check size={15} />公平与历史避重设置</span>
          <span><Check size={15} />{definition.config.automation.length ? `${definition.config.automation.length} 条自动化建议（不会自动启用）` : '不改动现有自动化'}</span>
        </div>
      </details>
      {props.notice ? <p className="workflow-notice" role="alert">{props.notice}</p> : null}
      <footer className="workflow-setup-actions">
        <NativeButton type="button" onClick={props.onBack} disabled={props.busy}><ArrowLeft size={16} />返回</NativeButton>
        <NativeButton className="primary" type="button" onClick={props.onInstall} disabled={props.busy || needsContent || !props.groupName.trim()}>
          {props.busy ? <RefreshCw className="workflow-spin" size={16} /> : <Sparkles size={16} />}
          {props.busy ? '正在准备' : '开始使用'}
        </NativeButton>
      </footer>
    </div>
  )
}

function WorkflowSuccess({ busy, definition, result, notice, onContinue, onUndo }: {
  busy: boolean
  definition: WorkflowDefinition | null
  result: WorkflowInstallResult
  notice: string
  onContinue: () => void
  onUndo: () => void
}) {
  const primaryLabel = definition?.nextAction === 'import'
    ? definition.inputFormat === 'images' ? '添加图片' : '导入第一篇内容'
    : definition?.nextAction === 'memory' ? '开始复习' : '立即开始'
  return (
    <div className="workflow-success">
      <div className="workflow-success-mark"><Check size={30} /></div>
      <dl>
        <div><dt>素材库</dt><dd>{result.instance.groupName}</dd></div>
        <div><dt>内容</dt><dd>{result.instance.installedItemIds.length} 条素材</dd></div>
        <div><dt>自动化</dt><dd>仅保存建议，保持现有启用状态</dd></div>
      </dl>
      <p>以后可随时从命令面板搜索“开始工作流”，继续此流程或创建新的场景。</p>
      {notice ? <p className="workflow-notice" role="status">{notice}</p> : null}
      <footer>
        <NativeButton type="button" onClick={onUndo} disabled={busy}>撤销本次创建</NativeButton>
        <NativeButton className="primary" type="button" onClick={onContinue} disabled={busy}>{primaryLabel}<ArrowRight size={16} /></NativeButton>
      </footer>
    </div>
  )
}
