import { loadDeferredModule } from '../ui/deferredModule'

type WriterModule = typeof import('./materialTextWriter')
let pendingWriter: Promise<WriterModule> | null = null

/** 预热与保存共享加载结果；固定备用身份避开浏览器缓存的失败模块，不无限重试。 */
export function loadMaterialTextWriter(): Promise<WriterModule> {
  if (!pendingWriter) {
    pendingWriter = loadDeferredModule(() => import('./materialTextWriter'))
      .catch(() => loadDeferredModule(() => import('./materialTextWriter?retry')))
      .catch((error) => {
        pendingWriter = null
        throw new Error('素材录入模块暂时无法加载，草稿已保留；请保留文本后刷新页面', { cause: error })
      })
  }
  return pendingWriter
}