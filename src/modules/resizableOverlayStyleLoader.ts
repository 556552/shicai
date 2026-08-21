import '../styles/apple-resizable-overlay.css'

/**
 * 可拖缩放弹层样式的懒加载载体。
 *
 * 拖拽柄和最大化铺满只在打开素材详情后才需要，不能写进 apple-system.css：
 * 业务首屏 CSS gzip 预算只剩数百字节。后续其它工作台弹层要复用同一套壳，也只从这里引入。
 */
export function resizableOverlayStylesLoaded() {
  return true
}
