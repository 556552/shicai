/**
 * CSS Custom Highlight API 的能力检测。
 *
 * 单独成一个模块是为了体积：入口处要同步判断「查找按钮该不该出现」，而查找条本身是懒加载的。如果这个
 * 判断从 findInPage.ts 导入，整套检索逻辑就会被静态拉进宿主分包，懒加载也就白做了。
 */
export function supportsTextHighlight() {
  return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function'
}
