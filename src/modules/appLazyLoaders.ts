export const loadFullscreenPresentation = () => import('./resultFullscreenDialog')
export const loadGenerationSourceActions = () => import('./generationSourceActions')
export const loadSystemSettingsDialog = () => import('./systemSettingsDialog')

export const loadResultView = () => import('../resultView')
/** 用户已经开始生成时，与抽取请求并行加载展示依赖，不挂载界面或阻塞请求。 */
export const preloadResultPresentation = () => Promise.all([
  loadResultView(), import('../MarkdownDisplay'), import('../DisplayLinkifiedText'),
])
