import { BackendResponseError, downloadTextFileFromBrowser } from '../backend'
import { visibleMarkdownCopyText } from '../markdownUtils'
import { parseResultForFullscreen } from '../random'
import type { RandomCandidateFilters } from '../randomEngine'
import {
  generatedResultName,
  resultDraftRowsFromSelections,
  type ResultDraftRow,
  type ResultDraftState,
  type useResultDraftState,
} from './appStateHelpers'
import {
  dateStamp,
  SAMPLE_TEXT,
  type AppData,
} from './appSupport'
import {
  trackProductEvent,
  type useFileBackend,
  type useGenerationBackend,
  type useHistoryBackend,
  type useMaterialBackend,
} from './backendHooks'
import type { useRandomGenerationExecution } from './useRandomGenerationExecution'
import {
  useSampleAutoGenerate,
  type SampleAutoGenerateInput,
} from './useSampleAutoGenerate'

type ResultWorkflowExecution = Pick<ReturnType<typeof useRandomGenerationExecution>,
  | 'applyDraftRows'
  | 'drawRandomBatch'
  | 'drawRandomSelections'
  | 'formatGeneratedRows'
  | 'randomRuleSnapshot'
>

type ResultWorkflowSetters = Pick<ReturnType<typeof useResultDraftState>,
  | 'setResultCount'
  | 'setResultMediaAssets'
  | 'setResultMediaPayload'
  | 'setResultRows'
  | 'setResultSetName'
  | 'setResultSource'
  | 'setResultText'
>

type ResultWorkflowState = Pick<ResultDraftState,
  | 'resultCount'
  | 'resultDisplayFormat'
  | 'resultDisplayIncludeIndex'
  | 'resultMediaPayload'
  | 'resultRows'
  | 'resultRuleSnapshot'
  | 'resultSetName'
  | 'resultSource'
  | 'resultText'
>

/** 已有局部完成反馈时可关闭成功提示，失败仍由原有 runAction 回显。 */
export type ResultNotificationOptions = { notify?: boolean }
export type ResultSaveFailure = { message: string; network: boolean }
export type ResultSaveOptions = ResultNotificationOptions & { onFailure?: (failure: ResultSaveFailure) => void }

export type ResultWorkflowActionsOptions = {
  backend: {
    file: Pick<ReturnType<typeof useFileBackend>, 'exportTextFile'>
    generation: Pick<ReturnType<typeof useGenerationBackend>, 'saveGenerationHistory'>
    history: Pick<ReturnType<typeof useHistoryBackend>, 'loadHistoryDetail'>
    material: Pick<ReturnType<typeof useMaterialBackend>, 'addItems' | 'createGroup'>
  }
  generation: {
    allowRepeat: boolean
    count: number
    execution: ResultWorkflowExecution
    outputTemplate: string
    randomBaseFilters: RandomCandidateFilters
    randomSeed: string
    sourceLabel: string
    useMixedGroups: boolean
  }
  library: {
    materialTotalCount: number
    selectedGroupId: number | null
    selectedGroupName: string | undefined
  }
  result: {
    state: ResultWorkflowState
    setters: ResultWorkflowSetters
  }
  runtime: {
    applyData: (next: AppData | null | undefined) => unknown
    browserMode: boolean
    copyResult: (text?: string, options?: ResultNotificationOptions) => Promise<boolean>
    runAction: (action: () => Promise<void>) => Promise<boolean>
    setNotice: (message: string) => void
  }
  sample: SampleAutoGenerateInput
}

/**
 * 中文注释：结果草稿、补抽、结果集持久化和对外输出共用一个行为边界。
 * 随机候选与媒体回填继续由 useRandomGenerationExecution 负责，这里只编排现有能力。
 */
