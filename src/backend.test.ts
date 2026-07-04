import { describe, expect, it } from 'vitest'
import { backendResourceUrl } from './backend'

describe('backend helpers', /* 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
  it('keeps unsafe runtime resource urls from crashing', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    expect(backendResourceUrl(null)).toBe('')
    expect(backendResourceUrl(Symbol('bad-url') as never)).toBe('')
    expect(backendResourceUrl('/uploads/a.png')).toBe('/uploads/a.png')
  })
})
