import { ArrowLeft, ChevronDown, Folder, Maximize2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState } from '../ui/native'
import { canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex, isMaterialGroupUsable, materialHierarchyNodeAvailable, materialHierarchySourceCandidates, materialHierarchySourceTarget } from '../../shared/materialHierarchy.mjs'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import { MAX_GENERATION_COUNT } from './appSupport'
import type { GenerationItemSelection, GenerationSourceScope } from './generationSource'
import type { GenerationProgressView } from './generationProgress'
import { GenerationHierarchyControls } from './GenerationHierarchyControls'
import { GenerationHierarchyItemPicker } from './GenerationHierarchyItemPicker'
import { GenerationBasicsPanel, GenerationOptionsPanel } from './randomPanels'
import { GeneratorSettingsPanel } from './GeneratorSettingsPanel'
import type { GeneratorInspectorProps, GeneratorWorkspaceOverviewProps } from './generatorInspector'
import type { GeneratorWorkspaceModule } from './useGeneratorWorkspaceModule'
import type { CurrentGenerationCommand } from './useCurrentGenerationCommand'
import { MaterialLibraryCardButton } from './MaterialLibraryCard'
import { AmbientSurface } from './AmbientSurface'
import { WorkspaceIcon } from './workspaceIdentity'
import { completeGenerationHierarchyDraw, createGenerationHierarchyStage, generationHierarchyRequest, generationHierarchyReadiness, generationHierarchyOccurrences, generationHierarchyNodeTrace, type GenerationHierarchyOptions, type GenerationHierarchyStage } from './generationHierarchyStage'
import { createMaterialHierarchyPathValidator } from './materialHierarchy'
import type { MaterialHierarchyTrace, MaterialNodeDrawRequest, MaterialNodeDrawResult, MaterialHierarchyNode } from './materialHierarchyTypes'
import '../styles/apple-material-library-view.css'

export type GenerationHierarchyWorkspaceProps = {
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  busy: boolean
  statusOk: boolean
  pageSize: number
  selectedSource: MaterialNodeDrawRequest['source'] | null
  onSourceChange: (source: MaterialNodeDrawRequest['source'] | null) => unknown
  onPrepareContentScope?: (scope: Extract<GenerationSourceScope, { kind: 'group' }>) => Promise<boolean>
  initialCategoryId?: number | null
  onOpenMaterials?: (groupId?: number) => unknown
  onDrawNodes: (request: MaterialNodeDrawRequest) => Promise<MaterialNodeDrawResult>
  onGenerateGroup: (groupId: number, itemIds?: number[], trace?: MaterialHierarchyTrace, options?: { fullscreen?: boolean; contentScope?: 'self' | 'subtree' }) => Promise<boolean>
}

type NodeSource = MaterialNodeDrawRequest['source']
type Source = NodeSource | { kind: 'group'; groupId: number; contentScope?: 'self' | 'subtree' }
const EMPTY_NODES: MaterialHierarchyNode[] = []
const stageCopy = {
  category: { target: '大类', hint: '点击抽中的大类，继续随机生成大素材库。' },
  library: { target: '顶层素材库', hint: '点击抽中的素材库，继续生成下一层。' },
  module: { target: '子素材库', hint: '只抽取当前层的直属子库；进入后可继续逐层抽取或生成素材。' },
  content: { target: '素材内容', hint: '可指定参与生成的素材，也可从当前库的全部可用素材中抽取。' },
} as const
const sourceTarget = (source: Source) => source.kind === 'group' ? 'content' : materialHierarchySourceTarget(source)
const resultHeadingStyle: CSSProperties = { display: 'grid', flex: '1 1 12rem', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'baseline', gap: 'var(--apple-space-1) var(--apple-space-3)' }
const resultPathStyle: CSSProperties = { gridColumn: '1 / -1', maxWidth: '100%' }
const resultGridStyle: CSSProperties = { gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, clamp(9rem, 18%, 16.25rem)), 1fr))' }
// 行内长列表独立滚动，数量、全屏入口和续显操作保持在列表外。
const inlineResultGridStyle: CSSProperties = { ...resultGridStyle, maxHeight: '62dvh' }
const resultCardStyle: CSSProperties = { minHeight: 'var(--apple-touch-height)', padding: 0 }
const resultCardButtonStyle: CSSProperties = { padding: 'var(--apple-space-3)' }
const resultCardHeaderStyle: CSSProperties = { gridColumn: '1 / -1', display: 'flex', gap: 'var(--apple-space-3)', color: 'var(--apple-text-secondary)', fontVariantNumeric: 'tabular-nums' }
type Frame = { key: string; source: Source; trace?: MaterialHierarchyTrace; stage: GenerationHierarchyStage; selection: GenerationItemSelection; fullscreen: boolean; generated: boolean; attempted?: boolean; beforeResult?: object | null; visibleCount: number }
type DialogPosition = { bodyTop: number; resultsTop: number; trigger: string }
type Props = GenerationHierarchyWorkspaceProps & {
  generatorWorkspace: GeneratorWorkspaceModule
  source: NodeSource
  overview: GeneratorWorkspaceOverviewProps
  contentResult: (onRegenerate: () => void) => ReactNode
  contentVersion: object | null
  contentInspector?: GeneratorInspectorProps
  active: boolean
  onGenerationCommandChange?: (command: CurrentGenerationCommand | null) => void
  visual: ComponentProps<typeof AmbientSurface>['visual']
  progress?: GenerationProgressView | null
}

