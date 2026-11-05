import { ArrowLeft, Maximize2 } from 'lucide-react'
import { useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState } from '../ui/native'
import { isMaterialGroupUsable } from '../../shared/materialHierarchy.mjs'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import type { GenerationItemSelection, GenerationSourceScope } from './generationSource'
import type { GenerationProgressView } from './generationProgress'
import { mergeGenerationSelectionPath } from './generationSelectionPath'
import { GenerationHierarchyControls } from './GenerationHierarchyControls'
import { GenerationHierarchyItemPicker } from './GenerationHierarchyItemPicker'
import { GenerationBasicsPanel, GenerationOptionsPanel } from './randomPanels'
import { GeneratorSettingsPanel } from './GeneratorSettingsPanel'
import { GeneratorSourcePicker, type GeneratorWorkspaceOverviewProps } from './generatorInspector'
import { MaterialLibraryCardButton } from './MaterialLibraryCard'
import { AmbientSurface } from './AmbientSurface'
import { WorkspaceIcon } from './workspaceIdentity'
import { completeGenerationHierarchyDraw, createGenerationHierarchyStage, generationHierarchyRequest, generationHierarchyReadiness, generationHierarchyOccurrences, type GenerationHierarchyOptions, type GenerationHierarchyStage } from './generationHierarchyStage'
import { materialHierarchyAvailable, materialHierarchyLibraries, materialHierarchyModules, materialHierarchyTrace } from './materialHierarchy'
import type { MaterialHierarchyTrace, MaterialNodeDrawRequest, MaterialNodeDrawResult } from './materialHierarchyTypes'
import '../styles/apple-material-library-view.css'

export type GenerationHierarchyWorkspaceProps = {
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  busy: boolean
  statusOk: boolean
  pageSize: number
  initialCategoryId?: number | null
  onOpenMaterials?: (groupId?: number) => unknown
  onDrawNodes: (request: MaterialNodeDrawRequest) => Promise<MaterialNodeDrawResult>
  onGenerateGroup: (groupId: number, itemIds?: number[], trace?: MaterialHierarchyTrace, options?: { fullscreen?: boolean }) => Promise<boolean>
}

type NodeSource = MaterialNodeDrawRequest['source']
type Source = NodeSource | { kind: 'group'; groupId: number }
const EMPTY_NODES: MaterialGroup[] = []
type Frame = { key: string; source: Source; trace?: MaterialHierarchyTrace; stage: GenerationHierarchyStage; selection: GenerationItemSelection; fullscreen: boolean; generated: boolean; attempted?: boolean; beforeResult?: object | null; visibleCount: number }
type Props = GenerationHierarchyWorkspaceProps & {
  source: NodeSource
  overview: GeneratorWorkspaceOverviewProps
  contentResult: (onRegenerate: () => void) => ReactNode
  contentVersion: object | null
  visual: ComponentProps<typeof AmbientSurface>['visual']
  progress?: GenerationProgressView | null
}

