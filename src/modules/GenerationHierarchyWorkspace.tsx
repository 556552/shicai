import { ArrowLeft, Shuffle } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeEmptyState, NativeMenu } from '../ui/native'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import type { GenerationItemSelection, GenerationSourceScope } from './generationSource'
import type { GenerationProgressView } from './generationProgress'
import { mergeGenerationSelectionPath } from './generationSelectionPath'
import { GenerationHierarchyControls } from './GenerationHierarchyControls'
import { GenerationHierarchyItemPicker } from './GenerationHierarchyItemPicker'
import { GenerationBasicsPanel, GenerationOptionsPanel, type GenerationBasicsPanelProps, type GenerationOptionsPanelProps } from './randomPanels'
import { completeGenerationHierarchyDraw, createGenerationHierarchyStage, generationHierarchyRequest, generationHierarchyReadiness, generationHierarchyOccurrences, type GenerationHierarchyOptions, type GenerationHierarchyStage } from './generationHierarchyStage'
import { materialHierarchyAvailable, materialHierarchyLibraries, materialHierarchyModules, materialHierarchyTrace } from './materialHierarchy'
import type { MaterialHierarchyTrace, MaterialNodeContentMode, MaterialNodeDrawRequest, MaterialNodeDrawResult } from './materialHierarchyTypes'
import '../styles/apple-material-library-view.css'


export type GenerationHierarchyWorkspaceProps = {
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  busy: boolean
  statusOk: boolean
  pageSize: number
  initialCategoryId?: number | null
  contentBasics?: GenerationBasicsPanelProps
  contentOptions?: GenerationOptionsPanelProps
  progress?: GenerationProgressView | null
  onOpenMaterials?: (groupId?: number) => unknown
  onDrawNodes: (request: MaterialNodeDrawRequest) => Promise<MaterialNodeDrawResult>
  /** 复用生成域与全屏呈现；false 表示取消，失败抛出具体原因，节点层保持挂载。 */
  onGenerateGroup: (groupId: number, itemIds?: number[], trace?: MaterialHierarchyTrace) => Promise<boolean>
}

type ModuleFrame = { libraryId: number; trace: MaterialHierarchyTrace }
type ItemPicker = { groupId: number; trace: MaterialHierarchyTrace }
const EMPTY_RESULT_NODES: MaterialGroup[] = []

