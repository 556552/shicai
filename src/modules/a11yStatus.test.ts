import { describe, expect, it } from 'vitest'
import { liveRegionRole, shouldAutoDismissNotice } from './a11yStatus'

describe('system notice severity', () => {
  it('auto dismisses ordinary status messages', () => {
    expect(liveRegionRole('已生成 100 条')).toBe('status')
    expect(shouldAutoDismissNotice('已加载历史详情')).toBe(true)
  })

  it.each(['已取消分类置顶', '已取消收藏', '已取消保存'])('treats ordinary cancellation as status: %s', (message) => {
    expect(liveRegionRole(message)).toBe('status')
    expect(shouldAutoDismissNotice(message)).toBe(true)
  })

  it('prefers explicit business severity over message wording', () => {
    expect(liveRegionRole('已保存错误示例', 'status')).toBe('status')
    expect(shouldAutoDismissNotice('已保存错误示例', 'status')).toBe(true)
    expect(liveRegionRole('请重新登录', 'alert')).toBe('alert')
    expect(shouldAutoDismissNotice('请重新登录', 'alert')).toBe(false)
    expect(shouldAutoDismissNotice('', 'status')).toBe(false)
  })

  it.each(['生成失败', '数据库故障', '处理超时', '系统警告'])('keeps alert message visible: %s', (message) => {
    expect(liveRegionRole(message)).toBe('alert')
    expect(shouldAutoDismissNotice(message)).toBe(false)
  })
})
