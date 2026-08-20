import { describe, expect, it } from 'vitest'
import { materialRelationErrorText } from './modules/materialRelationErrors'

describe('material relation errors', () => {
  it('maps MySQL prepared statement failures to a recoverable message', () => {
    expect(materialRelationErrorText(new Error('Incorrect arguments to mysqld_stmt_execute（请求 ID：abc-1）'))).toBe(
      '关系数据暂时无法读取，请刷新后重试（请求 ID：abc-1）',
    )
    expect(materialRelationErrorText('Incorrect arguments to mysqli_stmt_execute')).toContain('关系数据暂时无法读取')
  })
})
