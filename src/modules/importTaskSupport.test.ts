import { describe, expect, it } from 'vitest'
import { materialSourceDetails } from './importTaskSupport'

describe('material source details', () => {
  it('does not duplicate the import session id already present in source metadata', () => {
    const details = materialSourceDetails({
      importSessionId: 7,
      sourceMeta: { importSessionId: 7, sourceLabel: '文本导入' },
    })

    expect(details).toEqual([
      { key: 'importSessionId', value: '7' },
      { key: 'sourceLabel', value: '文本导入' },
    ])
  })
})