/** 各层只保存来源和本轮结果；节点与素材继续使用各自已有的抽样执行器。 */
export function GenerationHierarchyWorkspace({ groups, categories, busy, statusOk, pageSize, source, overview, contentResult, contentVersion, visual, progress, onOpenMaterials, onDrawNodes, onGenerateGroup }: Props) {
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories), [categories])
  const byId = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])
  function makeFrame(nextSource: Source, trace?: MaterialHierarchyTrace): Frame {
    const stage = createGenerationHierarchyStage()
    stage.options = { ...stage.options, count: String(overview.basics.generationCount), allowRepeat: overview.options.allowRepeat }
    return { key: JSON.stringify(nextSource), source: nextSource, trace, stage, selection: { mode: 'all' }, fullscreen: false, generated: false, visibleCount: pageSize }
  }
  const [root, setRoot] = useState(() => makeFrame(source, source.kind === 'library' ? materialHierarchyTrace(byId.get(source.groupId)?.categoryId ?? null, source.groupId) : undefined))
  const [frames, setFrames] = useState<Frame[]>([])
  const [savedFrames, setSavedFrames] = useState<Record<string, Frame>>({})
  const [pending, setPending] = useState(false)
  const pendingRef = useRef(false)
  const [error, setError] = useState('')
  const [cancelled, setCancelled] = useState(false)
  const [retry, setRetry] = useState<(() => Promise<void>) | null>(null)
  const [itemPicker, setItemPicker] = useState(false)
  const current = frames.at(-1) ?? root
  const disabled = busy || pending || !statusOk
  const rootNodes = root.stage.draw?.stage.result?.nodes ?? EMPTY_NODES
  const currentNodes = current.stage.draw?.stage.result?.nodes ?? EMPTY_NODES
  const resultOccurrences = useMemo(() => {
    const root = generationHierarchyOccurrences(rootNodes)
    return { root, current: currentNodes === rootNodes ? root : generationHierarchyOccurrences(currentNodes) }
  }, [rootNodes, currentNodes])

  function update(frame: Frame, change: (value: Frame) => Frame) {
    if (frame.key === root.key) setRoot(change)
    else setFrames((previous) => previous.map((value) => value.key === frame.key ? change(value) : value))
  }
  function clearError() { setError(''); setCancelled(false); setRetry(null) }
  function candidates(frame: Frame) {
    if (frame.source.kind === 'category') return materialHierarchyLibraries(groups, categories, frame.source.categoryId, frame.source.includeDescendants !== false, frame.source.contentMode ?? 'all')
    if (frame.source.kind === 'library') return materialHierarchyModules(groups, frame.source.groupId)
    return []
  }
  function usable(frame: Frame) {
    const source = frame.source
    if (source.kind === 'category') return source.categoryId === null || categories.some((category) => category.id === source.categoryId)
    const group = byId.get(source.groupId)
    return isMaterialGroupUsable(group, byId) && materialHierarchyAvailable(group)
      && (frame.source.kind === 'library' ? group?.contentMode === 'modules' : group?.contentMode !== 'modules')
      && (!frame.trace || (group?.categoryId ?? null) === frame.trace.categoryId)
      && (frame.source.kind !== 'group' || frame.trace?.moduleId == null || group?.parentGroupId === frame.trace.libraryId)
  }
  function path(frame: Frame) {
    if (frame.source.kind === 'category') return `${categoryIndex.path(frame.source.categoryId)} › 素材库`
    const group = byId.get(frame.source.groupId)
    const parent = byId.get(group?.parentGroupId ?? 0)
    return [categoryIndex.path(group?.categoryId), parent?.name, group?.name ?? '来源已失效'].filter(Boolean).join(' › ')
  }
  function closeFrame() {
    if (busy || pending) return
    clearError()
    if (current.fullscreen) { update(current, (value) => ({ ...value, fullscreen: false })); return }
    setSavedFrames((previous) => ({ ...previous, [current.key]: current }))
    setFrames((previous) => previous.slice(0, -1))
  }
  function next(frame: Frame, group: MaterialGroup) {
    if (busy || pending) return
    let trace: MaterialHierarchyTrace
    if (frame.source.kind === 'category') {
      trace = { ...materialHierarchyTrace(group.categoryId ?? null, group.id, frame.stage.draw?.stage), libraryCategoryId: frame.source.categoryId, libraryIncludeDescendants: frame.source.includeDescendants !== false, libraryContentMode: frame.source.contentMode ?? 'all' }
    } else {
      const parent = byId.get(frame.source.groupId)
      trace = mergeGenerationSelectionPath(frame.stage.draw?.libraryTrace ?? frame.trace, materialHierarchyTrace(parent?.categoryId ?? null, parent?.id ?? frame.source.groupId, undefined, group.id, frame.stage.draw?.stage))
    }
    const nextSource: Source = group.contentMode === 'modules' ? { kind: 'library', groupId: group.id } : { kind: 'group', groupId: group.id }
    const fresh = makeFrame(nextSource, trace)
    const saved = savedFrames[fresh.key]
    // 父层结果和配置保留；内容层每次进入等待显式生成，避免展示其他库的旧内容。
    setFrames((previous) => [...previous, { ...(saved ?? fresh), trace, fullscreen: false, generated: false, attempted: false }])
    clearError()
  }
  async function generate(frame: Frame) {
    if (pendingRef.current || disabled) return
    clearError()
    if (!usable(frame)) { setError('来源或路径已失效，请返回上一层重新选择'); return }
    pendingRef.current = true
    setPending(true)
    try {
      if (frame.source.kind === 'group') {
        if (frame.selection.mode === 'selected' && !frame.selection.itemIds.length) throw new Error('请至少选择一条参与生成的素材')
        update(frame, (value) => ({ ...value, attempted: true, beforeResult: contentVersion }))
        const succeeded = await onGenerateGroup(frame.source.groupId, frame.selection.mode === 'selected' ? frame.selection.itemIds : undefined, frame.trace, { fullscreen: false })
        if (succeeded) update(frame, (value) => ({ ...value, generated: true }))
        else setCancelled(true)
      } else {
        const request = generationHierarchyRequest(frame.source, frame.source.kind === 'category' ? 'library' : 'module', frame.stage.options, candidates(frame))
        const response = await onDrawNodes(request)
        update(frame, (value) => ({ ...value, visibleCount: pageSize, stage: { ...value.stage, draw: completeGenerationHierarchyDraw(request, response, frame.trace) } }))
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '生成失败，请重试')
      setRetry(() => () => generate(frame))
    } finally { pendingRef.current = false; setPending(false) }
  }
  function notice() {
    return <>{cancelled ? <p role="status">已取消生成，当前范围与上级结果已保留。</p> : null}{error ? <div role="alert"><p>{error}</p>{retry ? <NativeButton disabled={disabled} onClick={retry}>重试本次操作</NativeButton> : null}</div> : null}</>
  }
  function settings(frame: Frame) {
    const nodes = candidates(frame)
    const nodeMode = frame.source.kind !== 'group'
    const ready = nodeMode ? generationHierarchyReadiness(frame.source.kind === 'category' ? 'library' : 'module', frame.stage.options, nodes) : null
    const valid = usable(frame)
    const changeOptions = (options: GenerationHierarchyOptions) => { update(frame, (value) => ({ ...value, stage: { ...value.stage, options } })); clearError() }
    return <GeneratorSettingsPanel busy={busy || pending} disabled={disabled || !valid || Boolean(ready && !ready.canDraw) || (!nodeMode && frame.selection.mode === 'selected' && !frame.selection.itemIds.length)} onGenerate={() => generate(frame)} onOpenRules={nodeMode ? undefined : overview.onOpenRules} hint="生成后可查看全屏；点击素材库进入下一层，关闭返回上一级。" source={<>
      <span className="generator-home-field-label">生成范围</span>
      {frame.key === root.key ? <GeneratorSourcePicker {...overview} disabled={disabled} onChange={overview.onScopeChange} /> : <strong aria-label="当前生成路径">{path(frame)}</strong>}
      <small>本次生成：{nodeMode ? frame.source.kind === 'category' ? '素材库' : '模块素材库' : '素材内容'}</small>
      {!nodeMode ? <NativeButton disabled={disabled || !valid} aria-label={`选择 ${byId.get(frame.source.kind === 'group' ? frame.source.groupId : 0)?.name} 的参与素材`} onClick={() => setItemPicker(true)}>{frame.selection.mode === 'selected' ? `仅指定 ${frame.selection.itemIds.length} 条素材` : '素材范围：全部可用素材'}</NativeButton> : null}
    </>} controls={<>
      <GenerationBasicsPanel {...overview.basics} showOutputFormat={!nodeMode} {...(nodeMode ? { generationCount: Number(frame.stage.options.count), onGenerationCountChange: (value: number) => changeOptions({ ...frame.stage.options, count: String(value) }) } : {})} />
      <GenerationOptionsPanel {...overview.options} {...(nodeMode ? { allowRepeat: frame.stage.options.allowRepeat, onAllowRepeatChange: (value: boolean) => changeOptions({ ...frame.stage.options, allowRepeat: value }) } : {})} />
      {nodeMode ? <GenerationHierarchyControls noun={frame.source.kind === 'category' ? '素材库' : '模块素材库'} candidates={nodes} options={frame.stage.options} onChange={changeOptions} disabled={disabled || !valid} pageSize={pageSize} hideBasics /> : null}
    </>}>
      {frame.key === current.key ? notice() : null}
      {(!valid || nodeMode && !nodes.some(materialHierarchyAvailable)) && onOpenMaterials ? <NativeButton disabled={busy || pending} onClick={() => onOpenMaterials()}>前往素材库</NativeButton> : null}
    </GeneratorSettingsPanel>
  }
  function results(frame: Frame, fullscreen = false) {
    const draw = frame.stage.draw
    const nodes = draw?.stage.result?.nodes ?? EMPTY_NODES
    const occurrences = frame.key === root.key ? resultOccurrences.root : resultOccurrences.current
    const availableIds = new Set(candidates(frame).map((group) => group.id))
    const emptyPool = !candidates(frame).some(materialHierarchyAvailable)
    return <AmbientSurface className={`result-ambient-panel${fullscreen ? '' : ' generator-home-results'}`} data-testid="generation-node-results" visual={visual} intensity={nodes.length ? 'focus' : 'quiet'}>
      <div className="result-header"><div><span className="eyebrow">生成结果</span><strong>{nodes.length} 个</strong><span className="result-source">{path(frame)}</span></div>
        {!fullscreen && nodes.length ? <NativeButton className="native-icon-action" aria-label="展开生成结果" onClick={() => update(frame, (value) => ({ ...value, fullscreen: true }))} disabled={busy || pending}><Maximize2 size={18} /></NativeButton> : null}
      </div>
      {draw?.request.seed ? <small>本轮使用固定种子；候选与规则不变时可复现结果。</small> : null}
      <div className="generation-hierarchy-grid material-library-grid" aria-label={frame.source.kind === 'category' ? '素材库结果卡片' : '模块素材库结果卡片'}>
        {nodes.slice(0, frame.visibleCount).map((result, index) => {
          const group = byId.get(result.id) ?? result
          const valid = usable(frame) && availableIds.has(group.id) && materialHierarchyAvailable(group)
          const occurrence = occurrences[index]
          return <article className="material-library-card generation-hierarchy-card" data-generation-library-id={frame.source.kind === 'category' ? group.id : undefined} data-generation-module-id={frame.source.kind === 'library' ? group.id : undefined} key={`${group.id}:${index}`}>
            {overview.options.includeIndex || occurrence.total > 1 ? <small>结果 {occurrence.order}{occurrence.total > 1 ? ` · 同一素材库第 ${occurrence.occurrence} / ${occurrence.total} 次抽中` : ''}</small> : null}
            <MaterialLibraryCardButton group={group} locationLabel={path(frame)} disabled={busy || pending || !valid} aria-label={`打开 ${group.name} 的生成设置${occurrence.total > 1 ? `（结果 ${index + 1}）` : ''}`} onClick={() => next(frame, group)} />
            <small>{valid ? '点击进入生成设置' : '来源或路径已失效，请重新生成'}</small>
          </article>
        })}
        {!nodes.length ? <NativeEmptyState className="generator-home-empty" icon={<WorkspaceIcon module="generator" size="entry" />} title={emptyPool ? '当前没有可用素材库' : draw ? '本层没有生成结果' : '准备好，开始生成'} description={emptyPool ? '请选择其他范围，或前往素材库添加内容。' : '选择范围，设置数量，点击“开始生成”查看素材库。'} /> : null}
      </div>
      {nodes.length > frame.visibleCount ? <NativeButton disabled={disabled} onClick={() => update(frame, (value) => ({ ...value, visibleCount: value.visibleCount + pageSize }))}>继续显示结果卡片</NativeButton> : null}
    </AmbientSurface>
  }
  function heading(frame: Frame) {
    return <header className="module-page-header generator-home-heading" data-workspace-page-title tabIndex={-1}><div><span className="eyebrow">生成工作台</span><h1>{frame.key === root.key ? '随机生成' : byId.get(frame.source.kind === 'category' ? 0 : frame.source.groupId)?.name ?? '随机生成'}</h1><small>{path(frame)}</small></div></header>
  }
  function stageResult(frame: Frame) {
    // 停止历史保存不会撤销已构建的结果；仅抽样前取消时保留本层空态。
    const hasResult = frame.generated || frame.attempted && contentVersion !== frame.beforeResult
    return frame.source.kind === 'group' ? hasResult ? contentResult(() => { void generate(frame) }) : <AmbientSurface className="result-ambient-panel generator-home-results" visual={visual}><div className="result-header"><span className="eyebrow">生成结果</span></div><NativeEmptyState className="generator-home-empty" title="准备好，开始生成" description="设置数量与素材范围后，点击“开始生成”查看内容。" /></AmbientSurface> : results(frame)
  }
  const pickerScope: GenerationSourceScope | null = current.source.kind === 'group' ? { kind: 'group', groupId: current.source.groupId, categoryId: byId.get(current.source.groupId)?.categoryId ?? null, itemSelection: current.selection, ...(current.trace ? { selectionPath: current.trace } : {}) } : null

  return <section className="generation-hierarchy-workspace generator-workspace-page generator-home-page" style={{ gridColumn: '1 / -1', padding: 0 }} aria-label="分类逐层生成">
    {heading(root)}{settings(root)}{results(root)}
    {frames.length || current.fullscreen ? <DialogPortal><NativeDialog key={`${current.key}:${current.fullscreen}`} className="material-library-layer result-fullscreen-panel" overlayClassName="material-library-layer" label={current.fullscreen ? current.source.kind === 'category' ? '素材库抽取结果' : '模块素材库抽取结果' : '素材库生成'} title={current.fullscreen ? current.source.kind === 'category' ? '素材库抽取结果' : '模块素材库抽取结果' : '素材库生成'} onClose={closeFrame} data-dialog-busy={busy || pending} footer={<>
      <NativeButton disabled={busy || pending} onClick={closeFrame}><ArrowLeft size={16} />{current.fullscreen ? '返回当前生成设置' : '返回上一级'}</NativeButton>
      {current.fullscreen ? <NativeButton disabled={disabled} onClick={() => generate(current)}>{current.source.kind === 'category' ? '重新抽取素材库' : '重新抽取模块'}</NativeButton> : null}
      {progress ? <><span role="status">{progress.label} · {progress.current}/{progress.total}</span><NativeButton disabled={progress.cancelDisabled} onClick={progress.onCancel}>取消生成</NativeButton></> : pending || busy ? <span role="status">正在生成，请稍候…</span> : null}
    </>}>
      {current.fullscreen ? <>{notice()}{results(current, true)}</> : <div style={{ container: 'generator-workspace / inline-size' }}><div className="generator-workspace-page generator-home-page">
        {heading(current)}{settings(current)}
        {/* eslint-disable-next-line react-hooks/refs -- 内容渲染器仅将生成回调绑定到事件，不在渲染时执行它。 */}
        {stageResult(current)}
      </div></div>}
    </NativeDialog></DialogPortal> : null}
    {itemPicker && pickerScope ? <GenerationHierarchyItemPicker key={current.key} scope={pickerScope} groups={groups} categories={categories} onApply={(selection) => { update(current, (value) => ({ ...value, selection: selection.itemSelection ?? { mode: 'all' } })); clearError(); return true }} onClose={() => setItemPicker(false)} /> : null}
  </section>
}