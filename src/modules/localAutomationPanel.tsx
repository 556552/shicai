import {
  Bot,
  Check,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock3,
  Copy,
  Laptop,
  ListMusic,
  Music2,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  NativeButton,
  NativeEmptyState,
  NativeIconButton,
  NativeList,
  NativeListRow,
  NativeProgressBar,
  NativeSegmentedControl,
  NativeSelectField,
  NativeSwitch,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import {
  createLocalAutomationPlanDraft,
  isLocalAutomationPlanActive,
  isLocalAutomationRunActive,
  localAutomationIdKey,
  type LocalAutomationAppleMusicTarget,
  type LocalAutomationDevice,
  type LocalAutomationDeviceStatus,
  type LocalAutomationDryRunItem,
  type LocalAutomationDryRunItemStatus,
  type LocalAutomationPairingResult,
  type LocalAutomationPairingDraft,
  type LocalAutomationPlan,
  type LocalAutomationPlanDraft,
  type LocalAutomationPlanStatus,
  type LocalAutomationRecipe,
  type LocalAutomationRecipeDefinition,
  type LocalAutomationRecipeDraft,
  type LocalAutomationRecipeKind,
  type LocalAutomationRun,
} from './localAutomationTypes'

type LocalAutomationPanelView = 'plans' | 'recipes' | 'devices' | 'runs'

export type LocalAutomationPanelProps = {
  busy: boolean
  devices: LocalAutomationDevice[]
  draft: LocalAutomationPlanDraft
  pairing?: LocalAutomationPairingResult | null
  plans: LocalAutomationPlan[]
  recipes: LocalAutomationRecipe[]
  runs: LocalAutomationRun[]
  statusOk: boolean
  onApprovePlan: (plan: LocalAutomationPlan) => void | Promise<unknown>
  onCancelRun: (run: LocalAutomationRun) => void | Promise<unknown>
  onCopyText?: (value: string) => void | Promise<unknown>
  onCreatePairing: (draft: LocalAutomationPairingDraft) => void | Promise<unknown>
  onCreatePlan: (draft: LocalAutomationPlanDraft) => void | Promise<unknown>
  onCreateRecipe: (draft: LocalAutomationRecipeDraft) => void | Promise<unknown>
  onDeleteRecipe: (recipe: LocalAutomationRecipe) => void | Promise<unknown>
  onDraftChange: (draft: LocalAutomationPlanDraft) => void
  onRefresh: () => void | Promise<unknown>
  onRevokeDevice: (device: LocalAutomationDevice) => void | Promise<unknown>
  onUpdateRecipe: (recipe: LocalAutomationRecipe, draft: LocalAutomationRecipeDraft) => void | Promise<unknown>
}

const viewOptions = [
  { value: 'plans', label: '计划' },
  { value: 'recipes', label: '配方' },
  { value: 'devices', label: '设备' },
  { value: 'runs', label: '运行记录' },
] satisfies Array<{ value: LocalAutomationPanelView; label: string }>

const recipeKindOptions = [
  { value: 'apple_music_playlist', label: 'Apple Music 托管播放列表' },
  { value: 'apple_music_queue', label: 'Apple Music 托管播放列表（兼容配方）' },
] satisfies Array<{ value: LocalAutomationRecipeKind; label: string }>

const playlistWriteModeOptions = [
  { value: 'create_or_update', label: '重建受管播放列表' },
  { value: 'append', label: '保留现有内容并追加' },
] satisfies Array<{ value: 'append' | 'create_or_update'; label: string }>

const queueWriteModeOptions = [
  { value: 'append', label: '保留现有内容并追加' },
  { value: 'replace', label: '重建受管播放列表' },
] satisfies Array<{ value: 'append' | 'replace'; label: string }>

function recipeLabel(recipe: Pick<LocalAutomationRecipe, 'name'>) {
  return recipe.name
}

function recipeKindLabel(kind: LocalAutomationRecipeKind) {
  return recipeKindOptions.find((option) => option.value === kind)?.label ?? kind
}

function recipeType(recipe: LocalAutomationRecipe) {
  return recipe.recipeType
}

function defaultRecipeDefinition(recipeType: LocalAutomationRecipeKind): LocalAutomationRecipeDefinition {
  return {
    matchStrategy: 'best_match',
    maxTracks: 100,
    storefront: '',
    targetMode: 'managed_playlist',
    ...(recipeType === 'apple_music_queue'
      ? { queueMode: 'append', managedPlaylistName: '蓍蔡自动播放' }
      : { playlistMode: 'create_or_update', defaultPlaylistName: '蓍蔡自动播放' }),
    startPlayback: false,
  }
}

function recipeDefinition(recipe: LocalAutomationRecipe) {
  return recipe.definition ?? defaultRecipeDefinition(recipeType(recipe))
}

function recipeDescription(recipe: LocalAutomationRecipe) {
  const definition = recipeDefinition(recipe)
  const replacesPlaylist = recipeType(recipe) === 'apple_music_queue'
    ? definition.queueMode === 'replace'
    : definition.playlistMode !== 'append'
  const action = replacesPlaylist
    ? '重建应用拥有的受管播放列表'
    : '追加到应用拥有的受管播放列表'
  return definition.startPlayback ? `${action}后开始播放。` : `本机 Music 资料库确认歌曲后${action}。`
}

function recipeWriteModeLabel(recipe: LocalAutomationRecipe) {
  const definition = recipeDefinition(recipe)
  if (recipeType(recipe) === 'apple_music_queue') return definition.queueMode === 'replace' ? '重建受管播放列表' : '保留并追加歌曲'
  return definition.playlistMode === 'append' ? '保留并追加歌曲' : '重建受管播放列表'
}

function deviceLabel(device: LocalAutomationDevice) {
  return device.label || '未命名设备'
}

function capabilityLabel(capability: string) {
  if (capability === 'apple_music_catalog') return '本机 Music 资料库匹配'
  if (capability === 'apple_music_playlist') return '受管播放列表'
  if (capability === 'apple_music_queue') return '当前队列（不可写入）'
  if (capability === 'apple_music_system_player') return '本机播放器'
  return capability
}

function deviceStatusLabel(status: LocalAutomationDeviceStatus) {
  if (status === 'active') return '可用'
  if (status === 'online') return '在线'
  if (status === 'busy') return '忙碌'
  if (status === 'offline') return '离线'
  if (status === 'unpaired') return '未配对'
  if (status === 'needs_authorization') return '需要授权'
  return '异常'
}

function planStatusLabel(status: LocalAutomationPlanStatus) {
  if (status === 'draft') return '草稿'
  if (status === 'awaiting_approval') return '等待批准'
  if (status === 'queued') return '已排队'
  if (status === 'claimed') return '设备已领取'
  if (status === 'running') return '执行中'
  if (status === 'completed') return '已完成'
  if (status === 'partial') return '部分完成'
  if (status === 'failed') return '失败'
  return '已取消'
}

function isPlanApprovable(status: LocalAutomationPlanStatus) {
  return status === 'draft' || status === 'awaiting_approval'
}

function runStatusLabel(status: LocalAutomationRun['status']) {
  if (status === 'queued') return '已排队'
  if (status === 'claimed') return '设备已领取'
  if (status === 'running') return '执行中'
  if (status === 'completed') return '已完成'
  if (status === 'partial') return '部分完成'
  if (status === 'failed') return '失败'
  return '已取消'
}

function dryRunStatusLabel(status: LocalAutomationDryRunItemStatus) {
  if (status === 'resolved') return '目录候选'
  if (status === 'ambiguous') return '目录候选待确认'
  return '等待本机确认'
}

function statusClass(status: LocalAutomationPlanStatus | LocalAutomationRun['status'] | LocalAutomationDeviceStatus) {
  if (status === 'completed' || status === 'online' || status === 'active') return 'success'
  if (status === 'failed' || status === 'error' || status === 'partial' || status === 'revoked') return 'error'
  if (status === 'queued' || status === 'claimed' || status === 'running' || status === 'busy') return 'running'
  return ''
}

function formatTime(value: string | null | undefined) {
  if (!value) return '未记录'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function defaultRecipeDraft(recipeType: LocalAutomationRecipeKind = 'apple_music_playlist'): LocalAutomationRecipeDraft {
  return {
    name: recipeType === 'apple_music_queue' ? 'Apple Music 托管播放列表' : 'Apple Music 播放列表',
    recipeType,
    definition: defaultRecipeDefinition(recipeType),
    enabled: true,
  }
}

function recipeToDraft(recipe: LocalAutomationRecipe): LocalAutomationRecipeDraft {
  return {
    name: recipeLabel(recipe),
    recipeType: recipeType(recipe),
    definition: recipeDefinition(recipe),
    enabled: recipe.enabled,
  }
}

function dryRunItems(plan: LocalAutomationPlan) {
  return plan.preview
}

function summaryText(plan: LocalAutomationPlan) {
  const summary = plan.previewSummary
  return `${summary.resolved} 首目录候选 · ${summary.ambiguous} 首目录候选待确认 · ${summary.unresolved} 首待本机确认`
}

function planTracks(plan: LocalAutomationPlan) {
  return plan.input.tracks
}

function planLabel(plan: LocalAutomationPlan) {
  const tracks = planTracks(plan)
  if (tracks.length === 1) return `${tracks[0]?.artist ? `${tracks[0].artist} · ` : ''}${tracks[0]?.title || 'Apple Music 计划'}`
  return tracks.length ? `Apple Music ${tracks.length} 首歌曲` : 'Apple Music 计划'
}

function targetLabel(target: LocalAutomationAppleMusicTarget | null | undefined) {
  if (!target) return '蓍蔡受管播放列表'
  return target.playlistName.trim() ? `蓍蔡受管播放列表 · ${target.playlistName.trim()}` : '蓍蔡受管播放列表'
}

function previewItemIcon(status: LocalAutomationDryRunItemStatus) {
  if (status === 'resolved') return <CircleCheck size={16} aria-hidden="true" />
  if (status === 'ambiguous') return <CircleAlert size={16} aria-hidden="true" />
  return <CircleDashed size={16} aria-hidden="true" />
}

// 中文注释：面板只编辑受限配方和计划；本机 agent 的配对、能力校验、执行租约与审计全部留在容器和服务端。
export function LocalAutomationPanel({
  busy,
  devices,
  draft,
  pairing,
  plans,
  recipes,
  runs,
  statusOk,
  onApprovePlan,
  onCancelRun,
  onCopyText,
  onCreatePairing,
  onCreatePlan,
  onCreateRecipe,
  onDeleteRecipe,
  onDraftChange,
  onRefresh,
  onRevokeDevice,
  onUpdateRecipe,
}: LocalAutomationPanelProps) {
  const [view, setView] = useState<LocalAutomationPanelView>('plans')
  const [selectedPlanId, setSelectedPlanId] = useState('')
  const [recipeEditor, setRecipeEditor] = useState<{ recipe: LocalAutomationRecipe | null; draft: LocalAutomationRecipeDraft } | null>(null)
  const [pairingDraft, setPairingDraft] = useState<LocalAutomationPairingDraft>({
    deviceLabel: 'Mac 本机 Connector',
    platform: 'macos',
    capabilities: ['apple_music_catalog', 'apple_music_playlist'],
    expiresInMinutes: 10,
  })
  const [actionBusy, setActionBusy] = useState(false)
  const [message, setMessage] = useState('')

  const selectedRecipe = recipes.find((recipe) => localAutomationIdKey(recipe.id) === localAutomationIdKey(draft.recipeId)) ?? recipes[0] ?? null
  const selectedDevice = devices.find((device) => localAutomationIdKey(device.id) === localAutomationIdKey(draft.deviceId)) ?? devices[0] ?? null
  const effectiveDraft = useMemo<LocalAutomationPlanDraft>(() => ({
    ...createLocalAutomationPlanDraft(selectedRecipe?.id ?? null, selectedDevice?.id ?? null),
    ...draft,
    recipeId: selectedRecipe?.id ?? null,
    deviceId: selectedDevice?.id ?? null,
    target: { ...createLocalAutomationPlanDraft().target, ...draft.target },
  }), [draft, selectedDevice?.id, selectedRecipe?.id])
  const selectedPlan = plans.find((plan) => localAutomationIdKey(plan.id) === selectedPlanId) ?? plans[0] ?? null
  const sortedPlans = useMemo(() => [...plans].sort((left, right) => String(right.createdAt ?? '').localeCompare(String(left.createdAt ?? ''))), [plans])
  const sortedRuns = useMemo(() => [...runs].sort((left, right) => String(right.updatedAt ?? '').localeCompare(String(left.updatedAt ?? ''))), [runs])
  const onlineDeviceCount = devices.filter((device) => device.status === 'online' || device.status === 'busy' || device.status === 'active').length
  const disabled = busy || actionBusy || !statusOk
  const recipeAvailable = Boolean(selectedRecipe?.enabled)
  const planReady = Boolean(effectiveDraft.recipeId && effectiveDraft.deviceId && effectiveDraft.songText.trim() && recipeAvailable)
  const selectedDeviceAvailable = selectedDevice?.status === 'online' || selectedDevice?.status === 'busy' || selectedDevice?.status === 'active'

  async function runAction(action: () => void | Promise<unknown>, successMessage?: string) {
    setActionBusy(true)
    setMessage('')
    try {
      await action()
      if (successMessage) setMessage(successMessage)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作未完成')
    } finally {
      setActionBusy(false)
    }
  }

  function updateDraft(patch: Partial<LocalAutomationPlanDraft>) {
    onDraftChange({
      ...effectiveDraft,
      ...patch,
      target: patch.target ?? effectiveDraft.target,
    })
  }

  function selectRecipe(value: string) {
    const nextRecipe = recipes.find((recipe) => localAutomationIdKey(recipe.id) === value)
    if (!nextRecipe) return
    updateDraft({
      recipeId: nextRecipe.id,
    })
  }

  async function createPlan() {
    if (!planReady) {
      setMessage(recipeAvailable ? '请选择配方和在线设备，并至少填写一首歌曲。' : '请选择一个已启用的配方。')
      return
    }
    if (!selectedDeviceAvailable) {
      setMessage('所选设备当前不可用，请刷新设备状态后重试。')
      return
    }
    await runAction(() => onCreatePlan({
      ...effectiveDraft,
      songText: effectiveDraft.songText.trim(),
      target: {
        ...effectiveDraft.target,
        playlistName: effectiveDraft.target.playlistName.trim(),
      },
    }), '计划已创建；批准后会在配对 Mac 的本机 Music 资料库中解析歌曲。')
  }

  function startRecipeEditor(recipe: LocalAutomationRecipe | null) {
    setRecipeEditor({ recipe, draft: recipe ? recipeToDraft(recipe) : defaultRecipeDraft() })
    setMessage('')
  }

  async function saveRecipe() {
    if (!recipeEditor) return
    const nextDraft = { ...recipeEditor.draft, name: recipeEditor.draft.name.trim() }
    if (!nextDraft.name) {
      setMessage('请填写配方名称。')
      return
    }
    await runAction(async () => {
      if (recipeEditor.recipe) await onUpdateRecipe(recipeEditor.recipe, nextDraft)
      else await onCreateRecipe(nextDraft)
      setRecipeEditor(null)
    }, recipeEditor.recipe ? '配方已更新。' : '配方已创建。')
  }

  return (
    <section className="system-settings-card automation-center local-automation-panel" aria-busy={actionBusy || undefined}>
      <div className="system-settings-card-head automation-center-head">
        <div>
          <span className="eyebrow">本机自动化</span>
          <strong>脚本中心</strong>
          <small>受控配方 · {onlineDeviceCount} 台可用设备 · {plans.filter((plan) => isLocalAutomationPlanActive(plan.status)).length} 个执行中计划</small>
        </div>
        <div className="button-row">
          <NativeIconButton
            icon={<RefreshCw size={16} />}
            label="刷新脚本中心"
            onClick={() => void runAction(onRefresh, '状态已刷新。')}
            disabled={disabled}
          />
        </div>
      </div>

      <div className="toolbar local-automation-toolbar">
        <NativeSegmentedControl<LocalAutomationPanelView>
          className="local-automation-tabs"
          label="脚本中心视图"
          onChange={setView}
          options={viewOptions}
          value={view}
        />
        <div className="stat-strip" aria-label="脚本中心摘要">
          <span>{recipes.length} 个配方</span>
          <span>{devices.length} 台设备</span>
          <span>{runs.filter((run) => isLocalAutomationRunActive(run.status)).length} 个运行中</span>
        </div>
      </div>

      {message ? <div className="notice local-automation-notice" role="status"><span>{message}</span></div> : null}

      {view === 'plans' ? (
        <div className="automation-task-list local-automation-plan-view">
          <div className="automation-task-row local-automation-plan-composer">
            <div className="automation-task-main">
              <div className="button-row local-automation-row-title">
                <Music2 size={18} aria-hidden="true" />
                <div>
                  <strong>新建 Apple Music 计划</strong>
                  <small>先确认待本机解析的歌曲清单，批准后才会发送到已配对设备。</small>
                </div>
              </div>
              <label className="wide">
                <span>歌曲清单</span>
                <NativeTextArea
                  disabled={disabled}
                  onChange={(event) => updateDraft({ songText: event.target.value })}
                  placeholder={'每行一首，最多 100 首。例如：\nDaft Punk - Get Lucky\n或使用制表符分列：Daft Punk\tGet Lucky\tRandom Access Memories'}
                  rows={5}
                  value={effectiveDraft.songText}
                />
                <small>同名歌曲时可在第三列填写专辑名，协助本机 Music 资料库消歧。</small>
              </label>
            </div>

            <div className="automation-task-controls">
              <NativeSelectField<string>
                disabled={disabled || !recipes.length}
                label="执行配方"
                onChange={selectRecipe}
                options={recipes.length ? recipes.map((recipe) => ({ value: localAutomationIdKey(recipe.id), label: recipeLabel(recipe) })) : [{ value: '', label: '尚无配方' }]}
                value={localAutomationIdKey(effectiveDraft.recipeId)}
              />
              <NativeSelectField<string>
                disabled={disabled || !devices.length}
                label="目标设备"
                onChange={(value) => {
                  const device = devices.find((candidate) => localAutomationIdKey(candidate.id) === value)
                  if (device) updateDraft({ deviceId: device.id })
                }}
                options={devices.length ? devices.map((device) => ({ value: localAutomationIdKey(device.id), label: `${deviceLabel(device)} · ${deviceStatusLabel(device.status)}` })) : [{ value: '', label: '尚无已配对设备' }]}
                value={localAutomationIdKey(effectiveDraft.deviceId)}
              />
              <div className="automation-task-note wide"><ShieldCheck size={14} />目标：蓍蔡受管播放列表</div>
              <small className="automation-task-note">当前队列不提供公开、稳定的写入接口；执行结果会写入独立的受管播放列表。</small>
              <NativeButton
                className="native-action-button primary"
                disabled={disabled || !planReady || !selectedDeviceAvailable}
                leadingIcon={<ListMusic size={16} />}
                onClick={() => void createPlan()}
              >
                生成待批准计划
              </NativeButton>
            </div>
          </div>

          {sortedPlans.length ? (
            <NativeList className="local-automation-plan-list" aria-label="本机自动化计划">
              {sortedPlans.map((plan) => {
                const planDevice = devices.find((device) => localAutomationIdKey(device.id) === localAutomationIdKey(plan.deviceId))
                const planRecipe = plan.recipe ?? recipes.find((recipe) => localAutomationIdKey(recipe.id) === localAutomationIdKey(plan.recipeId))
                const selected = localAutomationIdKey(plan.id) === localAutomationIdKey(selectedPlan?.id)
                return (
                  <NativeListRow className="automation-task-row local-automation-plan-row" key={localAutomationIdKey(plan.id)} selected={selected}>
                    <div className="automation-task-main">
                      <div className="button-row local-automation-row-title">
                        <Music2 size={17} aria-hidden="true" />
                        <div>
                          <strong>{planLabel(plan)}</strong>
                          <small>{planRecipe ? recipeLabel(planRecipe) : '已删除配方'} · {planDevice ? deviceLabel(planDevice) : '未知设备'} · {targetLabel(plan.input.target)}</small>
                        </div>
                      </div>
                      <span className={`automation-task-status ${statusClass(plan.status)}`}>{planStatusLabel(plan.status)} · {summaryText(plan)}</span>
                      {plan.statusMessage ? <small>{plan.statusMessage}</small> : null}
                    </div>
                    <div className="automation-task-controls">
                      <span className="automation-task-note"><Clock3 size={14} />创建于 {formatTime(plan.createdAt)}</span>
                      <div className="button-row">
                        <NativeButton className="native-action-button compact" disabled={disabled} leadingIcon={<ListMusic size={15} />} onClick={() => setSelectedPlanId(localAutomationIdKey(plan.id))}>
                          查看计划
                        </NativeButton>
                        {isPlanApprovable(plan.status) ? (
                          <NativeButton className="native-action-button primary compact" disabled={disabled} leadingIcon={<ShieldCheck size={15} />} onClick={() => void runAction(() => onApprovePlan(plan), '计划已批准并进入设备任务队列。')}>
                            批准执行
                          </NativeButton>
                        ) : null}
                      </div>
                    </div>
                  </NativeListRow>
                )
              })}
            </NativeList>
          ) : (
            <NativeEmptyState
              description="创建计划后会显示待本机 Music 资料库解析的歌曲清单。"
              icon={<ListMusic size={22} />}
              title="还没有计划"
            />
          )}

          {selectedPlan ? <PlanPreview plan={selectedPlan} /> : null}
        </div>
      ) : null}

      {view === 'recipes' ? (
        <div className="automation-task-list local-automation-recipe-view">
          <div className="toolbar">
            <strong>允许的配方</strong>
            <NativeButton className="native-action-button" disabled={disabled} leadingIcon={<Plus size={16} />} onClick={() => startRecipeEditor(null)}>
              新建配方
            </NativeButton>
          </div>

          {recipeEditor ? (
            <div className="automation-task-row local-automation-recipe-editor">
              <div className="automation-task-main">
                <div className="button-row local-automation-row-title">
                  <Bot size={18} aria-hidden="true" />
                  <div><strong>{recipeEditor.recipe ? '编辑配方' : '新建配方'}</strong><small>配方只描述受管播放列表的允许动作；重建仅作用于应用拥有的列表。</small></div>
                </div>
                <label>
                  <span>名称</span>
                  <NativeTextField disabled={disabled} onChange={(event) => setRecipeEditor((current) => current ? { ...current, draft: { ...current.draft, name: event.target.value } } : current)} value={recipeEditor.draft.name} />
                </label>
              </div>
              <div className="automation-task-controls">
                <NativeSelectField<LocalAutomationRecipeKind>
                  disabled={disabled}
                  label="配方类型"
                  onChange={(recipeType) => setRecipeEditor((current) => current ? {
                    ...current,
                    draft: {
                      ...current.draft,
                      recipeType,
                      definition: defaultRecipeDefinition(recipeType),
                    },
                  } : current)}
                  options={recipeKindOptions}
                  value={recipeEditor.draft.recipeType}
                />
                {recipeEditor.draft.recipeType === 'apple_music_queue' ? (
                  <NativeSelectField<'append' | 'replace'>
                    disabled={disabled}
                    label="受管播放列表写入方式"
                    onChange={(queueMode) => setRecipeEditor((current) => current ? {
                      ...current,
                      draft: {
                        ...current.draft,
                        definition: {
                          ...current.draft.definition,
                          queueMode,
                          startPlayback: queueMode === 'replace' ? current.draft.definition.startPlayback : false,
                        },
                      },
                    } : current)}
                    options={queueWriteModeOptions}
                    value={recipeEditor.draft.definition.queueMode ?? 'append'}
                  />
                ) : (
                  <NativeSelectField<'append' | 'create_or_update'>
                    disabled={disabled}
                    label="播放列表写入方式"
                    onChange={(playlistMode) => setRecipeEditor((current) => current ? {
                      ...current,
                      draft: {
                        ...current.draft,
                        definition: {
                          ...current.draft.definition,
                          playlistMode,
                          startPlayback: playlistMode === 'create_or_update' ? current.draft.definition.startPlayback : false,
                        },
                      },
                    } : current)}
                    options={playlistWriteModeOptions}
                    value={recipeEditor.draft.definition.playlistMode ?? 'create_or_update'}
                  />
                )}
                <NativeSwitch checked={recipeEditor.draft.enabled} disabled={disabled} label="允许创建计划" onChange={(event) => setRecipeEditor((current) => current ? { ...current, draft: { ...current.draft, enabled: event.target.checked } } : current)} />
                <NativeSwitch
                  checked={recipeEditor.draft.definition.startPlayback}
                  disabled={disabled || (recipeEditor.draft.recipeType === 'apple_music_queue'
                    ? recipeEditor.draft.definition.queueMode !== 'replace'
                    : recipeEditor.draft.definition.playlistMode !== 'create_or_update')}
                  label="写入后开始播放"
                  onChange={(event) => setRecipeEditor((current) => current ? { ...current, draft: { ...current.draft, definition: { ...current.draft.definition, startPlayback: event.target.checked } } } : current)}
                />
                <span className="automation-task-note">开始播放仅适用于重建或创建更新模式。</span>
                <div className="button-row">
                  <NativeButton className="native-action-button" disabled={disabled} leadingIcon={<X size={15} />} onClick={() => setRecipeEditor(null)}>取消</NativeButton>
                  <NativeButton className="native-action-button primary" disabled={disabled} leadingIcon={<Check size={15} />} onClick={() => void saveRecipe()}>保存配方</NativeButton>
                </div>
              </div>
            </div>
          ) : null}

          {recipes.length ? (
            <NativeList className="local-automation-recipe-list" aria-label="本机自动化配方">
              {recipes.map((recipe) => (
                <NativeListRow className="automation-task-row local-automation-recipe-row" key={localAutomationIdKey(recipe.id)}>
                  <div className="automation-task-main">
                    <div className="button-row local-automation-row-title">
                      <Bot size={17} aria-hidden="true" />
                      <div><strong>{recipeLabel(recipe)}</strong><small>{recipeKindLabel(recipeType(recipe))} · 蓍蔡受管播放列表</small></div>
                    </div>
                    <small>{recipeDescription(recipe)}</small>
                    <span className={`automation-task-status ${recipe.enabled ? 'success' : ''}`}>{recipe.enabled ? '可创建计划' : '已停用'} · {recipeWriteModeLabel(recipe)}</span>
                  </div>
                  <div className="automation-task-controls">
                    <span className="automation-task-note">版本 {recipe.revision} · 更新于 {formatTime(recipe.updatedAt)}</span>
                    <div className="button-row">
                      <NativeButton className="native-action-button compact" disabled={disabled || !recipe.enabled} leadingIcon={<Music2 size={15} />} onClick={() => { updateDraft({ recipeId: recipe.id }); setView('plans') }}>使用</NativeButton>
                      <NativeIconButton disabled={disabled} icon={<Bot size={15} />} label={`编辑配方：${recipeLabel(recipe)}`} onClick={() => startRecipeEditor(recipe)} />
                      <NativeIconButton disabled={disabled} icon={<Trash2 size={15} />} label={`删除配方：${recipeLabel(recipe)}`} onClick={() => void runAction(() => onDeleteRecipe(recipe), '配方已删除。')} variant="danger" />
                    </div>
                  </div>
                </NativeListRow>
              ))}
            </NativeList>
          ) : (
            <NativeEmptyState action={<NativeButton className="native-action-button primary" leadingIcon={<Plus size={16} />} onClick={() => startRecipeEditor(null)}>新建配方</NativeButton>} description="创建一个受控 Apple Music 配方后即可生成计划。" icon={<Bot size={22} />} title="还没有可用配方" />
          )}
        </div>
      ) : null}

      {view === 'devices' ? (
        <div className="automation-task-list local-automation-device-view">
          <div className="toolbar">
            <strong>已配对设备</strong>
            <NativeButton className="native-action-button" disabled={disabled || Boolean(pairing) || !pairingDraft.deviceLabel.trim()} leadingIcon={<Laptop size={16} />} onClick={() => void runAction(() => onCreatePairing({ ...pairingDraft, deviceLabel: pairingDraft.deviceLabel.trim() }), '已生成新的设备配对码。')}>
              生成配对码
            </NativeButton>
          </div>
          <div className="automation-task-row local-automation-pairing-request">
            <div className="automation-task-main">
              <div className="button-row local-automation-row-title"><Laptop size={18} aria-hidden="true" /><div><strong>配对 macOS Connector</strong><small>仅授予本机 Music 资料库匹配和受管播放列表能力。</small></div></div>
              <label><span>设备名称</span><NativeTextField disabled={disabled || Boolean(pairing)} onChange={(event) => setPairingDraft((current) => ({ ...current, deviceLabel: event.target.value }))} value={pairingDraft.deviceLabel} /></label>
            </div>
            <div className="automation-task-controls">
              <label><span>配对码有效期（分钟）</span><NativeTextField disabled={disabled || Boolean(pairing)} max={30} min={1} onChange={(event) => setPairingDraft((current) => ({ ...current, expiresInMinutes: Math.max(1, Math.min(30, Number(event.target.value) || 10)) }))} type="number" value={pairingDraft.expiresInMinutes} /></label>
              <span className="automation-task-note">macOS · 本机 Music 资料库匹配 · 受管播放列表</span>
            </div>
          </div>
          {pairing ? (
            <div className="automation-task-row local-automation-pairing-row">
              <div className="automation-task-main">
                <div className="button-row local-automation-row-title"><ShieldCheck size={18} aria-hidden="true" /><div><strong>等待设备配对</strong><small>在本机 Connector 中同时输入配对编号和配对码后，设备会出现在下方列表。</small></div></div>
                <span className="automation-task-status running">有效至 {formatTime(pairing.pairing.expiresAt)}</span>
              </div>
              <div className="automation-task-controls">
                <label className="wide"><span>配对编号</span><NativeTextField readOnly value={pairing.pairing.id} /></label>
                <label className="wide"><span>配对码</span><NativeTextField readOnly value={pairing.pairingCode} /></label>
                <div className="button-row">
                  {onCopyText ? <NativeButton className="native-action-button compact" leadingIcon={<Copy size={15} />} onClick={() => void runAction(() => onCopyText(pairing.pairing.id), '配对编号已复制。')}>复制编号</NativeButton> : null}
                  {onCopyText ? <NativeButton className="native-action-button compact" leadingIcon={<Copy size={15} />} onClick={() => void runAction(() => onCopyText(pairing.pairingCode), '配对码已复制。')}>复制配对码</NativeButton> : null}
                </div>
              </div>
            </div>
          ) : null}

          {devices.length ? (
            <NativeList className="local-automation-device-list" aria-label="已配对本机设备">
              {devices.map((device) => (
                <NativeListRow className="automation-task-row local-automation-device-row" key={localAutomationIdKey(device.id)}>
                  <div className="automation-task-main">
                    <div className="button-row local-automation-row-title"><Laptop size={17} aria-hidden="true" /><div><strong>{deviceLabel(device)}</strong><small>{device.platform === 'macos' ? 'macOS' : device.platform} · {device.agentVersion ? `Connector ${device.agentVersion}` : 'Connector 版本未知'}</small></div></div>
                    <span className={`automation-task-status ${statusClass(device.status)}`}>{deviceStatusLabel(device.status)} · 上次连接 {formatTime(device.lastSeenAt)}</span>
                  </div>
                  <div className="automation-task-controls">
                    <span className="automation-task-note">{device.capabilities.length ? device.capabilities.map(capabilityLabel).join(' · ') : '尚未报告可用能力'}</span>
                    <div className="button-row">
                      <NativeButton className="native-action-button compact" disabled={disabled || device.status !== 'active'} leadingIcon={<Music2 size={15} />} onClick={() => { updateDraft({ deviceId: device.id }); setView('plans') }}>用于计划</NativeButton>
                      <NativeButton className="native-action-button danger-text compact" disabled={disabled || device.status === 'revoked'} leadingIcon={<ShieldOff size={15} />} onClick={() => void runAction(() => onRevokeDevice(device), '设备已撤销，待执行任务已取消。')}>撤销设备</NativeButton>
                    </div>
                  </div>
                </NativeListRow>
              ))}
            </NativeList>
          ) : (
            <NativeEmptyState action={<NativeButton className="native-action-button primary" disabled={disabled || Boolean(pairing) || !pairingDraft.deviceLabel.trim()} leadingIcon={<Laptop size={16} />} onClick={() => void runAction(() => onCreatePairing({ ...pairingDraft, deviceLabel: pairingDraft.deviceLabel.trim() }), '已生成新的设备配对码。')}>生成配对码</NativeButton>} description="设备必须完成配对和 Apple Music 授权后才能接收计划。" icon={<Laptop size={22} />} title="还没有已配对设备" />
          )}
        </div>
      ) : null}

      {view === 'runs' ? (
        <div className="automation-task-list local-automation-run-view">
          {sortedRuns.length ? (
            <NativeList className="local-automation-run-list" aria-label="本机自动化运行记录">
              {sortedRuns.map((run) => {
                const plan = plans.find((candidate) => localAutomationIdKey(candidate.id) === localAutomationIdKey(run.planId))
                const device = devices.find((candidate) => localAutomationIdKey(candidate.id) === localAutomationIdKey(run.deviceId))
                const itemResults = run.job?.itemResults ?? []
                const totalItemCount = itemResults.length || (plan ? planTracks(plan).length : 0)
                const completedItemCount = itemResults.length
                const progress = totalItemCount > 0 ? completedItemCount / totalItemCount : undefined
                return (
                  <NativeListRow className="automation-task-row local-automation-run-row" key={localAutomationIdKey(run.id)}>
                    <div className="automation-task-main">
                      <div className="button-row local-automation-row-title"><Play size={17} aria-hidden="true" /><div><strong>{plan ? planLabel(plan) : '已删除计划'}</strong><small>{device ? deviceLabel(device) : '未知设备'} · 开始于 {formatTime(run.job?.claimedAt ?? run.createdAt)}</small></div></div>
                      <span className={`automation-task-status ${statusClass(run.status)}`}>{runStatusLabel(run.status)}{totalItemCount ? ` · ${completedItemCount}/${totalItemCount} 首` : ''}</span>
                      {isLocalAutomationRunActive(run.status) ? <NativeProgressBar aria-label={`${plan ? planLabel(plan) : '计划'} 执行进度`} value={progress} /> : null}
                      {run.statusMessage || run.job?.statusMessage ? <small>{run.statusMessage || run.job?.statusMessage}</small> : null}
                    </div>
                    <div className="automation-task-controls">
                      <span className="automation-task-note">结束于 {formatTime(run.completedAt)}</span>
                      {isLocalAutomationRunActive(run.status) ? <NativeButton className="native-action-button danger-text compact" disabled={disabled} leadingIcon={<X size={15} />} onClick={() => void runAction(() => onCancelRun(run), '已请求取消该运行。')}>取消运行</NativeButton> : null}
                    </div>
                  </NativeListRow>
                )
              })}
            </NativeList>
          ) : <NativeEmptyState description="已批准的计划由设备领取后会在这里显示执行进度和结果。" icon={<Play size={22} />} title="还没有运行记录" />}
        </div>
      ) : null}
    </section>
  )
}

function PlanPreview({ plan }: { plan: LocalAutomationPlan }) {
  const items = dryRunItems(plan)
  const summary = plan.previewSummary
  const previewRunning = plan.status === 'draft' && plan.dryRun && !items.length
  const candidateCount = summary.resolved
  const pendingCount = summary.unresolved
  return (
    <section className="local-automation-preview" aria-label="本机 Music 解析清单">
      <div className="toolbar">
        <div>
          <strong>本机解析清单</strong>
          <small>{previewRunning ? '等待本机 Music 资料库解析' : summaryText(plan)}</small>
        </div>
        {previewRunning ? <CircleDashed size={17} aria-label="等待本机解析" /> : null}
      </div>
      {summary ? (
        <div className="stat-strip" aria-label="本机解析统计">
          <span>{candidateCount} 首目录候选</span>
          <span>{summary.ambiguous} 首目录候选待确认</span>
          <span>{pendingCount} 首待本机确认</span>
        </div>
      ) : null}
      {items.length ? (
        <NativeList className="local-automation-preview-list" aria-label="歌曲解析项">
          {items.map((item) => <PreviewItem item={item} key={String(item.sourceIndex)} />)}
        </NativeList>
      ) : <NativeEmptyState description={plan.statusMessage || '计划创建后会显示每首歌曲等待本机解析的状态。'} icon={<Music2 size={20} />} title="尚无解析结果" />}
    </section>
  )
}

function PreviewItem({ item }: { item: LocalAutomationDryRunItem }) {
  return (
    <NativeListRow className="local-automation-preview-row">
      <div className="button-row local-automation-row-title">
        {previewItemIcon(item.status)}
        <div>
          <strong>{item.title || '未命名歌曲'}</strong>
          <small>{[item.artist, item.album].filter(Boolean).join(' · ')}</small>
        </div>
      </div>
      <div className="local-automation-preview-meta">
        <span className={`automation-task-status ${item.status === 'ambiguous' ? 'running' : ''}`}>{dryRunStatusLabel(item.status)}</span>
        {item.message ? <small>{item.message}</small> : null}
        {item.status === 'ambiguous' && item.candidates.length ? <small>{item.candidates.slice(0, 3).map((candidateItem) => `${candidateItem.title || '未命名歌曲'} · ${candidateItem.artist || '未知歌手'}`).join(' / ')}</small> : null}
      </div>
    </NativeListRow>
  )
}
