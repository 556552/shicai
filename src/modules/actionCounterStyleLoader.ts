import '../styles/apple-action-counter.css'

/**
 * 点击计数器样式的懒加载载体。
 *
 * 计数器组件本身已 lazy()，整表进首屏会占掉约 5KB gzip，而顶栏预算几乎没有余量。
 * 轨道布局留在 apple-shell.css，避免计时器在计数器 chunk 到达前被挤扁。
 * 顶栏在空闲时预热这一 chunk，与 printStyleLoader 同一条路径。
 */
export function actionCounterStylesLoaded() {
  return true
}