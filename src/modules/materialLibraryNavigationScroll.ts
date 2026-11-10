export type MaterialLibraryScrollPosition = { page: number; list: number }

/** 手机由工作区承载整页滚动，桌面保留页壳与素材库列表各自的滚动范围。 */
export function materialLibraryScrollContainer(page: HTMLElement) {
  return getComputedStyle(page).overflowY === 'visible' ? page.closest<HTMLElement>('.workspace') ?? page : page
}

export function readMaterialLibraryScroll(page: HTMLElement | null): MaterialLibraryScrollPosition {
  return {
    page: page ? materialLibraryScrollContainer(page).scrollTop : 0,
    list: page?.querySelector('.material-library-grid')?.scrollTop ?? 0,
  }
}

/** 在布局提交时同步恢复，避免先显示顶部再平滑滚回原阅读位置。 */
export function restoreMaterialLibraryScroll(page: HTMLElement | null, position: MaterialLibraryScrollPosition) {
  if (!page) return
  const container = materialLibraryScrollContainer(page)
  const list = page.querySelector('.material-library-grid')
  container.scrollTo({ top: position.page, behavior: 'instant' })
  list?.scrollTo({ top: position.list, behavior: 'instant' })
}