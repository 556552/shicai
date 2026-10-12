const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)'

export type ResolvedColorScheme = 'light' | 'dark'

/**
 * 生效配色的唯一判定：手动主题（documentElement 的 data-theme）优先于系统偏好。
 *
 * 自带配色的渲染器（代码高亮、Mermaid）必须走这里。只看 prefers-color-scheme 的话，用户在系统深色下
 * 把应用手动切成浅色时，白底正文里会嵌进深色代码块——首帧主题脚本和 data-theme 覆盖做的所有努力都会
 * 在这些渲染器上失效。
 */
export function resolvedColorSchemeSnapshot(): ResolvedColorScheme {
  if (typeof document !== 'undefined') {
    const explicitTheme = document.documentElement.dataset.theme
    if (explicitTheme === 'dark' || explicitTheme === 'light') return explicitTheme
  }
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(DARK_SCHEME_QUERY).matches
    ? 'dark'
    : 'light'
}

/** 同时订阅系统偏好与手动主题；两者任一变化都要重新出图。 */
export function subscribeResolvedColorScheme(onChange: () => void) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined
  const query = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_SCHEME_QUERY) : null
  query?.addEventListener('change', onChange)
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(onChange) : null
  observer?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-appearance-revision'] })
  return () => {
    query?.removeEventListener('change', onChange)
    observer?.disconnect()
  }
}