/** 各层只保存来源和本轮结果；节点与素材继续使用各自已有的抽样执行器。 */
export function GenerationHierarchyWorkspace({ groups, categories, busy, statusOk, pageSize, source, overview, contentResult, contentVersion, contentInspector, active, onGenerationCommandChange, visual, progress, onOpenMaterials, onPrepareContentScope, onDrawNodes, onGenerateGroup, generatorWorkspace }: Props) {
  const { GeneratorInspector, GeneratorSourcePicker } = generatorWorkspace
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories), [categories])
  const tree = useMemo(() => createMaterialGroupIndex(groups), [groups])
  const byId = tree.byId
  const pathAvailable = useMemo(() => createMaterialHierarchyPathValidator(groups, categories), [groups, categories])
  function makeFrame(nextSource: Source, trace?: MaterialHierarchyTrace): Frame {
    const stage = createGenerationHierarchyStage()
    // 所有来源沿用当前生成设置，候选范围只限制抽取对象，不覆盖数量和重复策略。
    stage.options = { ...stage.options, count: String(overview.basics.generationCount), allowRepeat: overview.options.allowRepeat }
    return { key: JSON.stringify(nextSource), source: nextSource, trace, stage, selection: { mode: 'all' }, fullscreen: false, generated: false, visibleCount: pageSize }
  }
  const [root, setRoot] = useState(() => makeFrame(source, source.kind === 'library' && byId.has(source.groupId) ? generationHierarchyNodeTrace({ kind: 'selection', target: byId.get(source.groupId)?.parentGroupId == null ? 'library' : 'module', groupIds: [source.groupId] }, byId.get(source.groupId)!, undefined, byId) : undefined))
  const [frames, setFrames] = useState<Frame[]>([])
  const [savedFrames, setSavedFrames] = useState<Record<string, Frame>>({})
  const [pending, setPending] = useState(false)
  const pendingRef = useRef(false)
  const [error, setError] = useState('')
  const [cancelled, setCancelled] = useState(false)
  const [retry, setRetry] = useState<(() => Promise<void>) | null>(null)
  const [itemPicker, setItemPicker] = useState(false)
  const [rulesOpen, setRulesOpen] = useState(false)
  const current = frames.at(-1) ?? root
  const rootSource = root.source
  const currentSource = current.source
  // 同一来源在设置、就绪判断和结果卡片间复用候选，失效选择保留明确的错误信息。
  const sourcePools = useMemo(() => {
    const pools = new Map<Source, { nodes: MaterialHierarchyNode[]; issue: string | null }>()
    for (const frameSource of [rootSource, currentSource]) {
      if (frameSource.kind === 'group' || pools.has(frameSource)) continue
      try {
        pools.set(frameSource, { nodes: materialHierarchySourceCandidates(groups, categories, frameSource), issue: null })
      } catch (reason) {
        pools.set(frameSource, { nodes: EMPTY_NODES, issue: reason instanceof Error ? reason.message : '生成来源已失效，请重新选择' })
      }
    }
    return pools
  }, [groups, categories, rootSource, currentSource])
  const dialogOpen = active && (frames.length > 0 || current.fullscreen)
  const hasDialogParent = current.fullscreen ? frames.length > 0 : frames.length > 1 || root.fullscreen
  const dialogViewKey = `${current.key}:${current.fullscreen}`
  const dialogPage = useRef<HTMLDivElement>(null)
  const dialogPositions = useRef(new Map<string, DialogPosition>())
  const disabled = busy || pending || !statusOk
  const rootNodes = root.stage.draw?.stage.result?.nodes ?? EMPTY_NODES
  const currentNodes = current.stage.draw?.stage.result?.nodes ?? EMPTY_NODES
  const resultOccurrences = useMemo(() => {
    const root = generationHierarchyOccurrences(rootNodes)
    return { root, current: currentNodes === rootNodes ? root : generationHierarchyOccurrences(currentNodes) }
  }, [rootNodes, currentNodes])

  useLayoutEffect(() => {
    const page = dialogPage.current
    if (!dialogOpen || !page) return
    const position = dialogPositions.current.get(dialogViewKey)
    dialogPositions.current.delete(dialogViewKey)
    if (page.parentElement) page.parentElement.scrollTop = position?.bodyTop ?? 0
    const resultsGrid = page.querySelector<HTMLElement>('.generation-hierarchy-grid')
    if (resultsGrid) resultsGrid.scrollTop = position?.resultsTop ?? 0
    const opener = position && page.querySelector<HTMLButtonElement>(`[data-generation-trigger="${position.trigger}"]`)
    const focusTarget = opener && !opener.disabled ? opener : page.querySelector<HTMLElement>('[data-workspace-page-title]') ?? page
    focusTarget.focus({ preventScroll: true })
  }, [dialogOpen, dialogViewKey])

  function rememberDialogPosition(frame: Frame, trigger: string) {
    const page = dialogPage.current
    if (!page || frame.key !== current.key) return
    // 记录本轮结果的位置，重复抽中的同一素材库也能准确回到点击的那张卡片。
    dialogPositions.current.set(dialogViewKey, {
      bodyTop: page.parentElement?.scrollTop ?? 0,
      resultsTop: page.querySelector('.generation-hierarchy-grid')?.scrollTop ?? 0,
      trigger,
    })
  }

  function update(frame: Frame, change: (value: Frame) => Frame) {
    if (frame.key === root.key) setRoot(change)
    else setFrames((previous) => previous.map((value) => value.key === frame.key ? change(value) : value))
  }
  function clearError() { setError(''); setCancelled(false); setRetry(null) }
  function candidates(frame: Frame) {
    return sourcePools.get(frame.source)?.nodes ?? EMPTY_NODES
  }
  function usable(frame: Frame) {
    const source = frame.source
    if (source.kind !== 'group' && sourcePools.get(source)?.issue) return false
    if (source.kind !== 'group' && source.kind !== 'library') return true
    const group = byId.get(source.groupId)
    return isMaterialGroupUsable(group, byId)
      && pathAvailable(frame.trace, source.groupId)
      && (frame.source.kind === 'library' ? canContainMaterialGroups(group) : source.kind === 'group' && source.contentScope === 'subtree' || canStoreMaterialItems(group))
      && (!frame.trace || (group?.categoryId ?? null) === frame.trace.categoryId)
      && (frame.trace?.version === 2 || frame.source.kind !== 'group' || frame.trace?.moduleId == null || group?.parentGroupId === frame.trace.libraryId)
  }
  function path(frame: Frame) {
    if (frame.source.kind === 'category') return `${categoryIndex.path(frame.source.categoryId)} › 素材库`
    if (frame.source.kind === 'categories') return frame.source.categoryIds.length === 1 ? `${categoryIndex.path(frame.source.categoryIds[0])} › 大类` : `大类范围 · 已选 ${frame.source.categoryIds.length} 个`
    if (frame.source.kind === 'selection') return `${frame.source.target === 'library' ? '素材库' : '模块素材库'}组合 · ${frame.source.groupIds.length} 个`
    const group = byId.get(frame.source.groupId)
    return [categoryIndex.path(group?.categoryId), ...(group ? tree.pathIds(group.id).map((id) => byId.get(id)?.name) : ['来源已失效'])].filter(Boolean).join(' › ')
      + (frame.source.kind === 'group' ? frame.source.contentScope === 'subtree' ? ' · 本库及全部子库' : ' · 本库素材' : '')
  }
  function disabledReason(frame: Frame) {
    if (busy || pending) return '正在生成，请稍候'
    if (!statusOk) return '服务暂不可用'
    const sourceIssue = sourcePools.get(frame.source)?.issue
    if (sourceIssue) return sourceIssue
    if (!usable(frame)) return '来源或路径已失效，请返回上一层重新选择'
    if (frame.source.kind !== 'group') return generationHierarchyReadiness(materialHierarchySourceTarget(frame.source), frame.stage.options, candidates(frame)).message
    const enabledCount = contentCount(frame)
    if (!enabledCount) return '请先在当前素材库添加或启用素材'
    const count = overview.basics.generationCount
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_GENERATION_COUNT) return `生成数量必须为 1 至 ${MAX_GENERATION_COUNT} 的整数`
    const available = frame.selection.mode === 'selected' ? frame.selection.itemIds.length : enabledCount
    if (!available) return '请至少选择一条参与生成的素材'
    return !overview.options.allowRepeat && count > available ? `不重复模式最多生成 ${available} 条素材` : null
  }
  function contentScope(frame: Frame): Extract<GenerationSourceScope, { kind: 'group' }> | null {
    return frame.source.kind === 'group' ? { kind: 'group', version: 2, contentScope: frame.source.contentScope ?? 'self', groupId: frame.source.groupId, categoryId: byId.get(frame.source.groupId)?.categoryId ?? null, itemSelection: frame.selection, ...(frame.trace ? { selectionPath: frame.trace } : {}) } : null
  }
  function contentCount(frame: Frame) {
    if (frame.source.kind !== 'group') return 0
    const group = byId.get(frame.source.groupId)
    return (frame.source.contentScope === 'subtree' ? group?.aggregateEnabledCount : group?.enabledCount) ?? 0
  }
  function openContent(frame: Frame, contentScope: 'self' | 'subtree') {
    if (disabled || frame.source.kind !== 'library') return
    const fresh = makeFrame({ kind: 'group', groupId: frame.source.groupId, contentScope }, frame.trace)
    // 内容结果由执行器共享；再次进入时沿用配置和当前路径，等待显式生成。
    setFrames((previous) => [...previous, { ...(savedFrames[fresh.key] ?? fresh), trace: frame.trace, fullscreen: false, generated: false, attempted: false }])
    clearError()
  }
  function closeFrame() {
    if (busy || pending) return
    clearError()
    if (current.fullscreen) { update(current, (value) => ({ ...value, fullscreen: false })); return }
    setSavedFrames((previous) => ({ ...previous, [current.key]: current }))
    setFrames((previous) => previous.slice(0, -1))
  }
  function next(frame: Frame, group: MaterialHierarchyNode) {
    if (busy || pending || frame.source.kind === 'group') return
    if ('nodeKind' in group && group.nodeKind === 'category') {
      const fresh = makeFrame({ kind: 'category', categoryId: group.id, includeDescendants: true, contentMode: 'all' })
      const saved = savedFrames[fresh.key]
      setFrames((previous) => [...previous, { ...(saved ?? fresh), fullscreen: false }])
      clearError()
      return
    }
    const trace = generationHierarchyNodeTrace(frame.source, group as MaterialGroup, frame.stage.draw?.stage, byId, frame.stage.draw?.libraryTrace ?? frame.trace)
    const nextSource: Source = canContainMaterialGroups(group as MaterialGroup) ? { kind: 'library', groupId: group.id } : { kind: 'group', groupId: group.id }
    const fresh = makeFrame(nextSource, trace)
    const saved = savedFrames[fresh.key]
    // 父层结果和配置保留；内容层每次进入等待显式生成，避免展示其他库的旧内容。
    setFrames((previous) => [...previous, { ...(saved ?? fresh), trace, fullscreen: false, generated: false, attempted: false }])
    clearError()
  }
  async function generate(frame: Frame) {
    // 快捷键也走这里，避免最终退场时新生成锁住弹窗。
    if (pendingRef.current || busy || pending || dialogPage.current?.closest('.native-dialog-overlay.closing')) return
    clearError()
    const issue = disabledReason(frame)
    if (issue) { setError(issue); return }
    pendingRef.current = true
    setPending(true)
    try {
      if (frame.source.kind === 'group') {
        if (frame.selection.mode === 'selected' && !frame.selection.itemIds.length) throw new Error('请至少选择一条参与生成的素材')
        update(frame, (value) => ({ ...value, attempted: true, beforeResult: contentVersion }))
        const succeeded = await onGenerateGroup(frame.source.groupId, frame.selection.mode === 'selected' ? frame.selection.itemIds : undefined, frame.trace, { fullscreen: false, contentScope: frame.source.contentScope ?? 'self' })
        if (succeeded) update(frame, (value) => ({ ...value, generated: true }))
        else setCancelled(true)
      } else {
        const request = generationHierarchyRequest(frame.source, materialHierarchySourceTarget(frame.source), frame.stage.options, candidates(frame))
        const response = await onDrawNodes(request)
        update(frame, (value) => ({ ...value, visibleCount: pageSize, stage: { ...value.stage, draw: completeGenerationHierarchyDraw(request, response, frame.trace) } }))
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '生成失败，请重试')
      setRetry(() => () => generate(frame))
    } finally { pendingRef.current = false; setPending(false) }
  }
  async function openRules(frame: Frame) {
    const scope = contentScope(frame)
    if (!scope || !onPrepareContentScope || pendingRef.current || disabled || !usable(frame)) return
    clearError()
    pendingRef.current = true
    setPending(true)
    try {
      // 规则在当前弹层内打开；先提交叶子范围，避免编辑上一库的规则或打开被遮住的检查器。
      if (!await onPrepareContentScope(scope)) throw new Error('生成范围未保存，请重试')
      setRulesOpen(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '打开生成规则失败，请重试')
      setRetry(() => () => openRules(frame))
    } finally { pendingRef.current = false; setPending(false) }
  }
  function notice() {
    return <>{cancelled ? <p role="status">已取消生成，当前范围与上级结果已保留。</p> : null}{error ? <div role="alert"><p>{error}</p>{retry ? <NativeButton disabled={disabled} onClick={retry}>重试本次操作</NativeButton> : null}</div> : null}</>
  }
  function settings(frame: Frame) {
    const nodes = candidates(frame)
    const nodeMode = frame.source.kind !== 'group'
    const categoryLevel = sourceTarget(frame.source) === 'library'
    const group = frame.source.kind === 'group' || frame.source.kind === 'library' ? byId.get(frame.source.groupId) : undefined
    const empty = nodeMode
      ? !nodes.some((node) => materialHierarchyNodeAvailable(node, sourceTarget(frame.source) === 'category' ? 'category' : categoryLevel ? 'library' : 'module'))
      : !contentCount(frame)
    const valid = usable(frame)
    const issue = disabledReason(frame)
    const showRules = !nodeMode && !empty && valid && statusOk && contentInspector && onPrepareContentScope
    const changeOptions = (options: GenerationHierarchyOptions) => { update(frame, (value) => ({ ...value, stage: { ...value.stage, options } })); clearError() }
    return <GeneratorSettingsPanel busy={busy || pending} disabled={issue !== null} validationHint={busy || pending ? null : issue} onGenerate={() => generate(frame)} onOpenRules={showRules ? () => { void openRules(frame) } : undefined} inlineRulesOnMobile hint={stageCopy[sourceTarget(frame.source)].hint} source={<>
      <span className="generator-home-field-label">生成范围</span>
      {frame.key === root.key ? <GeneratorSourcePicker {...overview} disabled={disabled} onChange={overview.onScopeChange} /> : <strong aria-label="当前生成路径" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{path(frame)}</strong>}
      <small>本次生成：{stageCopy[sourceTarget(frame.source)].target}</small>
      {frame.source.kind === 'library' ? <div className="button-row">
        {canStoreMaterialItems(group) ? <NativeButton disabled={disabled || !valid} onClick={() => openContent(frame, 'self')}>本库素材 · {group?.enabledCount ?? 0} 条</NativeButton> : null}
        <NativeButton disabled={disabled || !valid} onClick={() => openContent(frame, 'subtree')}>本库及全部子库 · {group?.aggregateEnabledCount ?? 0} 条</NativeButton>
      </div> : null}
      {!nodeMode ? <NativeButton disabled={disabled || !valid || empty} aria-label={`选择 ${group?.name} 的参与素材`} onClick={() => setItemPicker(true)}>{frame.selection.mode === 'selected' ? `仅指定 ${frame.selection.itemIds.length} 条素材` : '素材范围：全部可用素材'}</NativeButton> : null}
    </>} controls={<>
      <GenerationBasicsPanel {...overview.basics} showOutputFormat={!nodeMode} {...(nodeMode ? { generationCount: Number(frame.stage.options.count), onGenerationCountChange: (value: number) => changeOptions({ ...frame.stage.options, count: String(value) }) } : {})} />
      <GenerationOptionsPanel {...overview.options} {...(nodeMode ? { allowRepeat: frame.stage.options.allowRepeat, onAllowRepeatChange: (value: boolean) => changeOptions({ ...frame.stage.options, allowRepeat: value }) } : {})} />
      {nodeMode ? <GenerationHierarchyControls noun={sourceTarget(frame.source) === 'category' ? '大类' : categoryLevel ? '素材库' : '模块素材库'} candidates={nodes} options={frame.stage.options} onChange={changeOptions} disabled={disabled || !valid} pageSize={pageSize} /> : null}
    </>}>
      {frame.key === current.key ? notice() : null}
      {(!valid || empty) && onOpenMaterials ? <NativeButton disabled={busy || pending} onClick={() => onOpenMaterials(valid && (frame.source.kind === 'library' || frame.source.kind === 'group') ? frame.source.groupId : undefined)}>前往素材库</NativeButton> : null}
    </GeneratorSettingsPanel>
  }
  function results(frame: Frame, fullscreen = false) {
    const draw = frame.stage.draw
    const nodes = draw?.stage.result?.nodes ?? EMPTY_NODES
    const occurrences = frame.key === root.key ? resultOccurrences.root : resultOccurrences.current
    const categoryLevel = sourceTarget(frame.source) === 'library'
    const availableIds = new Set(candidates(frame)
      .filter((group) => materialHierarchyNodeAvailable(group, sourceTarget(frame.source) === 'category' ? 'category' : categoryLevel ? 'library' : 'module'))
      .map((group) => group.id))
    const emptyPool = availableIds.size === 0
    const sourceUsable = usable(frame)
    const framePath = path(frame)
    const shownCount = Math.min(nodes.length, frame.visibleCount)
    return <AmbientSurface className={`result-ambient-panel${fullscreen ? '' : ' generator-home-results'}`} data-testid="generation-node-results" visual={visual} intensity={nodes.length ? 'focus' : 'quiet'}>
      <div className="result-header"><div style={fullscreen ? resultHeadingStyle : undefined}><span className="eyebrow">生成结果</span>{nodes.length ? <strong role="status">{nodes.length} 个</strong> : null}{frame.key === root.key || fullscreen ? <span className="result-source" style={resultPathStyle} title={framePath}>{framePath}</span> : null}</div>
        {!fullscreen && nodes.length ? <NativeButton className="native-icon-action" aria-label="展开生成结果" title="全屏查看" data-generation-trigger="expand" onClick={() => { rememberDialogPosition(frame, 'expand'); update(frame, (value) => ({ ...value, fullscreen: true })) }} disabled={busy || pending}><Maximize2 size={18} /></NativeButton> : null}
      </div>
      {draw?.request.seed ? <small style={{ color: 'var(--apple-text-secondary)' }}>本轮已使用固定种子</small> : null}
      {nodes.length ? <div className="generation-hierarchy-grid material-library-grid" style={fullscreen ? resultGridStyle : inlineResultGridStyle} role="group" aria-label={sourceTarget(frame.source) === 'category' ? '大类结果卡片' : categoryLevel ? '素材库结果卡片' : '模块素材库结果卡片'}>
        {nodes.slice(0, frame.visibleCount).map((result, index) => {
          const isCategory = 'nodeKind' in result && result.nodeKind === 'category'
          const group = isCategory ? result : byId.get(result.id) ?? result
          const valid = sourceUsable && availableIds.has(group.id)
          const occurrence = occurrences[index]
          const cardHeader = overview.options.includeIndex || occurrence.total > 1 ? <small style={resultCardHeaderStyle}>{overview.options.includeIndex ? <span>{occurrence.order}</span> : null}{occurrence.total > 1 ? <span>{occurrence.occurrence}/{occurrence.total}</span> : null}</small> : null
          return <article className="material-library-card generation-hierarchy-card" style={resultCardStyle} data-generation-category-id={isCategory ? group.id : undefined} data-generation-library-id={!isCategory && categoryLevel ? group.id : undefined} data-generation-module-id={!isCategory && sourceTarget(frame.source) === 'module' ? group.id : undefined} key={`${group.id}:${index}`}>
            {isCategory ? <NativeButton className="material-library-card-main" style={resultCardButtonStyle} disabled={busy || pending || !valid} aria-label={`打开 ${group.name} 的生成设置${occurrence.total > 1 ? `（结果 ${index + 1}）` : ''}`} data-generation-trigger={`result-${index}`} onClick={() => { rememberDialogPosition(frame, `result-${index}`); next(frame, group) }}>{cardHeader}<Folder size={24} /><span className="material-library-card-copy"><strong>{group.name}</strong><small>大类 · 点击抽取大素材库</small></span></NativeButton> : <MaterialLibraryCardButton group={group as MaterialGroup} style={resultCardButtonStyle} disabled={busy || pending || !valid} aria-label={`打开 ${group.name} 的生成设置${occurrence.total > 1 ? `（结果 ${index + 1}）` : ''}`} data-generation-trigger={`result-${index}`} onClick={() => { rememberDialogPosition(frame, `result-${index}`); next(frame, group) }} header={cardHeader} />}
            {!valid ? <small style={{ padding: '0 var(--apple-space-3) var(--apple-space-3)' }}>来源或路径已失效，请重新生成</small> : null}
          </article>
        })}
      </div> : <NativeEmptyState className="generator-home-empty" icon={<WorkspaceIcon module="generator" size="entry" />} title={emptyPool ? '当前没有可用素材库' : draw ? '本层没有生成结果' : '准备好，开始生成'} description={emptyPool ? categoryLevel ? '请选择其他分类，或前往素材库创建顶层素材库。' : '可前往素材库创建模块或添加素材。' : `设置数量后，点击「开始生成」抽取${stageCopy[sourceTarget(frame.source)].target}。`} />}
      {nodes.length > shownCount ? <div className="button-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <small role="status">已显示 {shownCount} / {nodes.length} 个</small>
        <NativeButton trailingIcon={<ChevronDown size={16} aria-hidden="true" />} disabled={disabled} onClick={() => update(frame, (value) => ({ ...value, visibleCount: value.visibleCount + pageSize }))}>继续显示结果卡片</NativeButton>
      </div> : null}
    </AmbientSurface>
  }
  function heading(frame: Frame) {
    return <header className="module-page-header generator-home-heading" data-workspace-page-title tabIndex={-1}><div style={{ minWidth: 0, overflowWrap: 'anywhere' }}><span className="eyebrow">生成工作台 · {stageCopy[sourceTarget(frame.source)].target}</span><h1>随机生成</h1><small>{path(frame)}</small></div></header>
  }
  function stageResult(frame: Frame) {
    if (frame.source.kind !== 'group') return results(frame)
    const hasContent = contentCount(frame) > 0
    // 停止历史保存不会撤销已构建的结果；仅抽样前取消时保留本层空态。
    const hasResult = frame.generated || frame.attempted && contentVersion !== frame.beforeResult
    return hasResult ? contentResult(() => { void generate(frame) }) : <AmbientSurface className="result-ambient-panel generator-home-results" visual={visual}><div className="result-header"><div><span className="eyebrow">生成结果</span></div></div><NativeEmptyState className="generator-home-empty" icon={<WorkspaceIcon module="generator" size="entry" />} title={hasContent ? '准备好，开始生成' : '当前素材库没有可用素材'} description={hasContent ? '设置数量与素材范围后，点击「开始生成」查看内容。' : '添加或启用素材后即可生成内容。'} /></AmbientSurface>
  }
  const pickerScope = contentScope(current)
  const dialogTitle = current.fullscreen ? sourceTarget(current.source) === 'category' ? '大类抽取结果' : sourceTarget(current.source) === 'library' ? '素材库抽取结果' : '模块素材库抽取结果' : '素材库生成'
  // 更新闭包与卸载注销分开，避免普通渲染期间短暂回退到旧内容生成入口。
  useEffect(() => {
    if (active) onGenerationCommandChange?.({ run: () => generate(current), disabledReason: disabledReason(current), summary: path(current), target: sourceTarget(current.source) })
  })
  useEffect(() => () => { onGenerationCommandChange?.(null); setRulesOpen(false) }, [onGenerationCommandChange])

  return <section className="generation-hierarchy-workspace generator-workspace-page generator-home-page" style={{ gridColumn: '1 / -1', padding: 0 }} aria-label="分类逐层生成">
    {heading(root)}{settings(root)}{results(root)}
    {/* Portal 挂在 body，切到素材库时单独卸载弹层，帧状态仍保留在生成工作台。 */}
    {dialogOpen ? <DialogPortal><NativeDialog className={`material-library-layer result-fullscreen-panel${current.fullscreen ? '' : ' generation-stage-dialog'}`} overlayClassName="material-library-layer generation-hierarchy-layer" label={dialogTitle} title={dialogTitle} description={current.fullscreen ? stageCopy[sourceTarget(current.source)].hint : path(current)} onClose={closeFrame} closeBehavior={hasDialogParent ? 'navigate' : 'dismiss'} data-dialog-busy={busy || pending} footer={(requestClose) => <>
      <NativeButton disabled={busy || pending} onClick={requestClose}><ArrowLeft size={16} />{current.fullscreen ? '返回当前生成设置' : '返回上一级'}</NativeButton>
      {current.fullscreen ? <NativeButton variant="primary" disabled={disabledReason(current) !== null} onClick={() => generate(current)}>{sourceTarget(current.source) === 'category' ? '重新抽取大类' : sourceTarget(current.source) === 'library' ? '重新抽取素材库' : '重新抽取模块'}</NativeButton> : null}
      {progress ? <><span role="status">{progress.label} · {progress.current}/{progress.total}</span><NativeButton disabled={progress.cancelDisabled} onClick={progress.onCancel}>取消生成</NativeButton></> : pending || busy ? <span role="status">正在生成，请稍候…</span> : null}
    </>}>
      <div key={dialogViewKey} ref={dialogPage} className={`generation-hierarchy-view ${current.fullscreen ? 'generation-hierarchy-fullscreen' : 'generation-stage-shell'}`} tabIndex={-1}>
      {current.fullscreen ? <>{notice()}{results(current, true)}</> : <div className="generator-workspace-page generator-home-page generation-stage-page">
        {settings(current)}
        {/* eslint-disable-next-line react-hooks/refs -- 内容渲染器仅将生成回调绑定到事件，不在渲染时执行它。 */}
        {stageResult(current)}
      </div>}
      </div>
    </NativeDialog></DialogPortal> : null}
    {active && itemPicker && pickerScope ? <GenerationHierarchyItemPicker key={current.key} scope={pickerScope} groups={groups} categories={categories} onApply={(selection) => { update(current, (value) => ({ ...value, selection: selection.itemSelection ?? { mode: 'all' } })); clearError(); return true }} onClose={() => setItemPicker(false)} /> : null}
    {active && rulesOpen && contentInspector ? <DialogPortal><NativeDialog className="material-library-layer result-fullscreen-panel" overlayClassName="material-library-layer" label="当前素材库生成规则" title="当前素材库生成规则" onClose={() => setRulesOpen(false)} data-dialog-busy={busy || pending} footer={<NativeButton disabled={busy || pending} onClick={() => setRulesOpen(false)}>返回生成设置</NativeButton>}><GeneratorInspector {...contentInspector} nodeGeneration={undefined} /></NativeDialog></DialogPortal> : null}
  </section>
}