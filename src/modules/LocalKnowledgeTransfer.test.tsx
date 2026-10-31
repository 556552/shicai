import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocalKnowledgeTransfer } from './LocalKnowledgeTransfer'
import type { PersonalKnowledgeStorageControl } from './personalKnowledgePersistence'

vi.mock('../backend', () => ({
  downloadTextFileFromBrowser: vi.fn(),
  isTauriRuntime: () => false,
  pickTextFileFromBrowser: vi.fn(),
}))
vi.mock('./backendHooks', () => ({ useFileBackend: () => ({ exportTextFile: vi.fn() }) }))

function render(mode: 'local' | 'server', busy = false, error = '') {
  const status = { mode, busy, error }
  const storage: PersonalKnowledgeStorageControl = {
    getStatus: () => status,
    captureWriteGuard: () => () => {},
    subscribeStatus: () => () => {},
    setMode: async () => {},
    refresh: async () => {},
  }
  return renderToStaticMarkup(createElement(LocalKnowledgeTransfer, {
    name: '应试知识', fileName: 'exam.json', storage,
    exportData: () => Promise.resolve({}), importData: () => Promise.resolve(0),
    localOnlyNote: '应试收藏仍保存在当前浏览器。',
  }))
}

describe('personal knowledge storage controls', () => {
  it('makes local-only persistence and explicit upload visible before enabling sync', () => {
    const html = render('local')
    expect(html).toContain('仅本机保存')
    expect(html).toContain('启用同步并合并本机知识')
    expect(html).toContain('连接服务端（不上传本机）')
    expect(html).toContain('同一编号内容不同则停止合并')
    expect(html).toContain('应试收藏仍保存在当前浏览器')
    expect(html).not.toContain('刷新服务端知识')
  })

  it('explains shared visibility and preserved local data when using the server', () => {
    const html = render('server')
    expect(html).toContain('服务端同步')
    expect(html).toContain('同一工作区的其他访问者也可查看')
    expect(html).toContain('切回本机后显示原有本机条目')
    expect(html).toContain('先导出，再切换并导入')
    expect(html).toContain('刷新服务端知识')
    expect(html).not.toContain('启用同步并合并本机知识')
  })

  it('disables transfers and storage switching during an operation and exposes failures', () => {
    const html = render('server', true, '连接失败，未保存')
    const buttons = html.match(/<button[^>]*>/g) ?? []
    expect(buttons).toHaveLength(4)
    expect(buttons.every((button) => button.includes('disabled=""'))).toBe(true)
    expect(html).toContain('role="alert"')
    expect(html).toContain('连接失败，未保存')
  })
})