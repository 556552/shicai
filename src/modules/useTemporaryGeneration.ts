import { useEffect, useRef } from 'react'
import { errorMessage } from './appSupport'
import { TEMPORARY_TEMPLATE_MAX_OPERATIONS, TEMPORARY_TEXT_LIMIT } from './appRuntimeConstants'
import type { GenerationResultState } from './useGenerationResultState'
import type { useRandomGenerationExecution } from './useRandomGenerationExecution'
import { useStableEvent } from './useAppEnvironment'
import { loadDeferredModule } from '../ui/deferredModule'

let resultModule: Promise<typeof import('./temporaryGenerationResult')> | null = null
let resultModuleFailed = false

/** 只缓存模块，不保留素材；用户恢复网络后主动重试才使用固定备用身份。 */
function loadTemporaryResultModule() {
  if (!resultModule) {
    const retry = resultModuleFailed
    resultModule = loadDeferredModule(() => retry
      ? import('./temporaryGenerationResult?retry')
      : import('./temporaryGenerationResult'))
      .catch((cause) => {
        resultModule = null
        resultModuleFailed = true
        throw new Error(retry
          ? '临时生成模块仍无法加载，素材已保留。刷新前请先复制需要保留的文本。'
          : '临时生成模块暂时无法加载，素材已保留，请恢复网络后重试。', { cause })
      })
  }
  return resultModule
}

/** 临时来源复用主生成结果管线，生命周期独立于数据库来源和历史保存。 */
export function useTemporaryGeneration({ state, active, execution }: {
  state: GenerationResultState
  active: boolean
  execution: ReturnType<typeof useRandomGenerationExecution>
}) {
  const { core, source, output, feedback } = state.generation
  const draft = state.result.draft
  const revision = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const dispose = useRef<(() => void) | null>(null)
  const clearResult = useStableEvent(() => {
    core.setError(null)
    if (source.temporaryItems === null && !draft.resultSource?.temporary) return
    draft.setResultText(''); draft.setResultCount(0); draft.setResultRows([])
    draft.setResultMediaPayload(null); draft.setResultMediaAssets([]); draft.setResultSource(null)
    draft.setResultRuleSnapshot(null); draft.setResultEditMode(false)
    feedback.setActiveFeedbackLoopId(null)
    state.random.recent.setItemIds(new Set()); state.random.recent.setUniqueKeys(new Set())
    state.result.setFullscreen(false)
  })
  useEffect(() => {
    // 在新来源提交后检查最新结果身份，避免退出临时模式时清掉刚恢复的普通历史。
    clearResult()
    return () => {
      revision.current += 1
      controller.current?.abort(); controller.current = null
      dispose.current?.(); dispose.current = null
    }
  }, [source.temporaryItems, clearResult])
  const clearSource = useStableEvent(() => source.setTemporaryItems(null))
  useEffect(() => { if (!active) clearSource() }, [active, clearSource])

  async function generateWithOutcome(onFailure?: (message: string) => void) {
    if (!source.temporaryItems || controller.current) return false
    const currentRevision = revision.current
    const request = new AbortController()
    controller.current = request
    core.setError(null)
    let prepared: { dispose: () => void } | null = null
    try {
      // 图片构建按需加载，录入临时池不触发上传、反馈、统计或历史写入。
      const { createTemporaryGenerationResult } = await loadTemporaryResultModule()
      if (request.signal.aborted || currentRevision !== revision.current) return false
      const result = createTemporaryGenerationResult(source.temporaryItems, {
        count: core.count, allowRepeat: core.allowRepeat, outputFormat: output.format,
        outputTemplate: output.template, includeIndex: core.includeIndex, seed: state.random.policy.seed,
      })
      prepared = result
      await execution.applyDraftRows(result.rows, result.meta, '简单生成 · 临时素材', output.format, core.includeIndex, output.template, request.signal, { temporary: true, maxTextLength: TEMPORARY_TEXT_LIMIT, maxTemplateOperations: TEMPORARY_TEMPLATE_MAX_OPERATIONS })
      if (request.signal.aborted || currentRevision !== revision.current) return false
      dispose.current?.()
      dispose.current = result.dispose
      prepared = null
      feedback.setActiveFeedbackLoopId(null)
      draft.setResultRuleSnapshot(null); draft.setResultSetName('简单生成')
      return true
    } catch (error) {
      // 全局通知会同步为系统反馈事件；临时生成仅在主界面就地回显错误。
      if (!request.signal.aborted) { const message = errorMessage(error); core.setError(message); onFailure?.(message) }
      return false
    } finally {
      prepared?.dispose()
      // 旧来源的加载完成不能清掉新来源已经登记的在途请求。
      if (controller.current === request) controller.current = null
    }
  }
  return { generateWithOutcome, generate: async () => { await generateWithOutcome() }, clear: clearSource }
}