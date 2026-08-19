import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { subscribeServerChanges, CHANGE_EVENTS_FALLBACK_POLL_MS } from '../serverEvents'
import { errorMessage } from './appSupport'
import { localAutomationBackend } from './backendHooks'
import { createVisibleFallbackCoordinator } from './useAppResourceRefresh'
import {
  createLocalAutomationPlanDraft,
  type LocalAutomationPairingDraft,
  type LocalAutomationPairingResult,
  type LocalAutomationDevice,
  type LocalAutomationPlan,
  type LocalAutomationPlanDraft,
  type LocalAutomationRecipe,
  type LocalAutomationRecipeDraft,
  type LocalAutomationRun,
  type LocalAutomationState,
  type LocalAutomationTrackInput,
} from './localAutomationTypes'

const EMPTY_STATE: LocalAutomationState = {
  recipes: [],
  devices: [],
  plans: [],
  runs: [],
}

type PendingLocalAutomationPairing = LocalAutomationPairingResult & {
  createdAt: string
}

export class LocalAutomationTrackParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LocalAutomationTrackParseError'
  }
}

/**
 * The input format is deliberately narrow so that a plan has explicit artist
 * and title fields before it is approved for the local device.
 */
export function parseLocalAutomationTracks(value: string): LocalAutomationTrackInput[] {
  const tracks: LocalAutomationTrackInput[] = []
  const lines = value.split(/\r?\n/)
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim()
    if (!line) continue
    const columns = line.split('\t').map((part) => part.trim())
    const separator = columns.length >= 2 ? null : line.match(/^(.+?)\s+(?:-|–|—)\s+(.+)$/)
    const artist = columns.length >= 2 ? columns[0] : separator?.[1]?.trim()
    const title = columns.length >= 2 ? columns[1] : separator?.[2]?.trim()
    const album = columns.length >= 3 ? columns[2] : ''
    if (!artist || !title) {
      throw new LocalAutomationTrackParseError(`第 ${index + 1} 行请使用“歌手 - 歌曲名”或制表符分列格式`)
    }
    if (artist.length > 160 || title.length > 160 || album.length > 160) {
      throw new LocalAutomationTrackParseError(`第 ${index + 1} 行的歌曲信息过长`)
    }
    tracks.push({ artist, title, ...(album ? { album } : {}) })
  }
  if (!tracks.length) throw new LocalAutomationTrackParseError('至少输入一首歌曲')
  if (tracks.length > 100) throw new LocalAutomationTrackParseError('单个计划最多包含 100 首歌曲')
  return tracks
}

function normalizeState(value: LocalAutomationState | null | undefined): LocalAutomationState {
  if (!value || typeof value !== 'object') return EMPTY_STATE
  return {
    recipes: Array.isArray(value.recipes) ? value.recipes : [],
    devices: Array.isArray(value.devices) ? value.devices : [],
    plans: Array.isArray(value.plans) ? value.plans : [],
    runs: Array.isArray(value.runs) ? value.runs : [],
  }
}

function pairingHasExpired(pairing: LocalAutomationPairingResult) {
  const expiresAt = Date.parse(pairing.pairing.expiresAt ?? '')
  return Number.isFinite(expiresAt) && expiresAt <= Date.now()
}

function pairingLooksClaimed(pairing: PendingLocalAutomationPairing, state: LocalAutomationState) {
  const createdAt = Date.parse(pairing.createdAt)
  if (!Number.isFinite(createdAt)) return false
  return state.devices.some((device) => {
    const pairedAt = Date.parse(device.pairedAt ?? '')
    return Number.isFinite(pairedAt) && pairedAt >= createdAt
  })
}

async function copyText(value: string) {
  if (!value) return
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.append(textarea)
  textarea.select()
  const copied = document.execCommand('copy')
  textarea.remove()
  if (!copied) throw new Error('浏览器未授予剪贴板权限')
}

export type LocalAutomationCenterOptions = {
  active: boolean
  statusOk: boolean
  onNotify: (message: string) => void
}

