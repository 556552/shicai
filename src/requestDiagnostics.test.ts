import { describe, expect, it } from 'vitest'
import { requestDiagnostic } from './modules/requestDiagnostics'

describe('request diagnostics', () => {
  it('keeps the user message concise and exposes the request id separately', () => {
    expect(requestDiagnostic('登录已过期，请重新输入访问密码（请求 ID：abc12345-def）')).toEqual({
      message: '登录已过期，请重新输入访问密码',
      requestId: 'abc12345-def',
    })
  })

  it('preserves messages without a request id', () => {
    expect(requestDiagnostic('保存完成')).toEqual({ message: '保存完成', requestId: null })
  })
})
