import '../styles/apple-feedback-base.css'

/**
 * 生成意图 / 评估 / 记忆信心面板样式的懒加载载体。
 *
 * 这些面板挂在已 lazy 的生成工作区与记忆对话框上，不该占首屏 CSS。
 * 顶栏角标已拆进 apple-shell.css；完整反馈中心仍用 apple-feedback.css。
 */
export function feedbackPanelStylesLoaded() {
  return true
}