export function useResultWorkflowActions({
  backend,
  generation,
  library,
  result,
  runtime,
  sample,
}: ResultWorkflowActionsOptions) {
  const sampleAutoGenerate = useSampleAutoGenerate(sample)
  const {
    setResultCount,
    setResultMediaAssets,
    setResultMediaPayload,
    setResultRows,
    setResultSetName,
    setResultSource,
    setResultText,
  } = result.setters
  const {
    resultCount,
    resultDisplayFormat,
    resultDisplayIncludeIndex,
    resultMediaPayload,
    resultRows,
    resultRuleSnapshot,
    resultSetName,
    resultSource,
    resultText,
  } = result.state
  const {
    applyDraftRows,
    drawRandomBatch,
    drawRandomSelections,
    formatGeneratedRows,
    randomRuleSnapshot,
  } = generation.execution

  function updateResultRows(nextRows: ResultDraftRow[]) {
    setResultRows(nextRows)
    setResultText(formatGeneratedRows(
      nextRows,
      resultDisplayFormat,
      resultDisplayIncludeIndex,
      resultRuleSnapshot?.outputTemplate ?? generation.outputTemplate,
    ))
    setResultCount(nextRows.length)
  }

  function toggleResultRowLock(index: number) {
    setResultRows((current) => current.map((row, rowIndex) =>
      rowIndex === index ? { ...row, locked: !row.locked } : row,
    ))
  }

  function setAllResultRowLocks(locked: boolean) {
    setResultRows((current) => current.map((row) => ({ ...row, locked })))
  }

  function editResultRowValue(index: number, value: string) {
    const nextRows = resultRows.map((row, rowIndex) => rowIndex === index ? { ...row, value } : row)
    updateResultRows(nextRows)
  }

  async function rerollResultRow(index: number) {
    // 临时条目不属于素材库；局部重抽不能落入原素材库候选池。
    if (resultSource?.temporary) { runtime.setNotice('临时结果请在生成设置中重新生成'); return }
    if (!resultRows[index]) return
    await runtime.runAction(async () => {
      const previous = {
        selectedItemIds: resultRows.map((row) => Number(row.selection.item.id)).filter(Boolean),
        selectedUniqueKeys: resultRows.map((row) => row.selection.uniqueKey),
      }
      const drawn = await drawRandomBatch({
        count: 1,
        filters: generation.randomBaseFilters,
        seed: generation.randomSeed.trim()
          ? `${generation.randomSeed.trim()}:reroll:${index}:${Date.now()}`
          : undefined,
        previous,
      })
      const replacement = resultDraftRowsFromSelections(drawn.selections)[0]
      if (!replacement) throw new Error('没有可替换的素材')
      const nextRows = resultRows.map((row, rowIndex) => rowIndex === index ? replacement : row)
      await applyDraftRows(nextRows, { ...drawn.meta, filters: generation.randomBaseFilters }, '当前结果：已重抽')
      runtime.setNotice(`已重抽第 ${index + 1} 条`)
    })
  }

  async function refillUnlockedResults() {
    if (resultSource?.temporary) { runtime.setNotice('临时结果请在生成设置中重新生成'); return }
    if (!resultRows.length) return
    const lockedRows = resultRows.filter((row) => row.locked)
    const targetCount = Math.max(
      lockedRows.length,
      Math.max(1, Math.floor(Number(generation.count) || resultRows.length)),
    )
    const refillCount = targetCount - lockedRows.length
    if (!refillCount) {
      runtime.setNotice('已锁定全部结果，无需补抽')
      return
    }

    await runtime.runAction(async () => {
      const previous = {
        selectedItemIds: resultRows.map((row) => Number(row.selection.item.id)).filter(Boolean),
        selectedUniqueKeys: resultRows.map((row) => row.selection.uniqueKey),
      }
      const drawn = await drawRandomSelections(
        refillCount,
        generation.randomSeed.trim() ? `${generation.randomSeed.trim()}:refill:${Date.now()}` : '',
        previous,
      )
      const replacements = resultDraftRowsFromSelections(drawn.selections)
      const nextRows: ResultDraftRow[] = []
      for (const row of resultRows) {
        nextRows.push(row.locked ? row : replacements.shift() as ResultDraftRow)
      }
      nextRows.push(...replacements)
      const compactRows = nextRows.filter(Boolean).slice(0, targetCount)
      await applyDraftRows(compactRows, drawn.meta, `当前结果：锁定 ${lockedRows.length} 条后补抽`)
      runtime.setNotice(`已保留 ${lockedRows.length} 条，补抽 ${refillCount} 条`)
    })
  }

  async function saveCurrentResultSet(options?: ResultSaveOptions) {
    if (resultSource?.temporary) { runtime.setNotice('临时生成结果不保存到历史，请先复制或导出'); return false }
    if (!resultText.trim()) return false
    const name = resultSetName.trim() || generatedResultName(
      resultSource?.label ?? library.selectedGroupName ?? '结果集',
      resultCount,
    )
    const resultItemIds = resultRows.map((row) => Number(row.selection.item.id)).filter(Boolean)
    const resultMeta = resultMediaPayload?.meta ?? { generatedAt: new Date().toISOString() }
    const historyGroupId: number | null = generation.useMixedGroups ? null : library.selectedGroupId
    return runtime.runAction(async () => {
      try {
      const saved = await backend.generation.saveGenerationHistory({
        groupId: historyGroupId,
        sourceLabel: generation.useMixedGroups ? generation.sourceLabel : null,
        resultName: name,
        resultSet: true,
        favorite: true,
        countRequested: resultCount || resultItemIds.length || 1,
        allowRepeat: generation.allowRepeat,
        outputFormat: resultDisplayFormat,
        includeIndex: resultDisplayIncludeIndex,
        result: resultText,
        resultItemIds,
        resultMeta,
        ruleSnapshot: resultRuleSnapshot ?? randomRuleSnapshot(
          resultCount || resultItemIds.length || 1,
          historyGroupId,
          generation.randomSeed.trim(),
        ),
      })
      if (saved.data) runtime.applyData(saved.data)
      setResultSetName(name)
      setResultSource({ historyId: saved.historyId, label: `结果集：${name}` })
      if (resultItemIds.length) {
        const detail = await backend.history.loadHistoryDetail(saved.historyId)
        setResultMediaPayload(detail.payload ?? resultMediaPayload)
        setResultMediaAssets(detail.assets)
      }
      if (options?.notify !== false) runtime.setNotice(`已保存结果集：${name}`)
      } catch (error) {
        // 由结构化状态判断暂时不可连接；权限/校验失败仍显示通用保存错误。
        options?.onFailure?.({
          message: error instanceof Error ? error.message : '保存未完成，请重试。',
          network: error instanceof BackendResponseError
            ? error.status === 0 || error.status === 408 || error.status >= 500
            : error instanceof TypeError,
        })
        throw error
      }
    })
  }

  async function loadSampleMaterials() {
    await runtime.runAction(async () => {
      let groupId = library.selectedGroupId
      if (!groupId) {
        const created = await backend.material.createGroup('示例素材库')
        groupId = created.data.activeGroupId
        if (!groupId) throw new Error('素材库创建失败')
      }
      const saved = await backend.material.addItems(groupId, SAMPLE_TEXT, true)
      runtime.applyData(saved.data)
      // 中文注释：只有整库首启时自动生成，老用户补充示例不会跳离当前页。
      runtime.setNotice(library.materialTotalCount === 0
        ? '已载入示例素材，正在生成第一组结果'
        : '已载入示例素材，现在可以直接生成')
      if (library.materialTotalCount === 0) sampleAutoGenerate.arm()
    })
  }

  async function createMaterialLibraryFromResult() {
    const values = parseResultForFullscreen(resultText, resultDisplayFormat, resultDisplayIncludeIndex)
      .map((value) => value.trim())
      .filter(Boolean)
    if (!values.length) {
      runtime.setNotice('当前结果没有可写入素材库的文本内容')
      return
    }
    const name = `${resultSetName.trim() || generatedResultName('结果素材库', values.length)} 素材库`
    await runtime.runAction(async () => {
      const created = await backend.material.createGroup(name)
      const groupId = created.data.activeGroupId
      if (!groupId) throw new Error('素材库创建失败')
      const saved = await backend.material.addItems(groupId, values.join('\n'), true)
      runtime.applyData(saved.data)
      runtime.setNotice(`已从结果创建素材库：${name}`)
    })
  }

  async function copyGeneratedResult(text = resultText, historyId = resultSource?.historyId, options?: ResultNotificationOptions) {
    // 临时结果按主设置的格式原样复制，不把序号当 Markdown 列表标记删掉。
    if (resultSource?.temporary) return runtime.copyResult(text, { ...options, notify: false })
    if (!await runtime.copyResult(visibleMarkdownCopyText(text), options)) return false
    trackProductEvent('generation_copied', { correlationId: historyId })
    return true
  }

  async function shareGeneratedResult() {
    if (!resultText.trim()) return
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: resultText, title: resultSetName || '生成结果' })
        if (!resultSource?.temporary) trackProductEvent('generation_shared', {
          correlationId: resultSource?.historyId,
          outcome: 'shared',
        })
        if (!resultSource?.temporary) runtime.setNotice('已分享')
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    if (await runtime.copyResult(resultSource?.temporary ? resultText : visibleMarkdownCopyText(resultText), { notify: !resultSource?.temporary })) {
      if (!resultSource?.temporary) trackProductEvent('generation_shared', {
        correlationId: resultSource?.historyId,
        outcome: 'copied_fallback',
      })
      if (!resultSource?.temporary) runtime.setNotice('当前环境不支持系统分享，已复制结果')
    }
  }

  async function exportResult(text = resultText, format: 'text' | 'csv' = 'text', options?: ResultNotificationOptions) {
    if (!text.trim()) return false
    const notify = options?.notify !== false && !resultSource?.temporary
    const fileName = `random-results-${dateStamp()}.${format === 'csv' ? 'csv' : 'txt'}`
    if (runtime.browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, text, format === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8')
      if (notify) runtime.setNotice(`已下载：${exportedName}`)
      return true
    }
    let exported = false
    const completed = await runtime.runAction(async () => {
      const exportedPath = await backend.file.exportTextFile(fileName, text)
      exported = Boolean(exportedPath)
      if (exportedPath && notify) runtime.setNotice(`已导出：${exportedPath}`)
    })
    // 关闭系统保存对话框不等于导出完成。
    return completed && exported
  }

  function exportCsvResult(options?: ResultNotificationOptions) {
    // 有草稿行时保留值内换行；旧文本历史沿用相同的逻辑条目解析。
    // 临时结果不可编辑，抽中行就是本次结果；修改下次模板不能改变本次导出内容。
    const draftMatchesText = resultRows.length && (resultSource?.temporary || formatGeneratedRows(resultRows, resultDisplayFormat, resultDisplayIncludeIndex, resultRuleSnapshot?.outputTemplate ?? generation.outputTemplate) === resultText)
    const values = draftMatchesText
      ? resultRows.map((row) => row.value)
      : parseResultForFullscreen(resultText, resultDisplayFormat, resultDisplayIncludeIndex, resultCount)
    if (!values.length) return Promise.resolve(false)
    const csv = ['结果', ...values].map((value) => `"${value.replace(/"/g, '""')}"`).join('\r\n')
    return exportResult(csv, 'csv', options)
  }

  return {
    copyGeneratedResult,
    createMaterialLibraryFromResult,
    editResultRowValue,
    exportCsvResult,
    exportResult,
    loadSampleMaterials,
    refillUnlockedResults,
    rerollResultRow,
    saveCurrentResultSet,
    setAllResultRowLocks,
    shareGeneratedResult,
    toggleResultRowLock,
    updateResultRows,
  }
}

export type ResultWorkflowActions = ReturnType<typeof useResultWorkflowActions>