/** 分类、库和模块只编排候选与结果层；素材抽样、历史和内容全屏仍由已有生成域负责。 */
export function GenerationHierarchyWorkspace({ groups, categories, busy, statusOk, pageSize, initialCategoryId, contentBasics, contentOptions, progress, onOpenMaterials, onDrawNodes, onGenerateGroup }: GenerationHierarchyWorkspaceProps) {
  const [categoryId, setCategoryId] = useState<number | null>(initialCategoryId === undefined ? categories[0]?.id ?? null : initialCategoryId)
  const [includeDescendants, setIncludeDescendants] = useState(true)
  const [contentMode, setContentMode] = useState<MaterialNodeContentMode>('all')
  const [libraries, setLibraries] = useState(createGenerationHierarchyStage)
  const [modules, setModules] = useState<Record<number, GenerationHierarchyStage>>({})
  const [layer, setLayer] = useState<'libraries' | 'modules' | null>(null)
  const [moduleFrame, setModuleFrame] = useState<ModuleFrame | null>(null)
  const [itemSelections, setItemSelections] = useState<Record<number, GenerationItemSelection>>({})
  const [itemPicker, setItemPicker] = useState<ItemPicker | null>(null)
  const [visibleCounts, setVisibleCounts] = useState<Record<string, number>>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [cancelled, setCancelled] = useState(false)
  const [retryAction, setRetryAction] = useState<(() => Promise<void>) | null>(null)
  const pendingRef = useRef(false)
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories), [categories])
  const groupById = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])
  const candidates = useMemo(() => materialHierarchyLibraries(groups, categories, categoryId, includeDescendants, contentMode), [groups, categories, categoryId, includeDescendants, contentMode])
  const resultSource = libraries.draw?.request.source
  const resultCandidates = useMemo(() => resultSource?.kind === 'category'
    ? materialHierarchyLibraries(groups, categories, resultSource.categoryId, resultSource.includeDescendants !== false, resultSource.contentMode ?? 'modules') : [], [groups, categories, resultSource])
  const resultCandidateIds = new Set(resultCandidates.map((group) => group.id))
  const libraryResult = libraries.draw?.stage.result
  const frameLibrary = moduleFrame ? groupById.get(moduleFrame.libraryId) : undefined
  const frameUsable = Boolean(frameLibrary && frameLibrary.contentMode === 'modules' && !frameLibrary.archived
    && frameLibrary.parentGroupId == null && (frameLibrary.categoryId ?? null) === moduleFrame?.trace.categoryId)
  const moduleStage = moduleFrame ? modules[moduleFrame.libraryId] : undefined
  const moduleResult = moduleStage?.draw?.stage.result
  const moduleCandidates = frameLibrary ? materialHierarchyModules(groups, frameLibrary.id) : []
  const moduleCandidateIds = new Set(moduleCandidates.map((group) => group.id))
  const disabled = busy || pending || !statusOk
  const libraryReadiness = generationHierarchyReadiness('library', libraries.options, candidates)
  const completedReadiness = libraries.draw ? generationHierarchyReadiness('library', libraries.draw.stage, resultCandidates) : libraryReadiness
  const moduleReadiness = generationHierarchyReadiness('module', moduleStage?.options ?? createGenerationHierarchyStage().options, moduleCandidates)

  function clearError() {
    setError('')
    setCancelled(false)
    setRetryAction(null)
  }
  function errorNotice() {
    return <>{cancelled ? <p role="status">已取消生成，抽取结果和素材范围已保留，可继续选择。</p> : null}{error ? <div role="alert"><p>{error}</p>{retryAction ? <NativeButton disabled={disabled} onClick={retryAction}>重试本次操作</NativeButton> : null}</div> : null}</>
  }

  function updateLibraryOptions(options: GenerationHierarchyOptions) {
    setLibraries((current) => ({ ...current, options }))
    clearError()
  }
  function updateModuleOptions(id: number, options: GenerationHierarchyOptions) {
    setModules((current) => ({ ...current, [id]: { ...(current[id] ?? createGenerationHierarchyStage()), options } }))
    clearError()
  }
  function libraryTrace(group: MaterialGroup): MaterialHierarchyTrace {
    const source = libraries.draw?.request.source
    return {
      ...materialHierarchyTrace(group.categoryId ?? null, group.id, libraries.draw?.stage),
      ...(source?.kind === 'category' ? { libraryCategoryId: source.categoryId, libraryIncludeDescendants: source.includeDescendants !== false, libraryContentMode: source.contentMode ?? 'modules' } : {}),
    }
  }
  function moduleTrace(group: MaterialGroup): MaterialHierarchyTrace {
    const parent = frameLibrary!
    return mergeGenerationSelectionPath(moduleFrame?.trace, materialHierarchyTrace(parent.categoryId ?? null, parent.id, undefined, group.id, moduleStage?.draw?.stage))
  }
  function closeLayer() {
    clearError()
    setLayer((current) => current === 'modules' ? 'libraries' : null)
  }

  async function drawLibraries(reuseCompleted = false) {
    if (pendingRef.current || disabled) return
    clearError()
    try {
      const completed = reuseCompleted ? libraries.draw : null
      const source = completed?.request.source ?? { kind: 'category' as const, categoryId, includeDescendants, contentMode }
      const request = generationHierarchyRequest(source, 'library', completed?.stage ?? libraries.options, completed ? resultCandidates : candidates)
      pendingRef.current = true
      setPending(true)
      const response = await onDrawNodes(request)
      setLibraries((current) => ({ ...current, draw: completeGenerationHierarchyDraw(request, response) }))
      setVisibleCounts((current) => ({ ...current, libraries: pageSize }))
      setLayer('libraries')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '抽取素材库失败，请重试')
      setRetryAction(() => () => drawLibraries(reuseCompleted))
    }
    finally { pendingRef.current = false; setPending(false) }
  }

  async function drawModules(group: MaterialGroup, trace: MaterialHierarchyTrace) {
    if (pendingRef.current || disabled) return
    clearError()
    try {
      const current = groupById.get(group.id)
      if (!current || current.contentMode !== 'modules' || !materialHierarchyAvailable(current)) throw new Error('素材库已失效或没有可用模块，请重新选择')
      const stage = modules[current.id] ?? createGenerationHierarchyStage()
      const request = generationHierarchyRequest({ kind: 'library', groupId: current.id }, 'module', stage.options, materialHierarchyModules(groups, current.id))
      pendingRef.current = true
      setPending(true)
      const response = await onDrawNodes(request)
      setModules((previous) => ({ ...previous, [current.id]: { ...stage, draw: completeGenerationHierarchyDraw(request, response, trace) } }))
      setModuleFrame({ libraryId: current.id, trace })
      setVisibleCounts((previous) => ({ ...previous, [`module:${current.id}`]: pageSize }))
      setLayer('modules')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '抽取模块素材库失败，请重试')
      setRetryAction(() => () => drawModules(group, trace))
    }
    finally { pendingRef.current = false; setPending(false) }
  }

  async function generate(group: MaterialGroup, trace: MaterialHierarchyTrace) {
    if (pendingRef.current || disabled) return
    clearError()
    const current = groupById.get(group.id)
    if (!current || !materialHierarchyAvailable(current)) { setError('来源素材库已失效，请返回上一层重新选择'); return }
    const selection = itemSelections[group.id]
    if (selection?.mode === 'selected' && !selection.itemIds.length) { setError('请至少选择一条参与生成的素材'); return }
    pendingRef.current = true
    setPending(true)
    try {
      const succeeded = await onGenerateGroup(group.id, selection?.mode === 'selected' ? selection.itemIds : undefined, trace)
      if (!succeeded) setCancelled(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '素材生成失败，请重试')
      setRetryAction(() => () => generate(group, trace))
    }
    finally { pendingRef.current = false; setPending(false) }
  }

  function contentSettings() {
    return contentBasics || contentOptions ? <details><summary>内容生成设置</summary><div className="dialog-form-fields" inert={disabled}>
      {contentBasics ? <GenerationBasicsPanel {...contentBasics} /> : null}
      {contentOptions ? <GenerationOptionsPanel {...contentOptions} /> : null}
    </div></details> : null
  }

  function leafActions(group: MaterialGroup, trace: MaterialHierarchyTrace, valid: boolean) {
    const selection = itemSelections[group.id]
    return <div className="button-row material-library-view-toolbar">
      <NativeButton disabled={disabled || !valid} aria-label={`选择 ${group.name} 的参与素材`} onClick={() => setItemPicker({ groupId: group.id, trace })}>{selection?.mode === 'selected' ? `仅指定 ${selection.itemIds.length} 条素材` : '素材范围：全部可用'}</NativeButton>
    </div>
  }

  function renderLibrary(result: MaterialGroup, index: number) {
    const group = groupById.get(result.id) ?? result
    const valid = resultCandidateIds.has(group.id) && materialHierarchyAvailable(group)
    const modular = group.contentMode === 'modules'
    const trace = libraryTrace(group)
    const stage = modules[group.id] ?? createGenerationHierarchyStage()
    const moduleIssue = modular ? generationHierarchyReadiness('module', stage.options, materialHierarchyModules(groups, group.id)).message : null
    const occurrence = resultOccurrences[index]
    return <article className="material-library-card generation-hierarchy-card" data-generation-library-id={group.id} key={`${group.id}:${index}`}>
      {resultNodes.length > 1 ? <small>结果 {occurrence.order}{occurrence.total > 1 ? ` · 同一素材库第 ${occurrence.occurrence} / ${occurrence.total} 次抽中` : ''}</small> : null}
      <NativeButton className="material-library-card-main" disabled={disabled || !valid || Boolean(moduleIssue)} title={moduleIssue ?? undefined} aria-label={resultActionLabel(modular ? `抽取 ${group.name} 的模块` : `生成 ${group.name} 的素材`, index)} onClick={() => modular ? drawModules(group, trace) : generate(group, trace)}>
        <span className="material-library-card-copy"><strong>{group.name}</strong><small>{modular ? `${group.availableModuleCount ?? 0} 个可用模块 · ${group.aggregateEnabledCount ?? 0} 条可用素材` : `${group.enabledCount ?? 0} 条可用素材`}</small><small>{valid ? modular ? '点击随机抽取模块' : '点击随机生成素材' : '来源已失效，请重新抽取'}</small></span>
      </NativeButton>
      {valid && moduleIssue ? <small role="status">{moduleIssue}</small> : null}
      {modular ? <>
        <details><summary>模块生成设置</summary><GenerationHierarchyControls noun="模块素材库" candidates={materialHierarchyModules(groups, group.id)} options={stage.options} onChange={(options) => updateModuleOptions(group.id, options)} disabled={disabled || !valid} pageSize={pageSize} /></details>
        {stage.draw ? <NativeButton disabled={disabled || !valid} onClick={() => { setModuleFrame({ libraryId: group.id, trace: stage.draw?.libraryTrace ?? trace }); setLayer('modules'); clearError() }}>查看上次模块结果</NativeButton> : null}
      </> : leafActions(group, trace, valid)}
    </article>
  }

  function renderModule(result: MaterialGroup, index: number) {
    const group = groupById.get(result.id) ?? result
    const valid = frameUsable && moduleCandidateIds.has(group.id) && materialHierarchyAvailable(group)
    const trace = frameLibrary ? moduleTrace(group) : moduleFrame?.trace
    const occurrence = resultOccurrences[index]
    return <article className="material-library-card generation-hierarchy-card" data-generation-module-id={group.id} key={`${group.id}:${index}`}>
      {resultNodes.length > 1 ? <small>结果 {occurrence.order}{occurrence.total > 1 ? ` · 同一模块第 ${occurrence.occurrence} / ${occurrence.total} 次抽中` : ''}</small> : null}
      <NativeButton className="material-library-card-main" disabled={disabled || !valid} aria-label={resultActionLabel(`生成 ${group.name} 的素材`, index)} onClick={() => trace && generate(group, trace)}>
        <span className="material-library-card-copy"><strong>{group.name}</strong><small>{group.enabledCount ?? 0} 条可用素材</small><small>{valid ? '点击随机生成素材' : '来源路径已失效，请返回上一层重新抽取'}</small></span>
      </NativeButton>
      {trace ? leafActions(group, trace, valid) : null}
    </article>
  }

  const resultNodes = layer === 'modules' ? moduleResult?.nodes ?? EMPTY_RESULT_NODES : libraryResult?.nodes ?? EMPTY_RESULT_NODES
  const resultOccurrences = useMemo(() => generationHierarchyOccurrences(resultNodes), [resultNodes])
  const resultPath = layer === 'modules'
    ? `${categoryIndex.path(moduleFrame?.trace.categoryId)} › ${frameLibrary?.name ?? '来源已失效'} › 模块素材库`
    : `${categoryIndex.path(resultSource?.kind === 'category' ? resultSource.categoryId : null)} › 素材库`
  function resultActionLabel(label: string, index: number) {
    return resultOccurrences[index].total > 1 ? `${label}（结果 ${index + 1}）` : label
  }
  const visibleKey = layer === 'modules' ? `module:${moduleFrame?.libraryId}` : 'libraries'
  const visibleCount = visibleCounts[visibleKey] ?? pageSize
  const pickerGroup = itemPicker ? groupById.get(itemPicker.groupId) : undefined
  const pickerScope: GenerationSourceScope | null = pickerGroup && itemPicker ? {
    kind: 'group', groupId: pickerGroup.id, categoryId: pickerGroup.categoryId ?? null,
    itemSelection: itemSelections[pickerGroup.id] ?? { mode: 'all' }, selectionPath: itemPicker.trace,
  } : null

  const hasUnavailableResult = resultNodes.some((group) => !materialHierarchyAvailable(groupById.get(group.id)) || !(layer === 'modules' ? moduleCandidateIds : resultCandidateIds).has(group.id))

  return <section className="generation-hierarchy-workspace dialog-form-fields" aria-label="分类逐层生成">
    <header><h2>按分类逐层生成</h2><p>选择分类 → 抽取素材库 → 抽取模块 → 生成素材内容。普通素材库会直接生成内容；每层都可关闭返回。</p></header>
    <div className="button-row material-library-view-toolbar generation-hierarchy-scope">
      <label className="dialog-form-fields native-select-field">选择分类<NativeMenu aria-label="逐层生成分类" value={categoryId ?? ''} disabled={disabled} onChange={(event) => { setCategoryId(event.target.value ? Number(event.target.value) : null); updateLibraryOptions({ ...libraries.options, selectedIds: null }) }}>
        <option value="">未分类</option>{categories.map((category) => <option key={category.id} value={category.id}>{categoryIndex.path(category.id)}</option>)}
      </NativeMenu></label>
      <label className="dialog-form-fields native-select-field">素材库形式<NativeMenu aria-label="逐层生成素材库形式" value={contentMode} disabled={disabled} onChange={(event) => { setContentMode(event.target.value as MaterialNodeContentMode); updateLibraryOptions({ ...libraries.options, selectedIds: null }) }}><option value="all">全部形式</option><option value="direct">普通素材库</option><option value="modules">模块式素材库</option></NativeMenu></label>
      <NativeCheckbox label="包含子分类" checked={includeDescendants} disabled={disabled} onChange={(event) => { setIncludeDescendants(event.target.checked); updateLibraryOptions({ ...libraries.options, selectedIds: null }) }} />
    </div>
    {contentSettings()}
    <GenerationHierarchyControls noun="素材库" candidates={candidates} options={libraries.options} onChange={updateLibraryOptions} disabled={disabled} pageSize={pageSize} />
    <div className="button-row material-library-view-toolbar">
      <NativeButton variant="primary" disabled={disabled || !libraryReadiness.canDraw} title={libraryReadiness.message ?? undefined} aria-label="随机抽取素材库" busy={pending && layer === null} onClick={() => drawLibraries()} data-testid="generation-hierarchy-draw-libraries"><Shuffle size={17} />随机抽取素材库</NativeButton>
      {libraryResult ? <NativeButton disabled={disabled} onClick={() => { setLayer('libraries'); clearError() }}>查看上次素材库结果（{libraryResult.nodes.length} 个）</NativeButton> : null}
    </div>
    {!candidates.some(materialHierarchyAvailable) ? <NativeEmptyState title={candidates.length ? '当前没有可用素材' : '当前分类没有素材库'} description={candidates.length ? '素材库为空或没有启用的素材。可换一个分类，或先在素材库中补充内容。' : '可选择其他分类或素材库形式，或先在素材库中创建并添加内容。'} action={onOpenMaterials ? <NativeButton variant="primary" disabled={busy || pending} onClick={() => onOpenMaterials()}>前往素材库</NativeButton> : null} /> : null}
    {layer === null ? errorNotice() : null}
    {layer ? <DialogPortal><NativeDialog key={layer === 'modules' ? `modules:${moduleFrame?.libraryId}` : 'libraries'} className="material-library-layer result-fullscreen-panel" overlayClassName="material-library-layer" label={layer === 'modules' ? '模块素材库抽取结果' : '素材库抽取结果'} title={layer === 'modules' ? '模块素材库抽取结果' : '素材库抽取结果'} description={layer === 'modules' ? `已抽取 ${resultNodes.length} 个模块，点击卡片生成内容` : `已抽取 ${resultNodes.length} 个素材库，点击卡片继续`} onClose={closeLayer} data-dialog-busy={pending || busy} footer={<>
      <NativeButton disabled={pending || busy} onClick={closeLayer}><ArrowLeft size={16} />{layer === 'modules' ? '返回素材库结果' : '返回生成设置'}</NativeButton>
      {layer === 'libraries' ? <NativeButton disabled={disabled || !completedReadiness.canDraw} title={completedReadiness.message ?? '使用本轮规则重新抽取'} aria-label="重新抽取素材库" onClick={() => drawLibraries(true)}>重新抽取素材库</NativeButton> : null}
      {layer === 'modules' && frameLibrary && moduleFrame ? <NativeButton disabled={disabled || !frameUsable || !moduleReadiness.canDraw} onClick={() => drawModules(frameLibrary, moduleFrame.trace)}>重新抽取模块</NativeButton> : null}
      {progress ? <><span role="status">{progress.label} · {progress.current}/{progress.total}</span><NativeButton disabled={progress.cancelDisabled} onClick={progress.onCancel}>取消生成</NativeButton></> : pending || busy ? <span role="status">正在生成，请稍候…</span> : null}
    </>}>
      <div className="dialog-form-fields">
        {errorNotice()}
        <p aria-label="当前生成路径">当前路径：{resultPath}</p>
        {(layer === 'modules' ? moduleResult : libraryResult)?.meta.seed ? <small>本轮使用固定种子；候选与规则不变时，重新抽取会得到相同结果。</small> : null}
        {contentSettings()}
        {layer === 'modules' && !frameUsable ? <p role="status">来源素材库或路径已失效，请返回上一层重新抽取。</p> : null}
        {(hasUnavailableResult || layer === 'modules' && !frameUsable) && onOpenMaterials ? <NativeButton disabled={busy || pending} onClick={() => { setLayer(null); onOpenMaterials(layer === 'modules' && frameUsable ? frameLibrary?.id : undefined) }}>前往素材库</NativeButton> : null}
        {layer === 'modules' && frameLibrary ? <details><summary>模块生成设置</summary><GenerationHierarchyControls noun="模块素材库" candidates={moduleCandidates} options={moduleStage?.options ?? createGenerationHierarchyStage().options} onChange={(options) => updateModuleOptions(frameLibrary.id, options)} disabled={disabled || !frameUsable} pageSize={pageSize} /></details> : null}
        <div className="generation-hierarchy-grid material-library-grid" aria-label={layer === 'modules' ? '模块素材库结果卡片' : '素材库结果卡片'}>
          {resultNodes.slice(0, visibleCount).map((group, index) => layer === 'modules' ? renderModule(group, index) : renderLibrary(group, index))}
        </div>
        {!resultNodes.length ? <NativeEmptyState title="本层没有抽取结果" description="返回上一层调整候选范围后重试。" /> : null}
        {resultNodes.length > visibleCount ? <NativeButton disabled={pending || busy} onClick={() => setVisibleCounts((current) => ({ ...current, [visibleKey]: visibleCount + pageSize }))}>继续显示结果卡片</NativeButton> : null}
      </div>
    </NativeDialog></DialogPortal> : null}
    {itemPicker && pickerScope ? <GenerationHierarchyItemPicker key={itemPicker.groupId} scope={pickerScope} groups={groups} categories={categories} onApply={(scope) => { setItemSelections((current) => ({ ...current, [itemPicker.groupId]: scope.itemSelection ?? { mode: 'all' } })); clearError(); return true }} onClose={() => setItemPicker(null)} /> : null}
  </section>
}