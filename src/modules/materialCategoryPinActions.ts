import type { NoticeSetter } from './a11yStatus'
import { normalizePinnedMaterialCategoryIds } from '../../shared/materialCategoryPins.mjs'
import type { AppSettings } from './appSupport'

type CategoryPinActionsOptions = {
  categories: Array<{ id: number }>
  ids: unknown
  saveSettingsInOrder: (partial: Partial<AppSettings>) => Promise<unknown>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: NoticeSetter
  statusOk: boolean
}

/** 分类置顶复用数据库设置队列；保存失败由动作入口反馈，不提前改变展示顺序。 */
export function createMaterialCategoryPinActions({
  categories, ids, saveSettingsInOrder, runAction, setNotice, statusOk,
}: CategoryPinActionsOptions) {
  async function toggle(categoryId: number) {
    if (!statusOk) return false
    const liveIds = new Set(categories.map((category) => category.id))
    if (!liveIds.has(categoryId)) return false
    const current = normalizePinnedMaterialCategoryIds(ids).filter((id) => liveIds.has(id))
    const pinned = current.includes(categoryId)
    const next = pinned ? current.filter((id) => id !== categoryId) : [...current, categoryId]
    return runAction(async () => {
      await saveSettingsInOrder({ pinnedMaterialCategoryIds: next })
      setNotice(pinned ? '已取消分类置顶' : '分类已置顶', 'status')
    })
  }

  async function remove(categoryId: number) {
    const current = normalizePinnedMaterialCategoryIds(ids)
    if (!current.includes(categoryId)) return
    await saveSettingsInOrder({ pinnedMaterialCategoryIds: current.filter((id) => id !== categoryId) })
  }

  return { toggle, remove }
}