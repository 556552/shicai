import { describe, expect, it } from 'vitest'
import { liveRegionRole, shouldAutoDismissNotice } from './a11yStatus'

describe('system notice severity', () => {
  it('auto dismisses ordinary status messages', () => {
    expect(liveRegionRole('已生成 100 条')).toBe('status')
    expect(shouldAutoDismissNotice('已加载历史详情')).toBe(true)
  })

  it.each(['生成失败', '数据库故障', '处理超时', '系统警告'])('keeps alert message visible: %s', (message) => {
    expect(liveRegionRole(message)).toBe('alert')
    expect(shouldAutoDismissNotice(message)).toBe(false)
  })
})