export function useLocalAutomationCenter({ active, statusOk, onNotify }: LocalAutomationCenterOptions) {
  const [state, setState] = useState<LocalAutomationState>(EMPTY_STATE)
  const [draft, setDraft] = useState<LocalAutomationPlanDraft>(createLocalAutomationPlanDraft)
  const [pairing, setPairing] = useState<PendingLocalAutomationPairing | null>(null)
  const [busy, setBusy] = useState(false)
  const mountedRef = useRef(true)

  useEffect(() => () => { mountedRef.current = false }, [])

  const refresh = useCallback(async () => {
    const loaded = normalizeState(await localAutomationBackend.loadState())
    if (!mountedRef.current) return loaded
    setState(loaded)
    setPairing((current) => {
      if (!current || pairingHasExpired(current) || pairingLooksClaimed(current, loaded)) return null
      return current
    })
    return loaded
  }, [])

  const runMutation = useCallback(async <T,>(work: () => Promise<T>, successMessage: string) => {
    setBusy(true)
    try {
      const result = await work()
      await refresh()
      onNotify(successMessage)
      return result
    } catch (error) {
      onNotify(`本机自动化操作失败：${errorMessage(error)}`)
      throw error
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }, [onNotify, refresh])

  useEffect(() => {
    if (!active || !statusOk) return
    let cancelled = false
    void refresh().catch((error) => {
      if (!cancelled) onNotify(`本机自动化状态加载失败：${errorMessage(error)}`)
    })
    const unsubscribe = subscribeServerChanges(['local-automation'], () => {
      void refresh().catch(() => undefined)
    })
    // 中文注释：兜底轮询只在页面可见时发请求，后台标签页跳过并在切回前台时补一次，避免长期挂着的窗口空转拉状态。
    const fallbackCoordinator = createVisibleFallbackCoordinator(
      () => document.visibilityState === 'visible',
      () => { void refresh().catch(() => undefined) },
    )
    const timer = window.setInterval(fallbackCoordinator.onTick, CHANGE_EVENTS_FALLBACK_POLL_MS)
    document.addEventListener('visibilitychange', fallbackCoordinator.onVisibilityChange)
    return () => {
      cancelled = true
      unsubscribe()
      document.removeEventListener('visibilitychange', fallbackCoordinator.onVisibilityChange)
      window.clearInterval(timer)
    }
  }, [active, onNotify, refresh, statusOk])

  const createRecipe = useCallback((recipe: LocalAutomationRecipeDraft) => runMutation(
    () => localAutomationBackend.createRecipe(recipe),
    '已保存受限 Apple Music 配方。',
  ), [runMutation])

  const updateRecipe = useCallback((recipe: LocalAutomationRecipe, draftValue: LocalAutomationRecipeDraft) => runMutation(
    () => localAutomationBackend.updateRecipe(recipe.id, {
      ...draftValue,
      ...(recipe.revision ? { expectedRevision: recipe.revision } : {}),
    }),
    '已更新受限 Apple Music 配方。',
  ), [runMutation])

  const deleteRecipe = useCallback((recipe: LocalAutomationRecipe) => runMutation(
    () => localAutomationBackend.deleteRecipe(recipe.id),
    '已停用该自动化配方。',
  ), [runMutation])

  const createPairing = useCallback(async (pairingDraft: LocalAutomationPairingDraft) => {
    setBusy(true)
    try {
      const result = await localAutomationBackend.createPairing(pairingDraft)
      if (mountedRef.current) {
        const createdAt = new Date().toISOString()
        setPairing({
          pairing: result.pairing,
          pairingCode: result.pairingCode,
          createdAt,
        })
      }
      onNotify('已生成一次性设备配对码。')
      return result
    } catch (error) {
      onNotify(`生成设备配对码失败：${errorMessage(error)}`)
      throw error
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }, [onNotify])

  const createPlan = useCallback((draftValue: LocalAutomationPlanDraft) => runMutation(async () => {
    if (draftValue.recipeId === null || draftValue.deviceId === null) {
      throw new LocalAutomationTrackParseError('请选择配方和已配对的设备')
    }
    const tracks = parseLocalAutomationTracks(draftValue.songText)
    const result = await localAutomationBackend.createPlan({
      recipeId: draftValue.recipeId,
      deviceId: draftValue.deviceId,
      tracks,
      target: {
        targetMode: 'managed_playlist',
        playlistName: draftValue.target.playlistName.trim(),
      },
      dryRun: true,
    })
    if (mountedRef.current) {
      setDraft((current) => current === draftValue ? createLocalAutomationPlanDraft(draftValue.recipeId, draftValue.deviceId) : current)
    }
    return result
  }, '已生成待批准的本机 Music 解析计划。'), [runMutation])

  const revokeDevice = useCallback((device: LocalAutomationDevice) => runMutation(
    () => localAutomationBackend.revokeDevice(device.id),
    '设备已撤销，关联的本机自动化任务已取消。',
  ), [runMutation])

  const approvePlan = useCallback((plan: LocalAutomationPlan) => runMutation(
    () => localAutomationBackend.approvePlan(plan.id),
    '计划已批准，正在等待已配对设备领取。',
  ), [runMutation])

  const cancelRun = useCallback((run: LocalAutomationRun) => runMutation(
    () => localAutomationBackend.cancelRun(run.id),
    '已请求取消本机自动化运行。',
  ), [runMutation])

  const copyPairingText = useCallback(async (value: string) => {
    try {
      await copyText(value)
      onNotify('配对码已复制。')
    } catch (error) {
      onNotify(`复制配对码失败：${errorMessage(error)}`)
      throw error
    }
  }, [onNotify])

  return useMemo(() => ({
    ...state,
    busy,
    draft,
    pairing,
    setDraft,
    refresh,
    createRecipe,
    updateRecipe,
    deleteRecipe,
    createPairing,
    createPlan,
    revokeDevice,
    approvePlan,
    cancelRun,
    copyPairingText,
  }), [approvePlan, busy, cancelRun, copyPairingText, createPairing, createPlan, createRecipe, deleteRecipe, draft, pairing, refresh, revokeDevice, state, updateRecipe])
}
