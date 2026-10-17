import type { Dispatch, SetStateAction } from 'react'
import type { BackgroundAsset, BackgroundAssetPatch } from './backgrounds'
import type { useBackgroundBackend } from './backendHooks'
import type { BackgroundSelection } from './backgroundPreferences'
import { MAX_COMPLEX_IMAGE_BATCH_ITEMS, optimizedImageUpload, validateMaterialImages } from './appSupport'
import { resolveAmbientImagePalette } from './visualIdentity'

export function validateBackgroundUploadFiles(files: File[], maxFiles = MAX_COMPLEX_IMAGE_BATCH_ITEMS) {
  const configuredMax = Math.trunc(Number(maxFiles))
  const safeMaxFiles = Math.min(1_000, Number.isSafeInteger(configuredMax) && configuredMax > 0 ? configuredMax : 1)
  // 允许前部坏文件被过滤后继续补足有效配额，同时限制一次选择对校验和告警内存的占用。
  const inspectionLimit = Math.min(files.length, Math.max(safeMaxFiles, Math.min(1_000, safeMaxFiles * 4)))
  const result = validateMaterialImages(files.slice(0, inspectionLimit))
  const accepted = result.accepted.slice(0, safeMaxFiles)
  const validOverflow = result.accepted.length - accepted.length
  const uninspected = files.length - inspectionLimit
  return {
    accepted,
    warning: [
      result.warning,
      validOverflow > 0 ? `单次最多导入 ${safeMaxFiles} 张，已跳过其余 ${validOverflow} 张有效图片` : '',
      uninspected > 0 ? `为控制校验开销，另有 ${uninspected} 张未检查` : '',
    ].filter(Boolean).join('；'),
  }
}


type BackgroundLibraryActionsContext = {
  backend: Pick<ReturnType<typeof useBackgroundBackend>, 'uploadBackgroundAsset' | 'updateBackgroundAsset' | 'deleteBackgroundAsset'>
  isCurrent: () => boolean
  cancelPendingPick: () => void
  maxUploadFiles: number
  mergeAsset: (asset: BackgroundAsset) => void
  onNotice: (message: string) => void
  refresh: () => Promise<void>
  pickedSeedRef: { current: string }
  saveSelection: (selection: BackgroundSelection | null) => void
  selectionRef: { current: BackgroundSelection | null }
  setAssets: Dispatch<SetStateAction<BackgroundAsset[]>>
  setDetailAsset: Dispatch<SetStateAction<BackgroundAsset | null>>
  setFullscreenBackground: Dispatch<SetStateAction<BackgroundAsset | null>>
}

/** 背景库写入与图片处理均由用户操作触发；本模块只通过动态 import 进入浏览器。 */
export function createBackgroundLibraryActions(context: BackgroundLibraryActionsContext) {
  const { backend, isCurrent, mergeAsset, onNotice, refresh } = context
  return {
    async uploadFiles(files: File[]) {
      if (!isCurrent()) return
      const { accepted, warning } = validateBackgroundUploadFiles(files, context.maxUploadFiles)
      if (warning) onNotice(warning)
      if (!accepted.length) return
      const uploaded: BackgroundAsset[] = []
      for (const file of accepted) {
        if (!isCurrent()) return
        const image = await optimizedImageUpload(file)
        if (!isCurrent()) return
        const palette = await resolveAmbientImagePalette(image.thumbnailDataBase64 || image.dataBase64).catch(() => null)
        if (!isCurrent()) return
        const asset = await backend.uploadBackgroundAsset({
          title: file.name.replace(/\.[^.]+$/, ''), image, palette, motionPreset: 'soft',
        })
        if (!isCurrent()) return
        uploaded.push(asset)
        mergeAsset(asset)
      }
      if (uploaded[0]) context.setFullscreenBackground((current) => current ?? uploaded[0])
      await refresh()
      if (isCurrent()) onNotice(`已导入背景图 ${uploaded.length} 张`)
    },
    async updateAsset(asset: BackgroundAsset, patch: BackgroundAssetPatch) {
      if (!isCurrent()) return
      const updated = await backend.updateBackgroundAsset(asset.id, patch)
      if (!isCurrent()) return
      mergeAsset(updated)
      void refresh()
    },
    async deleteAsset(asset: BackgroundAsset) {
      if (!isCurrent()) return false
      const result = await backend.deleteBackgroundAsset(asset.id)
      if (!isCurrent()) return false
      // 删除完成后先使旧的固定图读取/随机响应失效，避免迟到响应把已删除图片恢复为当前背景。
      context.cancelPendingPick()
      if (context.selectionRef.current?.id === asset.id) context.saveSelection(null)
      context.pickedSeedRef.current = ''
      context.setAssets((current) => current.filter((item) => item.id !== asset.id))
      context.setFullscreenBackground((current) => current?.id === asset.id ? null : current)
      context.setDetailAsset((current) => current?.id === asset.id ? null : current)
      void refresh()
      onNotice(result.message)
      return true
    },
  }
}

export type BackgroundLibraryActions = ReturnType<typeof createBackgroundLibraryActions>