import { loadDeferredModule } from '../ui/deferredModule'

// 预取与弹窗共用局部恢复机制，避免预取失败触发全页刷新。
export const loadFullscreenPresentation = (retry = false) => loadDeferredModule(() =>
  retry ? import('./resultFullscreenDialog?retry') : import('./resultFullscreenDialog'))
export const loadGenerationSourceActions = () => import('./generationSourceActions')
export const loadSystemSettingsDialog = (retry = false) => (retry ? import('./systemSettingsDialog?retry') : import('./systemSettingsDialog'))

export const loadResultView = (retry = false) => (retry ? import('../resultView?retry') : import('../resultView'))
/** 用户已经开始生成时，与抽取请求并行加载展示依赖，不挂载界面或阻塞请求。 */
export const preloadResultPresentation = () => loadDeferredModule(() => Promise.all([
  loadResultView(), import('../MarkdownDisplay'), import('../DisplayLinkifiedText'),
]))
