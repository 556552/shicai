import { useSyncExternalStore } from 'react'

// 与 apple-category-outline.css 一致：窄屏和横屏手机使用逐层目录，宽屏触控保留树形目录。
export const CATEGORY_OUTLINE_MOBILE_QUERY = '(max-width: 780px), (max-width: 1023px) and (max-height: 520px)'
let media: MediaQueryList | undefined

function getMedia() {
  if (typeof window === 'undefined') return undefined
  return media ??= window.matchMedia(CATEGORY_OUTLINE_MOBILE_QUERY)
}

function subscribe(onChange: () => void) {
  const query = getMedia()
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

/** 只订阅断点变化；普通窗口缩放不触发目录重新渲染。 */
export function useCategoryOutlineMobile() {
  return useSyncExternalStore(subscribe, () => getMedia()?.matches ?? false, () => false)
}