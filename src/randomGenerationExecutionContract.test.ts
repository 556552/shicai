import { describe, expect, it } from 'vitest'
import generationControllerSource from './modules/useAppGenerationCoreController.ts?raw'
import executionSource from './modules/useRandomGenerationExecution.ts?raw'
import rulesSource from './modules/useRandomGenerationRules.ts?raw'
import formattingSource from './modules/appStateHelpers.ts?raw'

describe('random generation execution contract', () => {
  it('keeps generation orchestration outside the application shell', () => {
    expect(generationControllerSource).toContain('useRandomGenerationExecution({')
    expect(generationControllerSource).not.toContain('async function drawRandomBatch')
    expect(generationControllerSource).not.toContain('async function drawRandomSelections')
    expect(generationControllerSource).not.toContain('async function generate()')
  })

  it('keeps server-first fallback and result persistence ordering', () => {
    const serverDrawIndex = executionSource.indexOf('backend.generateServerRandomSelection({')
    const clientFallbackIndex = executionSource.indexOf('return generateRandomSelection(', serverDrawIndex)
    const applyRowsIndex = executionSource.indexOf('await applyDraftRows(rows, drawn.meta')
    const saveHistoryIndex = executionSource.indexOf('await backend.saveGenerationHistory({', applyRowsIndex)

    expect(serverDrawIndex).toBeGreaterThan(-1)
    expect(clientFallbackIndex).toBeGreaterThan(serverDrawIndex)
    expect(applyRowsIndex).toBeGreaterThan(clientFallbackIndex)
    expect(saveHistoryIndex).toBeGreaterThan(applyRowsIndex)
    expect(executionSource).toContain('pendingHistorySave')
    expect(executionSource).toContain('结果已经上屏后，历史保存不再占用整页 busy')
  })

  it('aborts active requests while preserving already-built results', () => {
    expect(executionSource).toContain('refs.abortController.current?.abort()')
    expect(executionSource).toContain("setNotice('已停止后续保存，结果保留在当前页面')")
    expect(executionSource).toContain("? '已停止后续请求，当前结果保留在页面中'")
  })

  it('indexes group metadata before formatting rows and matching mixed groups', () => {
    expect(executionSource).toContain('return formatResultDraftRows(rows,')
    expect(formattingSource).toContain('const fieldSchemas = new Map(')
    expect(formattingSource).toContain('fieldSchemas.get(item.groupId)')
    expect(formattingSource).not.toContain('groups.find((group) => group.id === item.groupId)')
    expect(rulesSource).toContain('const activeGroupIds = new Set(activeMixedGroupIds)')
    expect(rulesSource).toContain('const groupNames = new Map(')
    expect(rulesSource).not.toContain('activeMixedGroupIds.includes(groupId)')
  })
})
