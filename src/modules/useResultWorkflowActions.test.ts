import { beforeEach, expect, it, vi } from 'vitest'
import { formatResult, type ExtendedOutputFormat } from '../random'
import { formatResultDraftRows, type ResultDraftRow } from './appStateHelpers'
import { MAX_COMPLEX_MATERIAL_ITEMS } from './appSupport'
import { useResultWorkflowActions, type ResultWorkflowActionsOptions } from './useResultWorkflowActions'

const hooks = vi.hoisted(() => ({ slots: [] as Array<{ current: unknown }>, index: 0 }))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useRef: (initial: unknown) => hooks.slots[hooks.index++] ?? (hooks.slots[hooks.index - 1] = { current: initial }),
  useState: (initial: unknown) => {
    const slot = hooks.slots[hooks.index++] ?? (hooks.slots[hooks.index - 1] = { current: initial })
    return [slot.current, (value: unknown) => { slot.current = typeof value === 'function' ? (value as (current: unknown) => unknown)(slot.current) : value }]
  },
}))
vi.mock('./useSampleAutoGenerate', () => ({ useSampleAutoGenerate: () => ({ arm: vi.fn() }) }))

beforeEach(() => { hooks.slots = []; hooks.index = 0 })

function fixture(values: string[], format: ExtendedOutputFormat = 'space') {
  const addItems = vi.fn().mockResolvedValue({ data: {} })
  const addItemsWithFields = vi.fn<(groupId: number, entries: Array<{ value: string }>, autoDeduplicate: boolean) => Promise<{ data: Record<string, never> }>>().mockResolvedValue({ data: {} })
  const exportTextFile = vi.fn().mockResolvedValue('result.csv')
  const createGroup = vi.fn().mockResolvedValue({ groupId: 8, data: {} })
  const rows = values.map((value, id) => ({ value, selection: { item: { id, groupId: 1, value, title: null, tags: [] } } })) as unknown as ResultDraftRow[]
  const options = {
    backend: { material: { addItems, addItemsWithFields, createGroup }, file: { exportTextFile } },
    generation: { outputTemplate: '条目：{内容}', execution: {
      formatGeneratedRows: (items: ResultDraftRow[], output: ExtendedOutputFormat, includeIndex: boolean, template: string) =>
        formatResultDraftRows(items, { format: output, includeIndex, template }),
    } },
    library: { selectedGroupId: 1 },
    result: { setters: {}, state: { resultRows: rows, resultCount: values.length, resultDisplayFormat: format,
      resultDisplayIncludeIndex: false, resultText: formatResult(values, format, false, '条目：{内容}'),
      resultSetName: '结果', resultSource: null, resultRuleSnapshot: null, resultMediaPayload: null } },
    runtime: { applyData: vi.fn(), browserMode: false, setNotice: vi.fn(),
      runAction: async (action: () => Promise<void>) => { await action(); return true } }, sample: {},
  } as unknown as ResultWorkflowActionsOptions
  const useRender = () => { hooks.index = 0; return useResultWorkflowActions(options) }
  const render = useRender
  const save = async () => {
    render().createMaterialLibraryFromResult()
    await render().createLibraryDialog?.onCreate('结果素材库')
  }
  return { options, addItems, addItemsWithFields, exportTextFile, createGroup, render: useRender, save }
}

it.each([
  ['space', ['New York', 'Los Angeles']],
  ['comma', ['甲, 乙', '丙, 丁']],
  ['tab', ['甲\t乙', '丙\t丁']],
  ['template', ['原始内容', '第二条']],
] as Array<[ExtendedOutputFormat, string[]]>)('preserves original values for %s output when creating a library', async (format, values) => {
  const f = fixture(values, format)
  await f.save()
  expect(f.addItems).toHaveBeenCalledWith(8, values.join('\n'), true)
  expect(f.addItemsWithFields).not.toHaveBeenCalled()
  await f.render().exportCsvResult()
  expect(f.exportTextFile).toHaveBeenCalledWith(expect.any(String), ['结果', ...values].map(value => `"${value}"`).join('\r\n'))
})

it('uses edited text instead of stale draft rows', async () => {
  const f = fixture(['旧内容'])
  f.options.result.state.resultText = '手工修改后的内容'
  await f.save()
  expect(f.addItems).toHaveBeenCalledWith(8, '手工修改后的内容', true)
})

it('preserves ambiguous legacy history text when item boundaries cannot be recovered', async () => {
  const f = fixture(['New York', 'Los Angeles'])
  f.options.result.state.resultRows = []
  f.options.result.state.resultSource = { historyId: 1, label: '历史' }
  await f.save()
  expect(f.addItems).toHaveBeenCalledWith(8, 'New York Los Angeles', true)
})

it('keeps temporary result values when the next output template changes', async () => {
  const f = fixture(['甲', '乙'], 'template')
  f.options.result.state.resultSource = { historyId: null, label: '临时', temporary: true }
  f.options.generation.outputTemplate = '新模板：{内容}'
  await f.save()
  expect(f.addItems).toHaveBeenCalledWith(8, '甲\n乙', true)
})

it('writes multiline values as bounded structured batches and retries in the same library', async () => {
  const values = Array.from({ length: MAX_COMPLEX_MATERIAL_ITEMS + 1 }, (_, index) => `第${index}条\n第二行`)
  const f = fixture(values, 'lines')
  f.addItemsWithFields.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(new Error('暂时失败'))
  await expect(f.save()).rejects.toThrow('暂时失败')
  expect(f.addItems).not.toHaveBeenCalled()
  expect(f.addItemsWithFields.mock.calls.map(call => call[1].length)).toEqual([MAX_COMPLEX_MATERIAL_ITEMS, 1])
  expect(f.addItemsWithFields.mock.calls.flatMap(call => call[1])).toEqual(values.map(value => ({ value })))
  await f.save()
  expect(f.createGroup).toHaveBeenCalledOnce()
  expect(f.addItemsWithFields).toHaveBeenLastCalledWith(8, [{ value: values.at(-1) }], true)
})